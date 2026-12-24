"""Invented arithmetic and old capture fixture, no actual read or launch."""
import json, unittest
from private_compact_t7_admission import sha, wire
from test_private_compact_owned_supervisor_adapter import fixture, p, raw
import private_compact_t7_activation_preflight as q
class Test(unittest.TestCase):
    def test_raw_and_normalized_exact_distinct(self):
        b=wire(dict(schemaVersion="usct.retained-source-inventory/v2",title="7",releaseLabel=q.EDITION,
            archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip",sha256=q.ARCHIVE_SHA,byteLength=q.ARCHIVE_BYTES),
            member=dict(name=q.MEMBER,sha256=q.MEMBER_SHA,byteLength=q.MEMBER_BYTES),
            listing=dict(url="https://uscode.house.gov/download.html",sha256=q.LISTING_SHA,byteLength=42898),
            selection=dict(archiveEntries=58,memberCrc32=q.MEMBER_CRC)))
        v=q.inventory_descriptor(b,p(b))
        self.assertEqual((v["rawInventoryBytes"],v["rawInventorySha256"]),(657,"177445bfbb8c8ff5f3d429c54fada4a58a1c20c643600f1a89cfe6e1cccc1184"))
        self.assertEqual((v["sourceInventoryBytes"],v["sourceInventorySha256"]),(764,"ccc43e2eeb968179bad91115a3540546b01bccdb403dd3624b7dd925c4a51fb4"))
        self.assertNotEqual(v["rawInventorySha256"],v["sourceInventorySha256"])
        bad=json.loads(b);bad["selection"]["memberCrc32"]="00000000"
        with self.assertRaises(ValueError):q.inventory_descriptor(wire(bad),p(wire(bad)))
        with self.assertRaises(ValueError):q.inventory_descriptor(b,p(b+b" "))
    def test_budget_no_bound(self):
        v=q.capacity_preview(2769588224,6313984,4096)
        self.assertEqual(v["remainingAboveContinuous"],622104576)
        self.assertTrue(v["startFloorMet"]);self.assertFalse(v["capacityEnvelopeFits"])
        self.assertFalse(v["actualReadAuthorized"])
        self.assertEqual(v["maxProducerWindowReservation"],238026752)
    def test_invented_capacity_boundaries(self):
        a=q.capacity_preview(3*1024**3,3500000,4096)
        floor=a["conservativeWindowFloor"]
        with self.assertRaises(ValueError):q.capacity_preview(3*1024**3,3500000,4096,floor-1)
        self.assertTrue(q.capacity_preview(3*1024**3,3500000,4096,floor)["capacityEnvelopeFits"])
        self.assertFalse(q.capacity_preview(q.START-1,3500000,4096,floor)["capacityEnvelopeFits"])
        self.assertFalse(q.capacity_preview(3*1024**3,3499999,4096,floor)["capacityEnvelopeFits"])
        self.assertFalse(q.capacity_preview(3*1024**3,3500000,4096,1024**3+1)["capacityEnvelopeFits"])
    def test_old_exact_caps(self):
        def run(f):
            s,a,w,r,index=f; ar=raw(a);w["attemptSha256"]=sha(ar);ir=raw(index);r["indexSha256"]=sha(ir)
            return q.terminal_candidate_at_old_owner_caps(*[v for b in [raw(s),ar,raw(w),raw(r),b"",ir] for v in (b,p(b))])
        f=fixture();f[2].update(elapsedMs=q.WALL_MS,peakSampledGroupRssKiB=q.RSS_KIB)
        self.assertTrue(json.loads(run(f))["independentPostflightRequired"])
        for k,v in [("elapsedMs",q.WALL_MS+1),("peakSampledGroupRssKiB",q.RSS_KIB+1),("elapsedMs",True)]:
            f=fixture();f[2][k]=v
            with self.assertRaises(ValueError):run(f)

class TestDynamic(unittest.TestCase):
    def test_dynamic_start_does_not_mint_authority(self):
        v=q.dynamic_start_preview(2769588224,6313984,4096,True)
        self.assertTrue(v["startCapacityAndExclusiveWriterAttestationMet"])
        self.assertEqual(v["earlySampleHoldFloorBytes"],2214592512)
        self.assertEqual(v["remainingAfterInitialBoundAndMargin"],288198656)
        self.assertTrue(v["noCompletionGuarantee"])
        self.assertFalse(v["hardFilesystemQuota"])
        self.assertFalse(v["actualReadAuthorized"])
        self.assertFalse(q.dynamic_start_preview(2769588224,6313984,4096,False)["startCapacityAndExclusiveWriterAttestationMet"])
        self.assertFalse(q.dynamic_start_preview(q.START-1,6313984,4096,True)["startCapacityAndExclusiveWriterAttestationMet"])
        with self.assertRaises(ValueError):q.dynamic_start_preview(2769588224,6313984,4096,1)
    def test_each_known_phase_reserve_boundary(self):
        for phase in q.PHASES:
            n=q.MEMBER_BYTES if phase=="materialize" else 100
            self.assertTrue(q.dynamic_phase_preview(phase,q.SAMPLE_FLOOR+n,n)["phaseCapacityPreviewMet"])
            self.assertFalse(q.dynamic_phase_preview(phase,q.SAMPLE_FLOOR+n-1,n)["phaseCapacityPreviewMet"])
        with self.assertRaises(ValueError):q.dynamic_phase_preview("unknown",q.SAMPLE_FLOOR+100,100)
        with self.assertRaises(ValueError):q.dynamic_phase_preview("materialize",q.SAMPLE_FLOOR+1,1)
    def test_dynamic_control_inherits_exact_worksheet_and_two_inventory_domains(self):
        from test_private_compact_t7_admission import fixture as plan_fixture
        c,r,inv=plan_fixture();rr=raw(r);c["review"]=p(rr);cr=raw(c)
        v=q.validate_dynamic_unissued(cr,p(cr),inv,p(inv),rr,p(rr))
        self.assertEqual(v["windowOwners"],100);self.assertFalse(v["actualReadAuthorized"])
        self.assertNotEqual(v["descriptor"]["rawInventorySha256"],v["descriptor"]["sourceInventorySha256"])
        r["external"]["recipeSha256"]="f"*64;rr=raw(r);c["review"]=p(rr);cr=raw(c)
        with self.assertRaises(ValueError):q.validate_dynamic_unissued(cr,p(cr),inv,p(inv),rr,p(rr))
    def test_dynamic_terminal_requires_closed_capture_and_final_sample(self):
        def run(**kw):
            s,a,w,r,index=fixture();ar=raw(a);w["attemptSha256"]=sha(ar);ir=raw(index);r["indexSha256"]=sha(ir)
            return q.dynamic_terminal_candidate(*[v for b in [raw(s),ar,raw(w),raw(r),b"",ir] for v in (b,p(b))],**kw)
        d=dict(final_available_bytes=q.SAMPLE_FLOOR,sole_writer_attested=True,owned_capture_closed=True)
        self.assertTrue(json.loads(run(**d))["independentPostflightRequired"])
        for x in (dict(final_available_bytes=q.SAMPLE_FLOOR-1),dict(sole_writer_attested=False),dict(owned_capture_closed=False)):
            with self.assertRaises(ValueError):run(**{**d,**x})

if __name__=="__main__":unittest.main()
