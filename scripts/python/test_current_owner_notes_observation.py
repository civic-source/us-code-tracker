"""Invented, in-memory private owner Notes observations; no source or stage I/O."""
import json
import unittest

from current_owner_notes_observation import H, N, observe_owner_notes, wire

def exercise(*,kind="regular", status=None, qnotes=N+"notes", aliases=False, duplicate=False,
             try_absent=False, nested=False, expected_slot=None, descendant=N+"ref", large=False):
    q=N+("section" if kind=="regular" else "courtRule")
    loc="/us/usc/t9/s1" if kind=="regular" else "/us/usc/t18a/courtRules/Crim/rule2"
    owner="id00000001-0000-0000-0000-000000000000"
    wrapper="id00000002-0000-0000-0000-000000000000"
    attrs={"id":owner,"identifier":loc}
    if status is not None:attrs["status"]=status
    rows=[["open",q,sorted([list(e) for e in attrs.items()])],["open",N+"num",[]],
          ["text","Invented owner number"],["close",N+"num"]]
    selected=[["open",qnotes,[["id",wrapper]]],["open",N+"note",[]],["open",N+"p",[]],
              ["text","Invented " if not large else "x"*33000],["open",descendant,
              [["{urn:other}href","/us/usc/t9/s2"]] if aliases else [["href","/us/usc/t9/s2"]]],
              ["text","Reference"],["close",descendant],["tail","."],["close",N+"p"],["close",N+"note"],
              ["close",qnotes]]
    if not try_absent:
        if nested:rows.append(["open",N+"content",[]])
        rows.extend(selected)
        if duplicate:rows.extend(selected)
        if nested:rows.append(["close",N+"content"])
        rows.append(["tail","\n "])
    rows.append(["close",q])
    frame=wire(dict(ownerOrdinal=0,outcome="ordinary",context=([[N+"title","/us/usc/t9",None]] if kind=="regular" else
                    [[N+"appendix","/us/usc/t18a",None],[N+"courtRules","/us/usc/t18a/courtRules/Crim",None]]),events=rows))
    s=dict(schema="usct.private-owner-notes-frame-scope/v1",member="usc09.xml" if kind=="regular" else "usc18a.xml",
           edition="Online@119-162not155",memberSha256="a"*64,owner=owner,identifier=loc,
           ownerOrdinal=0,physicalOrdinals=[1,2,3],ownerQName=q,publisherStatus=status,frameSha256=H(frame))
    if expected_slot is not None:s["ownerOrdinal"]=expected_slot
    raw=wire(s)
    return observe_owner_notes(frame,frame_sha256=H(frame),scope=raw,scope_sha256=H(raw))
class OwnerNotesTest(unittest.TestCase):
    def test_exact_regular_and_appendix_present_preserve_literals_and_tail(self):
        for kind in ("regular","appendix"):
            with self.subTest(kind=kind):
                report,private=exercise(kind=kind)
                self.assertEqual((report["state"],report["sourceNotesSlot"]),("present-observed",1))
                self.assertEqual(report["notesSha256"],H(private))
                self.assertEqual(report["publisherStatusClass"],"undeclared")
                self.assertIs(report["physicalOrdinalsRecomputed"],False)
                self.assertTrue(all(report[k] is False for k in
                    ("typedAdmission","routeAuthority","searchAuthority","releaseAuthority")))
                self.assertNotIn("Invented",wire(report).decode())
                body=json.loads(private)
                self.assertEqual(body["wrapperTail"],"\n ")
                self.assertIn(["tail","."],body["events"])
                self.assertIn(["open",N+"ref",[["href","/us/usc/t9/s2"]]],body["events"])

    def test_absence_and_status_hold_not_interchangeable(self):
        report,private=exercise(try_absent=True)
        self.assertEqual((report["state"],report["publisherStatusClass"],report["phase"]),
                         ("absent-observed","undeclared","complete-owner-frame"))
        self.assertIsNone(private)
        for raw_status,kind,phase in [
                ("active","unknown","owner-identity-status"),
                ("renumbered","unknown","owner-identity-status"),
                ("repealed","repealed","owner-nonoperative"),
                ("unknown status value","unknown","owner-identity-status")]:
            report,private=exercise(status=raw_status,try_absent=True)
            self.assertEqual((report["state"],report["publisherStatusClass"],report["phase"]),("held",kind,phase))
            self.assertIsNone(report["notesSha256"])
            self.assertIsNone(private)

    def test_ambiguous_scope_or_unsupported_shape_holds_without_private_bytes(self):
        for kwargs,why in [
            (dict(duplicate=True),"notes-scope"),(dict(nested=True),"notes-scope"),
            (dict(qnotes="{urn:foreign}notes"),"notes-scope"),(dict(aliases=True),"notes-shape"),
            (dict(descendant=N+"unspecified"),"notes-shape"),(dict(large=True),"notes-byte-cap")]:
            with self.subTest(kwargs=kwargs):
                report,private=exercise(**kwargs)
                self.assertEqual((report["state"],report["phase"]),("held",why))
                self.assertIsNone(private)

    def test_crossed_owner_ordinal_never_emits_a_partial_report(self):
        with self.assertRaisesRegex(ValueError,"^private-owner-notes-scope-held$"):
            exercise(expected_slot=9)

if __name__=="__main__":
    unittest.main()
