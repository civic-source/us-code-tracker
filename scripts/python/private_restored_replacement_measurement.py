"""Opt-in replacement worker measurement seam; no actor or reservation entrypoint.

The future controlled parent supplies the exact independent approval and
durably read-back claim under its held registry lock. This module does not
establish that a lock is live, an invocation is unique, or a child exited.
Only an independently verified parent/outer receipt can attest those facts.
"""
import json
import os
import re
import zipfile
import zlib

import fresh_member_measurement as measurement
import private_restored_member_registry as registry
import private_restored_replacement_scan as replacement

SCHEMA="usct.private-restored-replacement-digest-worker-receipt/v1"
need=measurement.need


def approved_replacement(*,evidence,host,registry_path,registry_id,lock_stamp,
                         claim_raw,claim_sha256,reviewed_recipe_sha256):
    """Verify detached inputs and the exact v2 claim; perform no I/O."""
    need(type(claim_raw) is bytes and 0<len(claim_raw)<=registry.CAP and
         registry.hexpin(claim_sha256) and registry.digest(claim_raw)==claim_sha256 and
         registry.hexpin(reviewed_recipe_sha256))
    record,_=replacement.reviewed_claim(evidence,host,registry_path,registry_id,lock_stamp)
    need(registry.wire(record)==claim_raw)
    p=record["proposal"]
    need(p["newRecipeSha256"]==reviewed_recipe_sha256)
    inputs=evidence["inputs"]
    # The independent executable recipe pin must have been checked against
    # the sealed actual worker/reader closure by its caller, not this decoder.
    review=registry.parse(evidence["review_raw"])
    plan,row=measurement.approved(inputs["inventory"],inputs["listing"],inputs["plan"],
        inputs["policy"],review["pins"]["policy"],inputs["restriction"],p["restrictionSha256"])
    restored=registry.parse(inputs["custody"])
    need(measurement.digest(inputs["custody"])==p["custodySha256"] and
         all(type(restored[k]) is type(plan[k]) and restored[k]==plan[k]
             for k in ("archiveBytes","archiveEntries","archiveSha256")) and
         p["legacyMemberKey"]==measurement.measurement_conflict_key(plan["archiveSha256"],plan["member"]) and
         re.fullmatch(r"usc[0-9]{2}\.xml",plan["member"]) is not None)
    width=plan["memberBytes"]
    if width>measurement.RESTORED_STANDARD_CAP:
        need(width<=measurement.MAX_BYTES and json.loads(inputs["policy"])["maxMemberBytes"]==width)
    return record,restored,plan,row


def _read_restored_selected(path,inventory,restored,chosen):
    """Replacement-only outer custody envelope over the unchanged measured reader."""
    path=os.fspath(path)
    need(path==restored['path']==os.path.realpath(path))
    def restored_fd(stream):
        fd=stream.fileno()
        need(measurement.stamp(os.lstat(path))==measurement.stamp(os.fstat(fd))==restored['archiveStamp'] and
             os.getxattr(fd,'user.library-file-id')==restored['libraryFileId'].encode('ascii') and
             os.getxattr(fd,'user.library-file-version')==b'0')
    results=[]
    with measurement._hold_pinned_archive(path,restored['archiveBytes'],restored['archiveSha256'],
                              _preflight=restored_fd) as stream:
        measurement.bound_selected_directory(stream,restored['archiveEntries'])
        with zipfile.ZipFile(stream) as archive:
            members=measurement._selected_rows(archive,restored['archiveEntries'])
            inv=json.loads(inventory)
            need(members.keys()=={r['filename'] for r in inv['members']})
            for p,row in chosen:
                results.append(measurement._measure_selected(archive,members.get(p['member']),stream,p,row))
        restored_fd(stream)
    return results


def measure_replacement_worker(*,path,evidence,host,registry_path,registry_id,lock_stamp,
                               claim_raw,claim_sha256,reviewed_recipe_sha256):
    """Digest-only worker seam; caller must enforce the separately approved lifecycle.

    The successful return is not a true worker/outer exit receipt and is
    unqualified until that transport and teardown are independently verified.
    """
    try:
        record,restored,plan,row=approved_replacement(evidence=evidence,host=host,
            registry_path=registry_path,registry_id=registry_id,lock_stamp=lock_stamp,
            claim_raw=claim_raw,claim_sha256=claim_sha256,reviewed_recipe_sha256=reviewed_recipe_sha256)
        (size,crc,sha),=_read_restored_selected(
            path,evidence["inputs"]["inventory"],restored,[(plan,row)])
        need(size==plan["memberBytes"] and f"{crc:08x}"==plan["memberCrc32"] and registry.hexpin(sha))
        p=record["proposal"]
        return dict(schema=SCHEMA,archiveSha256=restored["archiveSha256"],
            edition=p["source"]["edition"],generation=plan["generation"],
            inventorySha256=plan["inventorySha256"],listingSha256=plan["listingSha256"],
            restrictionSha256=p["restrictionSha256"],restoredCustodySha256=p["custodySha256"],
            legacyMemberKey=p["legacyMemberKey"],replacementKey=p["replacementKey"],
            executableRecipeSha256=p["executableRecipeSha256"],newRecipeSha256=p["newRecipeSha256"],
            proposalSha256=evidence["proposalSha256"],intentSha256=record["intentSha256"],
            approvalSha256=record["approvalSha256"],registryCommitSha256=claim_sha256,
            member=plan["member"],memberBytes=size,memberCrc32=f"{crc:08x}",memberSha256=sha,
            originalMemberEofVerified=True,measurementOnly=True,historicalNeverIssuedProven=False,
            workerExitObserved=False,outerExitObserved=False,candidateAuthority=False,
            censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,
            releaseAuthority=False)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,EOFError,
            zipfile.BadZipFile,zlib.error,RecursionError):
        raise ValueError("replacement-worker-held") from None
