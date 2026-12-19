"""Public synthetic only; exact fixture owner frames are not source authority."""
from unittest import TestCase
from current_owner_frame_fold import canon, digest, finalize_test_batch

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
