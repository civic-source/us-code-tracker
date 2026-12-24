"""Invented ZIP and detached synthetic approval only. No reservation or actor."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import fresh_member_measurement as m
import private_restored_member_registry as reg
import private_restored_documentary_recovery as doc
import private_restored_replacement_scan as scan
import private_restored_replacement_measurement as worker
from test_private_restored_documentary_recovery import fixture

HOST=["net:[1]","pid:[2]"]
REGISTRY="/invented/registry"
REGID=[1,2,16832,1000]
LOCK=[1,3,33152,1,1000,0,1,2]
PAYLOAD=b"invented legal text only"

def controls(path):
    review,inputs=fixture()
    def change(key,**updates):
        inputs[key]=reg.wire(dict(json.loads(inputs[key]),**updates))
    with zipfile.ZipFile(path,"w",compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("usc02.xml",PAYLOAD)
        z.writestr("usc03.xml",b"invented second")
    os.setxattr(path,"user.library-file-id",b"libfile_invented")
    os.setxattr(path,"user.library-file-version",b"0")
    stamp=m.stamp(os.stat(path))
    archive=m.digest(path.read_bytes())
    inv=json.loads(inputs["inventory"])
    with zipfile.ZipFile(path) as z:
        for row,info in zip(inv["members"],z.infolist(),strict=True):
            row.update(uncompressedBytes=info.file_size,crc32=f"{info.CRC:08x}",
                flags=info.flag_bits,compressionMethod=info.compress_type,
                compressedBytes=info.compress_size,headerOffset=info.header_offset)
    # The original archive and the separately restored Library carrier
    # have equal authenticated bytes but distinct physical identity.
    original_stamp=list(stamp);original_stamp[1]+=1
    inv["aggregate"].update(sha256=archive,bytes=stamp[5],stamp=original_stamp)
    inputs["inventory"]=reg.wire(inv)
    source=dict(review["source"],archiveSha256=archive,memberBytes=len(PAYLOAD),
                memberCrc32=inv["members"][0]["crc32"],inventorySha256=reg.digest(inputs["inventory"]))
    change("plan",**{k:v for k,v in source.items() if k!="edition"},
           archiveBytes=stamp[5],archiveStamp=original_stamp)
    change("restriction",inventorySha256=source["inventorySha256"])
    change("policy",inventorySha256=source["inventorySha256"],planSha256=reg.digest(inputs["plan"]),
           restrictionSha256=reg.digest(inputs["restriction"]),maxMemberBytes=len(PAYLOAD))
    change("custody",path=str(path),archiveSha256=archive,archiveBytes=stamp[5],archiveStamp=stamp)
    change("observation",source=source)
    change("recovery",source=source,observationSha256=reg.digest(inputs["observation"]),
           currentCustodySha256=reg.digest(inputs["custody"]),
           currentRestrictionSha256=reg.digest(inputs["restriction"]))
    review.update(source=source,pins={k:reg.digest(v) for k,v in inputs.items()})
    r=reg.wire(review)
    evidence=dict(review_raw=r,review_sha256=reg.digest(r),inputs=inputs)
    raw=doc.documentary_recovery(**evidence)
    p=json.loads(raw);evidence["proposalSha256"]=reg.digest(raw)
    intent=dict(schema=scan.INTENT,proposalSha256=evidence["proposalSha256"],
        replacementKey=p["replacementKey"],legacyMemberKey=p["legacyMemberKey"],
        executableRecipeSha256=p["executableRecipeSha256"],source=source,
        custodySha256=p["custodySha256"],restrictionSha256=p["restrictionSha256"],authority=False)
    evidence["intent_raw"]=reg.wire(intent);evidence["intent_sha256"]=reg.digest(evidence["intent_raw"])
    approval=dict(schema=scan.APPROVAL,intentSha256=evidence["intent_sha256"],
        proposalSha256=evidence["proposalSha256"],registryPath=REGISTRY,registryIdentity=REGID,
        lockStamp=LOCK,occupiedLegacyKeys=[],occupiedReplacementKeys=[],
        independentApprovalSha256="a"*64,decision="reserve-once")
    evidence["approval_raw"]=reg.wire(approval);evidence["approval_sha256"]=reg.digest(evidence["approval_raw"])
    # Independently specified literal v2 record ABI (not the validator output).
    claim=reg.wire(dict(schema=scan.RECORD,recipeConflictKey=p["replacementKey"],proposal=p,hostNS=HOST,
                    intentSha256=evidence["intent_sha256"],approvalSha256=evidence["approval_sha256"]))
    return dict(path=str(path),evidence=evidence,host=HOST,registry_path=REGISTRY,registry_id=REGID,
        lock_stamp=LOCK,claim_raw=claim,claim_sha256=reg.digest(claim),
        reviewed_recipe_sha256=reg.digest(inputs["newRecipe"]))

class ReplacementWorker(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.path=Path(d.name)/"invented.zip";self.args=controls(self.path)
    def test_invented_zip_receipt(self):
        inputs=self.args["evidence"]["inputs"]
        self.assertNotEqual(json.loads(inputs["plan"])["archiveStamp"],json.loads(inputs["custody"])["archiveStamp"])
        actual=worker.measure_replacement_worker(**self.args)
        p=json.loads(self.args["claim_raw"])["proposal"]
        self.assertEqual(actual["schema"],worker.SCHEMA)
        self.assertEqual(actual["memberSha256"],m.digest(PAYLOAD))
        self.assertEqual(actual["memberBytes"],len(PAYLOAD))
        self.assertEqual(actual["legacyMemberKey"],p["legacyMemberKey"])
        self.assertEqual(actual["replacementKey"],p["replacementKey"])
        self.assertEqual(actual["registryCommitSha256"],self.args["claim_sha256"])
        self.assertTrue(actual["originalMemberEofVerified"])
        self.assertFalse(actual["workerExitObserved"] or actual["outerExitObserved"] or actual["releaseAuthority"])
    def test_wrong_claim_key_or_review_before_read(self):
        claim=json.loads(self.args["claim_raw"]);claim["recipeConflictKey"]="b"*64
        raw=reg.wire(claim)
        with patch.object(worker,"_read_restored_selected") as read:
            for bad in (dict(self.args,claim_raw=raw,claim_sha256=reg.digest(raw)),
                        dict(self.args,claim_sha256="b"*64),
                        dict(self.args,reviewed_recipe_sha256="b"*64),
                        dict(self.args,evidence=dict(self.args["evidence"],intent_sha256="b"*64)),
                        dict(self.args,evidence=dict(self.args["evidence"],approval_sha256="b"*64))):
                with self.assertRaisesRegex(ValueError,"replacement-worker-held"):
                    worker.measure_replacement_worker(**bad)
            read.assert_not_called()
    def test_eof_failure_and_wrong_custody_hold(self):
        with patch.object(m,"_measure_selected",side_effect=EOFError):
            with self.assertRaisesRegex(ValueError,"replacement-worker-held"):
                worker.measure_replacement_worker(**self.args)
        # Same bytes, changed carrier stamp is independently refused.
        old=os.stat(self.path)
        os.utime(self.path,ns=(old.st_atime_ns,old.st_mtime_ns+1000000))
        with self.assertRaisesRegex(ValueError,"replacement-worker-held"):
            worker.measure_replacement_worker(**self.args)
        self.path.write_bytes(b"incorrect")
        with self.assertRaisesRegex(ValueError,"replacement-worker-held"):
            worker.measure_replacement_worker(**self.args)

if __name__=="__main__":unittest.main()
