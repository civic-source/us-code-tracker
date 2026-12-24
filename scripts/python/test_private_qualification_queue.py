"""Source-free complete synthetic manifest and receipt join."""
import copy
import unittest
from private_qualification_queue import queue, queue_edition
from private_stage_receipt_index import export_index, wire as index_wire
from test_release_coverage import fixture, h, witness_for, wire


def made():
    c,m,_=fixture()
    present={r["slot"] for r in c["slots"]}
    for n in list(range(1,55))+["5A","11A","18A","28A","50A"]:
        slot=f"usc:{n}"
        if slot in present:
            continue
        member=f"usc{n:02}.xml" if isinstance(n,int) else {"5A":"usc05A.xml","11A":"usc11a.xml","18A":"usc18a.xml","28A":"usc28a.xml"}[n]
        c["slots"].append(dict(slot=slot,family="regular" if isinstance(n,int) else "appendix",
                               requirement="required",member=member,interpretation="owner-bearing"))
        m["members"][slot]=dict(slot=slot,acquisition="unobserved",memberBytes=None,memberCrc32=None,
                               memberSha256=None,census="unknown",censusSha256=None,ownerCount=None,
                               noticeSha256=None,owners=[])
        for method in c["methodIdentities"]:
            c["methodIdentities"][method].append(member)
            m["methods"][method]["identities"].append(member)
    m["contractSha256"]=h(wire(c))
    w=witness_for(c,m)
    return c,m,w


def indexed(member="usc02.xml", edition="Online@1-1", state="complete", archive="archive", recipe="recipe"):
    a={"input":b"synthetic"}
    s=dict(schema="usct.private-stage-receipt-scope/v1",stage="census",member=member,edition=edition,
           archiveSha256=h(archive),recipeSha256=h(recipe),inputPins={"input":h(a["input"])},
           observationState=state)
    sr=index_wire(s);sp=h(sr)
    ir=export_index(scope_raw=sr,scope_sha256=sp,artifacts=a)
    return dict(index_raw=ir,index_sha256=h(ir),scope_raw=sr,scope_sha256=sp,artifacts=a)


class QueueTest(unittest.TestCase):
    def test_complete_manifest_and_nonpromoting_receipt(self):
        c,m,w=made()
        r=self.run_queue(c,m,w,[indexed()])
        self.assertEqual((r["displayedSlots"],r["requiredMembers"],r["reservedSlots"]),(59,58,1))
        self.assertIsNone(r["nationalOwnerDenominator"])
        self.assertIs(r["releaseAuthority"],False)
        self.assertEqual(len(r["rows"]),59)
        rows={x["slot"]:x for x in r["rows"]}
        self.assertEqual((rows["usc:2"]["nextStage"],rows["usc:2"]["census"],rows["usc:2"]["nextAction"]),
                         ("census","unknown","review-complete-receipt"))
        self.assertEqual(rows["usc:4"]["nextStage"],"acquisition")
        self.assertEqual(rows["usc:53"]["coverageState"],"reserved")
        self.assertEqual(rows["usc:50A"]["coverageState"],"notice-census-only")
        absent=self.run_queue(c,m,w,[])
        changed=self.run_queue(c,m,w,[indexed(edition="Online@1-2")])
        self.assertEqual([x["slot"] for x,y in zip(r["rows"],absent["rows"]) if x!=y],["usc:2"])
        self.assertEqual([x["slot"] for x,y in zip(r["rows"],changed["rows"]) if x!=y],["usc:2"])
        self.assertEqual(next(x for x in changed["rows"] if x["slot"]=="usc:2")["receiptState"],"stale")

    def test_all_required_receipts_do_not_shrink_or_promote(self):
        c,m,w=made()
        receipts=[indexed(member=row["member"]) for row in c["slots"] if row["member"] is not None]
        self.assertEqual(len(receipts),58)
        full=self.run_queue(c,m,w,receipts)
        self.assertEqual(len(full["rows"]),59)
        self.assertEqual(full["knownOwnerLowerBound"],2)
        self.assertIsNone(full["nationalOwnerDenominator"])
        self.assertIs(full["executionAuthorized"],False)

    def test_stale_takes_precedence_and_all_manifest_pins_are_bound(self):
        c,m,w=made()
        m["members"]["usc:2"]["census"]="held"
        w=witness_for(c,m)
        for stale in (indexed(archive="old archive",state="held"),indexed(recipe="old recipe",state="held")):
            result=self.run_queue(c,m,w,[stale])
            r=next(x for x in result["rows"] if x["slot"]=="usc:2")
            self.assertEqual((r["coverageState"],r["receiptState"],r["nextAction"]),
                             ("held","stale","review-stale-receipt"))
        base=self.run_queue(c,m,w,[indexed(),indexed(member="usc04.xml")])
        reverse=self.run_queue(c,m,w,[indexed(member="usc04.xml"),indexed()])
        self.assertEqual(base,reverse)
        changed=self.run_queue(c,m,w,[indexed(),indexed(member="usc04.xml",state="held")])
        self.assertEqual(base["rows"],changed["rows"])
        self.assertNotEqual(base["receiptManifest"],changed["receiptManifest"])
        changed_recipe=self.run_queue(c,m,w,[],recipe="another recipe")
        self.assertNotEqual(changed_recipe["recipePins"],base["recipePins"])

    def test_retained_v2_edition_and_digest_spelling(self):
        c,m,w=made()
        c["edition"]={"release":"pl-119-162","exclusions":["155"]}
        m["edition"]=c["edition"]
        m["contractSha256"]=h(wire(c))
        w=witness_for(c,m)
        r=self.run_queue(c,m,w,[indexed(edition="Online@119-162not155")])
        row=next(v for v in r["rows"] if v["slot"]=="usc:2")
        self.assertEqual(row["receiptState"],"complete")
        self.assertEqual(queue_edition(c["edition"]),"Online@119-162not155")
        self.assertEqual(queue_edition({"release":"119-162","exclusions":["119-155"]}),"Online@119-162not155")
        self.assertEqual(queue_edition({"release":"1-1","exclusions":[]}),"Online@1-1")
        for bad in (
            {"release":"pl-119-162","exclusions":["155","150"]},
            {"release":"pl-119-162","exclusions":["155","155"]},
            {"release":"pl-119-162","exclusions":["162"]},
            {"release":"pl-119-162","exclusions":["0155"]},
            {"release":"pl-119-0162","exclusions":[]},
            {"release":"119-162","exclusions":["155"]},
            {"release":"pl-119-162","exclusions":["119-155"]},
        ):
            with self.assertRaises(ValueError):
                queue_edition(bad)

    def test_duplicate_and_changed_bytes_refuse(self):
        c,m,w=made()
        good=indexed()
        bad=copy.deepcopy(good);bad["artifacts"]["input"]=b"changed"
        for receipts in ([good,good],[bad]):
            with self.assertRaises(ValueError):
                self.run_queue(c,m,w,receipts)

    def run_queue(self,c,m,w,receipts,recipe="recipe"):
        cr,mr,wr=map(wire,(c,m,w))
        return queue(contract_bytes=cr,contract_pin=h(cr),metadata_bytes=mr,metadata_pin=h(mr),
                     witness_bytes=wr,witness_pin=h(wr),archive_sha256=h("archive"),
                     recipe_pins={"census":h(recipe)},receipts=receipts)


if __name__ == '__main__':
    unittest.main()
