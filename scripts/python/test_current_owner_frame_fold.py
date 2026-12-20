"""Candidate frame transaction and a pinned publisher-fragment transport test."""
import io
import json
from pathlib import Path
from unittest import TestCase
import sys
import zlib
from current_owner_frame_fold import canon, digest, finalize_test_batch
from olrc_archive_member import _consume_member_stream

# The guarded observer imports a sibling script via the repo root.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

FIXTURE_SHA256 = "b8785f440923151fc4b3ee8cafe1067d2dc83737ceb215f3816a0248410ce2f0"

NS="http://xml.house.gov/schemas/uslm/1.0|"
CONTEXT=[[NS+"title","/us/usc/t9","fixture-title"],
         [NS+"chapter","/us/usc/t9/ch1","fixture-chapter"]]
# Synthetic title transport is separate from the exact independently specified
# frame expectations, not a claim of actual event extraction.
SOURCE=b'<title><section id="a"><p>A<ref href="/law">ref</ref> tail</p></section><section status="repealed"/><notes/></title>'
POSITIVE=(
    {"ownerOrdinal":0,"outcome":"ordinary","context":CONTEXT,"events":[
        ["open",NS+"section",[["id","a"]]],["open",NS+"p",[]],["text","A"],
        ["open",NS+"ref",[["href","/law"]]],["text","ref"],["close",NS+"ref"],
        ["tail"," tail"],["close",NS+"p"],["close",NS+"section"]]},
    {"ownerOrdinal":1,"outcome":"nonoperative","context":CONTEXT,"events":[
        ["open",NS+"section",[["status","repealed"]]],["close",NS+"section"]]},
    {"ownerOrdinal":2,"outcome":"ownerless-editorial","context":CONTEXT,"events":[
        ["open",NS+"notes",[]],["close",NS+"notes"]]},
)
FRAMES=tuple(canon(row) for row in POSITIVE)
EXPECTED=canon({"schema":"usct.private-owner-frame-test/v1","memberBytes":len(SOURCE),
                "memberSha256":digest(SOURCE),"frameSha256":[digest(f) for f in FRAMES]})
PIN=digest(EXPECTED)


