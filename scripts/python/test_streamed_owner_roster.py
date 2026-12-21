"""Source-free candidate roster protocol, kept inside the test boundary.

No production collector, publisher or filesystem writer. An eventual collector
must finish its member/outer #609 custody before use, plus independently
authenticate any immutable ordered prior; neither callback nor digest grants it.
"""
from dataclasses import dataclass
import hashlib
import json
import re

from olrc_archive_member import _consume_member_stream, read_pinned
import copy
import io
import tempfile
from pathlib import Path
import unittest
import zipfile
import zlib

CHUNK_ROWS = 256
MAX_ROWS = 32768
MAX_RECEIPT_BYTES = 262144
MAX_DEPTH = 24
STATUSES = frozenset({"unmarked", "repealed", "omitted", "transferred", "unknown", "identity-held"})
SCHEMA = "usct.private-streamed-owner-roster/v1"
HASH = re.compile(r"[a-f0-9]{64}")


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def wire(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=True, allow_nan=False,
                      separators=(",", ":")).encode("ascii")


def sha(v):
    return type(v) is str and HASH.fullmatch(v) is not None


@dataclass(frozen=True)
class Member:
    edition: str
    member: str
    width: int
    crc32: str
    sha256: str
    archive_sha256: str

    def scope(self):
        need(type(self.edition) is str and
             re.fullmatch(r"Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})?",self.edition)
             and type(self.member) is str and re.fullmatch(r"usc[0-9]{2}[aA]?\.xml",self.member)
             and type(self.width) is int and 0<self.width<=128*1024*1024
             and type(self.crc32) is str and re.fullmatch("[a-f0-9]{8}",self.crc32)
             and sha(self.sha256) and sha(self.archive_sha256),"source-scope")
        return digest(wire([SCHEMA,self.edition,self.member,self.width,self.crc32,self.sha256,self.archive_sha256]))


@dataclass(frozen=True)
class Prior:
    """Expected commitments delivered from a separate trusted admission seam.

    This value is not evidence of provenance merely because it has this type.
    No code here authenticates the prior producer or issues the prior receipt.
    """
    scope_sha256: str
    physical_count: int
    ordered_membership_sha256: str
    ordered_status_sha256: str
    independent_receipt_sha256: str


def fold(scope, rows, *, prior=None):
    """Resident frames are compact commitments only, not raw rows or prose."""
    need(sha(scope),"scope-digest")
    if prior is not None:
        need(type(prior) is Prior and prior.scope_sha256==scope and
             type(prior.physical_count) is int and 1<=prior.physical_count<=MAX_ROWS and
             all(sha(x) for x in (prior.ordered_membership_sha256,prior.ordered_status_sha256,
                                  prior.independent_receipt_sha256)),"prior-scope")
    membership=hashlib.sha256(); statuses=hashlib.sha256()
    chunk_m=hashlib.sha256(); chunk_s=hashlib.sha256()
    previous=digest(wire([SCHEMA,"chain-start",scope]))
    chunks=[]; ids=set(); last=(); total=0; bytes_used=0; identity_held=0

    def seal(count,first):
        nonlocal previous,chunk_m,chunk_s,bytes_used
        item=dict(scopeSha256=scope,ordinal=len(chunks),firstRow=first,rowCount=count,
                  membershipSha256=chunk_m.hexdigest(),statusSha256=chunk_s.hexdigest(),previousSha256=previous)
        previous=digest(wire(item));item["sha256"]=previous
        bytes_used+=len(wire(item))+1
        need(bytes_used<=MAX_RECEIPT_BYTES,"chunk-byte-cap")
        chunks.append(item); chunk_m=hashlib.sha256(); chunk_s=hashlib.sha256()

    for row in rows:
        need(total<MAX_ROWS,"roster-row-cap")
        need(type(row) is tuple and len(row)==5,"row-shape")
        position,role,owner,disposition,status=row
        need(type(position) is tuple and 1<=len(position)<=MAX_DEPTH and
             all(type(n) is int and 1<=n<=1_000_000 for n in position) and position>last
             and type(role) is str and role in ("section","courtRule","reorganizationPlan","nonoperative-list")
             and type(disposition) is str and disposition in STATUSES and sha(status)
             and (owner is None if disposition=="identity-held" else sha(owner)),"row-fields-or-order")
        if owner is None:
            identity_held+=1
        else:
            owner_key=bytes.fromhex(owner)
            need(owner_key not in ids,"duplicate-owner")
            ids.add(owner_key)
        last=position
        mb=wire([position,role,owner])+b"\n"
        sb=wire([position,owner,disposition,status])+b"\n"
        membership.update(mb);statuses.update(sb);chunk_m.update(mb);chunk_s.update(sb)
        total+=1
        if total%CHUNK_ROWS==0:
            seal(CHUNK_ROWS,total-CHUNK_ROWS)
    need(total>0,"empty-roster")
    if total%CHUNK_ROWS:
        seal(total%CHUNK_ROWS,total-total%CHUNK_ROWS)
    m=membership.hexdigest();s=statuses.hexdigest()
    if prior is not None:
        need((total,m,s)==(prior.physical_count,prior.ordered_membership_sha256,prior.ordered_status_sha256),
             "independent-ordered-roster-mismatch")
    return dict(scopeSha256=scope,chunkRows=CHUNK_ROWS,chunks=chunks,chunkCount=len(chunks),
                physicalRows=total,nativeIdentityRows=total-identity_held,identityHeldRows=identity_held,
                orderedMembershipSha256=m,orderedStatusSha256=s,
                chainTailSha256=previous,compactChunkBytes=bytes_used,
                independentPriorMatched=prior is not None,
                independentReceiptSha256=prior.independent_receipt_sha256 if prior is not None else None)


