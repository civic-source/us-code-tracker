"""Invented detached controls with fixed, already-reviewed T7 metadata only."""
import copy
import unittest
import private_compact_t7_admission as m

def p(raw):
    return dict(byteLength=len(raw), sha256=m.sha(raw))

def fixture():
    inv = m.wire(dict(schemaVersion="usct.retained-source-inventory/v2", title="7", releaseLabel=m.EDITION,
        archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip", sha256=m.ARCHIVE_SHA, byteLength=m.ARCHIVE_BYTES),
        member=dict(name=m.MEMBER, sha256=m.MEMBER_SHA, byteLength=m.MEMBER_BYTES),
        listing=dict(url="https://uscode.house.gov/download.html", sha256=m.LISTING_SHA, byteLength=42898),
        selection=dict(archiveEntries=58, memberCrc32=m.MEMBER_CRC)))
    source = dict(title="7", edition=m.EDITION, archiveSha256=m.ARCHIVE_SHA, archiveBytes=m.ARCHIVE_BYTES,
                  member=m.MEMBER, memberBytes=m.MEMBER_BYTES, memberCrc32=m.MEMBER_CRC, memberSha256=m.MEMBER_SHA,
                  rosterSha256=m.ROSTER_PIN, inventory=p(inv))
    ext = dict(signedCommit="a"*40,signedTree="b"*40,recipeSha256="c"*64,runtimeManifestSha256="d"*64,
        custodySha256="e"*64,registrySnapshotSha256="f"*64,restrictionSha256="0"*64,acceptedRef="1"*40,
        acceptedTree="2"*40,acceptedPathsSha256="3"*64,priorEvidenceSha256="4"*64,
        archiveStamp=["1","2","33024","1000","1000","1",str(m.ARCHIVE_BYTES),"12345","12346"],generatedAt="2026-01-01T00:00:00.000Z")
    key=m.scope_key(ext["recipeSha256"],ext["acceptedRef"])
    review = dict(schema="usct.private-compact-t7-admission-review-worksheet/v1",state="unissued",scopeKey=key,source=copy.deepcopy(source),
        external=copy.deepcopy(ext),candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)
    c = dict(schema="usct.private-compact-t7-admission-worksheet/v1",state="unissued",purpose=m.PURPOSE,profile=m.PROFILE,source=source,
        external=ext,review=p(m.wire(review)),scopeKey=key,candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)
    return c,review,inv

def run(c,r,inv):
    rr=m.wire(r);c["review"]=p(rr);cr=m.wire(c)
    return m.validate_unissued(cr,p(cr),inv,p(inv),rr,p(rr))

class TestPlan(unittest.TestCase):
    def test_positive_never_executable(self):
        result=run(*fixture());self.assertFalse(result["actualReadAuthorized"]);self.assertFalse(result["releaseAuthority"])
        with self.assertRaises(ValueError):m.actual_entry(result)
    def test_known_identity_immutable(self):
        for key,val in (("member","usc70.xml"),("memberBytes",True),("memberCrc32","00000000"),("rosterSha256","f"*64)):
            c,r,inv=fixture();c["source"][key]=val;r["source"][key]=val
            with self.assertRaises(ValueError):run(c,r,inv)
    def test_review_cross_scope_and_external_pins(self):
        for k,val in (("acceptedRef","f"*40),("recipeSha256","f"*64),("registrySnapshotSha256","e"*64),("archiveStamp",["0"]*9)):
            c,r,inv=fixture();r["external"][k]=val
            with self.assertRaises(ValueError):run(c,r,inv)
    def test_no_issue_or_authority_repin(self):
        for key,val in (("state","issued"),("actualReadAuthorized",True),("releaseAuthority",True),("candidateOnly",1)):
            c,r,inv=fixture();c[key]=val;r[key]=val
            with self.assertRaises(ValueError):run(c,r,inv)
    def test_stable_key_review_and_time_independent(self):
        c,r,inv=fixture();old=run(c,r,inv)["scopeKey"]
        c,r,inv=fixture();c["external"]["generatedAt"]=r["external"]["generatedAt"]="2026-01-02T00:00:00.000Z"
        self.assertEqual(run(c,r,inv)["scopeKey"],old)
        self.assertNotEqual(m.scope_key("a"*64,c["external"]["acceptedRef"]),old)
    def test_raw_pin_and_canonical_wire(self):
        c,r,inv=fixture();rr=m.wire(r);cr=m.wire(c)
        with self.assertRaises(ValueError):m.validate_unissued(cr,p(cr+b"x"),inv,p(inv),rr,p(rr))
        with self.assertRaises(ValueError):m.validate_unissued(cr+b"\n",p(cr+b"\n"),inv,p(inv),rr,p(rr))

if __name__=="__main__":
    unittest.main()