class CurrentOwnerFrameFoldTest(TestCase):
    def test_exact_frame_order_and_boundary_only(self):
        actual, meta=finalize_test_batch((SOURCE[:9],SOURCE[9:]),iter(FRAMES),EXPECTED,PIN)
        self.assertEqual(actual,FRAMES)
        self.assertEqual(meta,{"candidateOnly":True,"releaseEligible":False,
                               "memberSha256":digest(SOURCE),"frames":3})

    def test_last_byte_stale_expected_and_slot_change_produce_no_frame(self):
        for chunks, frames, receipt, pin in (
            ((SOURCE[:-1],b"!"),FRAMES,EXPECTED,PIN),
            ((SOURCE,),FRAMES,EXPECTED+b" ",PIN),
            ((SOURCE,),tuple(reversed(FRAMES)),EXPECTED,PIN),
            ((SOURCE,),(FRAMES[0].replace(b' tail',b' Tail'),*FRAMES[1:]),EXPECTED,PIN),
        ):
            committed=[]
            with self.assertRaisesRegex(ValueError,"private-owner-frame-hold"):
                committed.extend(finalize_test_batch(chunks,iter(frames),receipt,pin)[0])
            self.assertEqual(committed,[])

    def test_selected_holder_embargoes_reviewed_real_tapes_until_carrier_eof(self):
        # Reuse the separately reviewed genuine §§207/303 tapes, not raw OLRC XML.
        # This synthetic byte carrier deliberately has no publisher authority and
        # its test receipt must not substitute for the real source-member receipt.
        fixture_path = (Path(__file__).resolve().parents[2] /
                        "packages/transformer/src/__tests__/fixtures/owned-frame-replay-title9.json")
        fixture_raw = fixture_path.read_bytes()
        self.assertEqual(digest(fixture_raw), FIXTURE_SHA256)
        fixture = json.loads(fixture_raw)
        frames = tuple(row["raw"].encode("utf-8") for row in fixture["frames"])
        frame_pins = (
            "8482867800777ff042bd1b0ca00a70be3920ff61386e6e52180ee567169455d6",
            "dfc26ef290b47edee4ad8237bebb9b8134f537cf4bf955ea26dec454caf9f597",
        )
        self.assertEqual(tuple(digest(frame) for frame in frames), frame_pins)
        self.assertEqual(tuple(json.loads(fixture["receiptJson"])["frameSha256"]), frame_pins)

        data = b"bounded synthetic selected-member transaction"
        source_sha, source_crc = digest(data), zlib.crc32(data)
        receipt = canon({"schema": "usct.private-owner-frame-test/v1",
                         "memberBytes": len(data), "memberSha256": source_sha,
                         "frameSha256": list(frame_pins)})
        receipt_pin = digest(receipt)

        class Metered(io.BytesIO):
            at_eof = False

            def read(self, size):
                value = super().read(size)
                if not value:
                    self.at_eof = True
                return value

        def observer(read):
            chunks = iter(lambda: read(7), b"")
            return finalize_test_batch(chunks, iter(frames), receipt, receipt_pin)

        good = Metered(data)
        result, _ = _consume_member_stream(good, len(data), source_sha, source_crc, _observer=observer)
        self.assertTrue(good.at_eof)
        self.assertEqual(result, frames)

        bad = Metered(data[:-1] + b"!")
        exposed = []
        with self.assertRaisesRegex(ValueError, "Member byte pin mismatch"):
            exposed.extend(_consume_member_stream(bad, len(data), source_sha, source_crc,
                                                  _observer=observer)[0])
        self.assertTrue(bad.at_eof, "valid-length mutation must fail after EOF, not before")
        self.assertEqual(exposed, [])

        def omitted_eof(read):
            self.assertEqual(read(len(data)), data)
            return frames

        with self.assertRaisesRegex(ValueError, "did not reach authenticated member EOF"):
            exposed.extend(_consume_member_stream(Metered(data), len(data), source_sha, source_crc,
                                                  _observer=omitted_eof))
        self.assertEqual(exposed, [])

        moved = json.loads(frames[1])
        moved["context"][1] = json.loads(frames[0])["context"][1]
        altered = (frames[0], canon(moved))
        self.assertNotEqual(altered[1], frames[1])

        def incorrect_parent(read):
            return finalize_test_batch(iter(lambda: read(7), b""), iter(altered), receipt, receipt_pin)

        with self.assertRaisesRegex(ValueError, "private-owner-frame-hold"):
            exposed.extend(_consume_member_stream(Metered(data), len(data), source_sha, source_crc,
                                                  _observer=incorrect_parent)[0])
        self.assertEqual(exposed, [])