def capture(member, verified_read, rows_for_read, *, prior=None):
    """Call inside the #609 selection lane, return only after held archive postflight.

    The callback's return is not proof of independent prior provenance. An
    authenticated caller must bind both the byte custody adapter and any prior
    issuer/receipt independently. This is numerical parity, never authority.

    verified_read is a trusted binding of #609 read_pinned for this exact Member;
    caller must not substitute an observer alone or claims in a JSON document.
    rows_for_read must consume authenticated EOF before returning from iteration.
    """
    scope=member.scope()
    def observe(read):
        return fold(scope,rows_for_read(read),prior=prior)
    roster=verified_read(observe)
    return dict(schema=SCHEMA,member=member.member,edition=member.edition,memberSha256=member.sha256,
                archiveSha256=member.archive_sha256,verifiedTransportReturned=True,
                disposition="independent-prior-matched" if prior is not None else "observed-only-held",
                censusAuthority=False,roleAuthority=False,routeAuthority=False,
                searchAuthority=False,releaseEligible=False,roster=roster)


def verify_chunks(result, *, expected_roster_sha256):
    """Check a detached frozen summary and its compact contiguous chain.

    Without retained rows, cannot recalculate a global membership digest from
    chunk digests: the issuer computes both during the same pass; consumers
    must pin the whole summary, not recompute/approve a self-supplied pin.
    """
    keys={"scopeSha256","chunkRows","chunks","chunkCount","physicalRows","nativeIdentityRows","identityHeldRows",
          "orderedMembershipSha256","orderedStatusSha256","chainTailSha256","compactChunkBytes",
          "independentPriorMatched","independentReceiptSha256"}
    need(type(result) is dict and set(result)==keys and sha(expected_roster_sha256) and
         type(result["chunks"]) is list and len(result["chunks"])<=MAX_ROWS//CHUNK_ROWS and
         all(sha(result[k]) for k in ("scopeSha256","orderedMembershipSha256","orderedStatusSha256","chainTailSha256")) and
         all(type(result[k]) is int and 0<=result[k]<=MAX_RECEIPT_BYTES for k in
             ("chunkRows","chunkCount","physicalRows","nativeIdentityRows","identityHeldRows","compactChunkBytes")) and
         type(result["independentPriorMatched"]) is bool and
         (sha(result["independentReceiptSha256"]) if result["independentPriorMatched"] else
          result["independentReceiptSha256"] is None),"detached-roster-shape")
    for chunk in result["chunks"]:
        need(type(chunk) is dict and set(chunk)=={"scopeSha256","ordinal","firstRow","rowCount",
             "membershipSha256","statusSha256","previousSha256","sha256"} and
             all(sha(chunk[k]) for k in ("scopeSha256","membershipSha256","statusSha256","previousSha256","sha256")) and
             all(type(chunk[k]) is int and 0<=chunk[k]<=MAX_ROWS for k in ("ordinal","firstRow","rowCount")),
             "detached-chunk-shape")
    need(digest(wire(result))==expected_roster_sha256,"detached-roster-pin")
    scope=result["scopeSha256"]; chunks=result["chunks"]; total=result["physicalRows"]
    need(sha(scope) and type(total) is int and 1<=total<=MAX_ROWS and
         result["chunkRows"]==CHUNK_ROWS and type(chunks) is list and
         result["chunkCount"]==len(chunks)==(total+CHUNK_ROWS-1)//CHUNK_ROWS,"chunk-count")
    native=result["nativeIdentityRows"]; held=result["identityHeldRows"]
    need(type(native) is int and type(held) is int and 0<=native<=total and 0<=held<=total
         and native+held==total,"identity-row-count-conservation")
    previous=digest(wire([SCHEMA,"chain-start",scope]))
    start=0
    for i,chunk in enumerate(chunks):
        need(type(chunk) is dict and set(chunk)=={"scopeSha256","ordinal","firstRow","rowCount",
             "membershipSha256","statusSha256","previousSha256","sha256"} and
             chunk["scopeSha256"]==scope and chunk["ordinal"]==i and chunk["firstRow"]==start and
             chunk["rowCount"]==min(CHUNK_ROWS,total-start) and chunk["previousSha256"]==previous
             and all(sha(chunk[k]) for k in ("membershipSha256","statusSha256","sha256")),"chunk-coordinates")
        previous=digest(wire({k:v for k,v in chunk.items() if k!="sha256"}))
        need(previous==chunk["sha256"],"chunk-chain")
        start+=chunk["rowCount"]
    need(start==total and previous==result["chainTailSha256"] and
         sum(len(wire(c))+1 for c in chunks)==result["compactChunkBytes"]<=MAX_RECEIPT_BYTES,"final-chain")
    return True


N=4609
H=digest
S=wire


def rows(count=N):
    for x in range(count):
        yield ((2,x+1),"section",H(f"synthetic-owner-{x}".encode()),
               ("unmarked","repealed","unknown")[x%3],H(f"synthetic-status-{x%3}".encode()))


def fixture():
    raw=b"".join(S(x)+b"\n" for x in rows())
    member=Member("Online@119-162not155","usc16.xml",len(raw),f"{zlib.crc32(raw):08x}",H(raw),"1"*64)
    # Independently authored synthetic oracle: exact original row order,
    # same output wire specification, no use of fold() or its receipts.
    mh=hashlib.sha256();sh=hashlib.sha256()
    for ix in range(N):
        owner=H(("synthetic-owner-"+str(ix)).encode())
        status=ix%3
        mh.update(('[[2,'+str(ix+1)+'],"section","'+owner+'"]\n').encode())
        sh.update(('[[2,'+str(ix+1)+'],"'+owner+'","'+("unmarked","repealed","unknown")[status]+'","'+
                   H(("synthetic-status-"+str(status)).encode())+'"]\n').encode())
    prior=Prior(member.scope(),N,mh.hexdigest(),sh.hexdigest(),H(b"external-invented-fixture-pin"))
    return raw,member,prior


def parsed(read):
    pending=b""
    while True:
        piece=read(8192)
        if not piece:break
        parts=(pending+piece).split(b"\n")
        pending=parts.pop()
        assert len(pending)<1024
        for p in parts:
            pos,*rest=__import__("json").loads(p)
            yield (tuple(pos),*rest)
    assert not pending


def run(raw,member,prior=None,*,late=False,reader=parsed):
    def transport(observer):
        value=_consume_member_stream(io.BytesIO(raw), member.width,member.sha256,int(member.crc32,16),_observer=observer)
        if late:raise ValueError("invented-outer-late-hold")
        return value
    return capture(member,transport,reader,prior=prior)


class Test(unittest.TestCase):
    def test_same_source_is_explicitly_observed_only_and_independent_prior_matches(self):
        raw,member,prior=fixture()
        observed=run(raw,member)
        self.assertEqual(observed["disposition"],"observed-only-held")
        self.assertIs(observed["roster"]["independentPriorMatched"],False)
        bound=run(raw,member,prior)
        self.assertEqual(bound["roster"]["physicalRows"],N)
        self.assertEqual([x["rowCount"] for x in bound["roster"]["chunks"]],[256]*18+[1])
        self.assertIs(bound["censusAuthority"],False)
        self.assertTrue(verify_chunks(bound["roster"],expected_roster_sha256=H(S(bound["roster"]))))

    def test_dropped_boundary_reorder_duplicate_and_status_change(self):
        _,member,prior=fixture()
        actual=list(rows())
        a,b=actual[255:257]
        for items,reason in (
            (actual[:256]+actual[257:],"independent-ordered-roster-mismatch"),
            (actual[:255]+[b,a]+actual[257:],"row-fields-or-order"),
            (actual[:256]+[(b[0],b[1],a[2],*b[3:])]+actual[257:],"duplicate-owner"),
            (actual[:256]+[(*b[:3],"omitted",b[4])]+actual[257:],"independent-ordered-roster-mismatch"),
        ):
            with self.subTest(reason=reason),self.assertRaisesRegex(ValueError,reason):
                fold(member.scope(),iter(items),prior=prior)

    def test_identity_hold_is_not_an_invented_native_owner(self):
        _,member,_=fixture()
        first=next(rows())
        held=(*first[:2],None,"identity-held",first[4])
        summary=fold(member.scope(),[held])
        self.assertEqual((summary["physicalRows"],summary["nativeIdentityRows"],summary["identityHeldRows"]),(1,0,1))
        with self.assertRaisesRegex(ValueError,"row-fields-or-order"):
            fold(member.scope(),[(*first[:3],"identity-held",first[4])])

    def test_maintained_custody_real_invented_zip(self):
        raw,member,prior=fixture()
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"invented.zip"
            with zipfile.ZipFile(path,"x",compression=zipfile.ZIP_DEFLATED) as out:
                out.writestr(member.member,raw)
                out.writestr("usc17.xml",b"invented second member")
            actual=path.read_bytes()
            member=Member(member.edition,member.member,member.width,member.crc32,member.sha256,H(actual))
            def held(observer):
                return read_pinned(path,len(actual),H(actual),member.member,member.width,member.sha256,
                                   archive_entries=2, member_crc32=int(member.crc32,16),verify_only=True,
                                   _observer=observer)
            # Compare independently authored ordered hashes in the new archive scope.
            prior=Prior(member.scope(),N,prior.ordered_membership_sha256,
                        prior.ordered_status_sha256,prior.independent_receipt_sha256)
            out=capture(member,held,parsed,prior=prior)
            self.assertEqual(out["roster"]["physicalRows"],N)
            self.assertTrue(out["roster"]["independentPriorMatched"])
            self.assertIs(out["releaseEligible"],False)

    def test_metadata_cannot_include_raw_url_or_nested_payload(self):
        _,member,_=fixture()
        first=next(rows())
        with self.assertRaisesRegex(ValueError,"row-fields-or-order"):
            fold(member.scope(),[(first[0],"https://invalid.test/secret",*first[2:])])
        summary=fold(member.scope(),[first])
        summary["chunks"][0]["membershipSha256"]={"raw":"never encoded"}
        with self.assertRaisesRegex(ValueError,"detached-chunk-shape"):
            verify_chunks(summary,expected_roster_sha256="0"*64)

    def test_late_eof_hash_custody_and_resource_cap(self):
        raw,member,prior=fixture()
        for body in (raw[:-1],raw+b"x",bytes([raw[0]^1])+raw[1:]):
            # Change middle of authenticated row padding without causing an earlier semantic parse failure.
            if body[0]!=raw[0]:
                body=raw[:50]+bytes([97 if raw[50]!=97 else 98])+raw[51:]
            with self.assertRaises(ValueError):run(body,member,prior)
        with self.assertRaisesRegex(ValueError,"invented-outer-late-hold"):run(raw,member,prior,late=True)
        with self.assertRaisesRegex(ValueError,"EOF"):
            run(raw,member,reader=lambda read:iter([next(parsed(read))]))
        with self.assertRaisesRegex(ValueError,"roster-row-cap"):
            fold(member.scope(),rows(MAX_ROWS+1))

    def test_coherently_rehashed_counts_and_observed_summary_cannot_upgrade(self):
        raw,member,prior=fixture()
        report=run(raw,member)
        self.assertEqual(report["disposition"],"observed-only-held")
        observed=report["roster"]
        self.assertTrue(verify_chunks(observed,expected_roster_sha256=H(S(observed))))
        for rebind in (
            {"nativeIdentityRows":N,"identityHeldRows":1},
            {"nativeIdentityRows":N+1,"identityHeldRows":0},
            {"nativeIdentityRows":0,"identityHeldRows":N+1},
            {"nativeIdentityRows":True,"identityHeldRows":N-1},
            {"nativeIdentityRows":N-1,"identityHeldRows":False},
            {"independentPriorMatched":True},
            {"independentReceiptSha256":prior.independent_receipt_sha256},
        ):
            changed=dict(observed,**rebind)
            with self.subTest(rebind=rebind),self.assertRaises(ValueError):
                verify_chunks(changed,expected_roster_sha256=H(S(changed)))
        # A coherent changed object is not trusted through the old detached pin.
        changed=dict(observed, independentPriorMatched=True,
                     independentReceiptSha256=prior.independent_receipt_sha256)
        with self.assertRaisesRegex(ValueError,"detached-roster-pin"):
            verify_chunks(changed,expected_roster_sha256=H(S(observed)))
        self.assertEqual(run(raw,member,prior)["roster"]["independentPriorMatched"],True)
        self.assertIs(report["censusAuthority"],False)

    def test_chunk_detached_drop_order_and_commitment(self):
        raw,member,prior=fixture(); model=run(raw,member,prior)["roster"]
        expected=H(S(model))
        for mutate in (lambda x:x["chunks"].pop(),lambda x:x["chunks"].reverse(),
                       lambda x:x["chunks"].append(x["chunks"][0]),
                       lambda x:x["chunks"][0].update(rowCount=255)):
            altered=copy.deepcopy(model);mutate(altered)
            with self.assertRaisesRegex(ValueError,"detached-roster-pin"):
                verify_chunks(altered,expected_roster_sha256=expected)
            with self.assertRaises(ValueError):
                verify_chunks(altered,expected_roster_sha256=H(S(altered)))
