"""Public synthetic only; exact fixture owner frames are not source authority."""
import io
import json
from pathlib import Path
from unittest import TestCase
import zlib
from current_owner_frame_fold import canon, digest, finalize_test_batch
from olrc_archive_member import _consume_member_stream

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