class GuardedSourceFrameTest(TestCase):
    # Publisher-native §26 byte extent [178825,181126) from usc13.xml
    # PL119-162 excluding 119-155. The envelope below is a test carrier only.
    def fixture(self, root, *, mutation=False, oversized=False, large_tail=None):
        from collections import Counter
        from xml.etree.ElementTree import fromstring
        from zipfile import ZipFile
        from olrc_candidate_roster import NS

        fixtures = Path(__file__).parents[1] / "__tests__/fixtures/genuine-olrc"
        source = (fixtures / "title13-section26-source-fragment.xml").read_bytes()
        self.assertEqual(digest(source), "86fa8c31bf4c41296769593fc99d3b708810af188770c41c74bae625379a6b43")
        original = (fixtures / "title13-section26-detached-frame.json").read_bytes()
        self.assertEqual(digest(original), "5b9fbba40021e01d392365344188a5e82d7d312bf482a2530384a7abbc5faa5f")
        frame = json.loads(original)
        frame["ownerOrdinal"] = 0
        context = [[tag.rsplit("}", 1)[-1], i, p] for tag, i, p in frame["context"]]
        ancestry = "".join(f'<{tag} identifier="{i}" id="{p}"><num value="{n}">{n}</num>'
                           for (tag, i, p), n in zip(context, ("13", "1", "II"), strict=True))
        prefix = (f'<uscDoc xmlns="{NS}" identifier="/us/usc/t13"><meta>'
                  '<docPublicationName>Online@119-162not155</docPublicationName><docNumber>13</docNumber>'
                  f'</meta><main>{ancestry}').encode()
        suffix = b'</subchapter></chapter></title></main></uscDoc>'
        if mutation:
            self.assertEqual(source.count(b'date="1957-08-28"'), 1)
            source = source.replace(b'date="1957-08-28"', b'date="1957-08-27"')
        if oversized:
            # Each XML attribute stays under its native lexical cap. Its JSON
            # escaping doubles the byte cost, so aggregate capture must stop.
            large = b'<p class="' + bytes([92])*16384 + b'">x</p>'
            source = source.replace(b'</content>', large*140 + b'</content>', 1)
        # Test-only carrier padding outside the selected owner, after its closing tag.
        # Keep a single legal XML whitespace byte switch for a real EOF mutant.
        if large_tail is not None:
            self.assertIn(large_tail, (b' ', b'\t'))
            suffix = b' ' * (2 * 1024 * 1024) + large_tail + suffix
        data = prefix + source + suffix
        row = {"publisherId": "idbd03528d-76cd-11f0-842a-a3c49cc8bf0c",
               "identifier": "/us/usc/t13/s26", "label": "26", "slot": 1,
               "sourceStatus": None, "disposition": "chapter", "groupMembers": None,
               "path": "statutes/title-13/chapter-1/section-26.md",
               "directRoles": ["num", "heading", "content", "sourceCredit", "notes"]}
        archive = root / "carrier.zip"
        with ZipFile(archive, "w") as z:
            z.writestr("usc13.xml", data)
            z.writestr("usc14.xml", b"unselected")
        roster = {"candidateOnly": True, "releaseEligible": False,
                  "completeDirectCohort": True, "edition": "PL 119-162not155",
                  "member": "usc13.xml", "memberBytes": len(data), "memberSha256": digest(data),
                  "scope": context, "excludedEditorialOwnerlike": 0, "records": [row]}
        tree = fromstring(data)
        def counts(n):
            return dict(start=n, end=n, upper=n)
        def depth(t):
            return 1 + max((depth(c) for c in t), default=0)
        kids = []
        for i, child in enumerate(tree.find(f"./{{{NS}}}main/{{{NS}}}title")):
            kids.append(dict(kind="whole-subtree", ordinalPath=[i], qname=child.tag,
                             identifier=child.get("identifier"), publisherId=child.get("id"),
                             **counts(sum(1 for _ in child.iter()))))
        total = sum(1 for _ in tree.iter())
        quota = {k: roster[k] for k in ("candidateOnly", "releaseEligible", "edition",
                                      "member", "memberBytes", "memberSha256")}
        quota.update(schema="usct.detached-native-structural-meter/v1",
                     profile="title-direct-or-minimal-native-recursive-split",
                     rosterSha256=digest(canon(roster)), memberCrc32=f"{zlib.crc32(data):08x}",
                     archiveEntries=2, archiveBytes=archive.stat().st_size,
                     archiveSha256=digest(archive.read_bytes()), subtrees=kids,
                     envelope=counts(total-sum(c["start"] for c in kids)), aggregate=counts(total),
                     namespaces=dict(Counter(e.tag[1:].split("}", 1)[0] for e in tree.iter())),
                     maxDepth=depth(tree), maxAttrs=max(len(e.attrib) for e in tree.iter()),
                     maxAttributeChars=max(sum(len(k)+len(v) for k,v in e.attrib.items())
                                           for e in tree.iter()))
        return archive, quota, roster, canon(frame)

    def arguments(self, quota, roster):
        qr, rr = canon(quota), canon(roster)
        return dict(quota_raw=qr, quota_sha256=digest(qr), roster_raw=rr, roster_sha256=digest(rr))

    def test_pinned_source_frame_and_unchanged_metadata(self):
        from tempfile import TemporaryDirectory
        from olrc_candidate_roster import observe_pinned_roster, capture_pinned_owner_frame
        with TemporaryDirectory() as folder:
            archive, q, r, pinned = self.fixture(Path(folder))
            args = self.arguments(q, r)
            before = observe_pinned_roster(archive, **args)
            after, frame = capture_pinned_owner_frame(archive, **args, owner_ordinal=0,
                                                     expected_frame_sha256=digest(pinned))
            self.assertEqual((after, frame), (before, pinned))
            self.assertNotIn("events", before)
            from unittest.mock import patch
            with patch("olrc_candidate_roster.BLOCK", 3):
                split = capture_pinned_owner_frame(archive, **args, owner_ordinal=0,
                                                   expected_frame_sha256=digest(pinned))
            self.assertEqual(split, (before, pinned))

    def test_late_member_pin_or_semantic_pin_cannot_return_frame(self):
        from tempfile import TemporaryDirectory
        from olrc_candidate_roster import capture_pinned_owner_frame
        with TemporaryDirectory() as folder:
            archive, q, r, pinned = self.fixture(Path(folder))
            valid = self.arguments(q, r)
            bad_r = {**r, "memberSha256": "f"*64}
            bad_q = {**q, "memberSha256": "f"*64, "rosterSha256": digest(canon(bad_r))}
            observed = []
            for args, expected, ordinal in ((self.arguments(bad_q,bad_r), digest(pinned), 0),
                                            (valid, "f"*64, 0), (valid, digest(pinned), 1)):
                with self.assertRaises(ValueError):
                    observed.extend(capture_pinned_owner_frame(archive, **args, owner_ordinal=ordinal,
                                                               expected_frame_sha256=expected))
            self.assertEqual(observed, [])
            # Refreshed outer and member pins cannot authorize a changed source atom.
            altered, mq, mr, _ = self.fixture(Path(folder), mutation=True)
            with self.assertRaisesRegex(ValueError, "Detached source frame differs"):
                capture_pinned_owner_frame(altered, **self.arguments(mq, mr), owner_ordinal=0,
                                           expected_frame_sha256=digest(pinned))

    def test_large_member_exports_frame_only_after_selected_digest_eof(self):
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from olrc_candidate_roster import _CandidateOwnerFrame, capture_pinned_owner_frame

        with TemporaryDirectory() as folder:
            archive, q, r, expected_frame = self.fixture(Path(folder), large_tail=b" ")
            self.assertGreater(q["memberBytes"], 2 * 1024 * 1024)
            self.assertLess(q["memberBytes"], 3 * 1024 * 1024)
            # Expected frame comes from the same independently pinned original
            # public §26 frame as the small-carrier control, not from this capture.
            pin = digest(expected_frame)
            metadata, actual = capture_pinned_owner_frame(
                archive, **self.arguments(q, r), owner_ordinal=0, expected_frame_sha256=pin)
            self.assertEqual(actual, expected_frame)
            self.assertEqual(metadata["records"], r["records"])
            self.assertTrue(metadata["candidateOnly"])
            self.assertFalse(metadata["releaseEligible"])

            # The new outer bytes/CRC bind the mutant carrier; only the previous
            # exact logical-member SHA is stale. Both parsed XML tails are legal.
            altered, aq, ar, _ = self.fixture(Path(folder), large_tail=b"\t")
            self.assertEqual(aq["memberBytes"], q["memberBytes"])
            for key in ("archiveSha256", "memberCrc32", "memberSha256"):
                self.assertNotEqual(aq[key], q[key])
            ar["memberSha256"] = q["memberSha256"]
            aq.update(memberSha256=q["memberSha256"], rosterSha256=digest(canon(ar)))
            published = []
            observed_private = set()
            original_end = _CandidateOwnerFrame.end

            def end(receiver, tag):
                original_end(receiver, tag)
                if receiver.frame is not None and not observed_private:
                    # Proven existing frame construction is reached before the
                    # transport refuses; the test records only its digest.
                    observed_private.add(digest(receiver.frame))

            with patch.object(_CandidateOwnerFrame, "end", end):
                with self.assertRaisesRegex(ValueError, "Member byte pin mismatch"):
                    published.append(capture_pinned_owner_frame(
                        altered, **self.arguments(aq, ar), owner_ordinal=0, expected_frame_sha256=pin))
            self.assertEqual(observed_private, {pin})
            self.assertEqual(published, [])

    def test_escaped_attribute_budget_refused_before_full_frame_encoding(self):
        from tempfile import TemporaryDirectory
        from olrc_candidate_roster import capture_pinned_owner_frame
        with TemporaryDirectory() as folder:
            archive, q, r, pinned = self.fixture(Path(folder), oversized=True)
            with self.assertRaisesRegex(ValueError, "Detached frame exceeds byte bound"):
                capture_pinned_owner_frame(archive, **self.arguments(q, r), owner_ordinal=0,
                                           expected_frame_sha256=digest(pinned))
