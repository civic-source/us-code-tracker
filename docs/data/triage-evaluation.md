# Review-only quality triage evaluation

This retrospective evaluation asks two questions. Can the frozen rules flag a known discrepancy in a retained record? Can a reviewer trace and reject an advisory diagnosis without changing that finding?

The [pre-scoring receipt](https://github.com/civic-source/us-code-tracker/issues/412#issuecomment-7560887117) records the corpus, split and rubric hashes. The [corpus](../../scripts/python/triage_quality_fixtures/corpus.json) identifies each local input by SHA-256. The [split](../../scripts/python/triage_quality_fixtures/split.json) keeps variants of a source family together. The [rubric](../../scripts/python/triage_quality_fixtures/rubric.json) defines which symptoms qualify and how to count a miss, a false positive and a claim without support.

Two synthetic ordering examples are reserved for calibration. The eight held-out comparisons include two retained Title 18 renderer defects, a deliberately detached continuation, a withheld local Maryland capture, and four scoped clean controls. A missing local capture says nothing about the existence of the publisher's law. The grouped repeal is one record.

The unit of detection is one comparison. In the two historical cases the frozen criterion is a text mismatch. Counting that criterion does not measure whether the rule located every affected lane. The fixture provenance distinguishes the stored renderer fragments from the synthetic clean controls. These results describe the selected artifacts at their pinned versions.

Synthetic draft receipts exercise evidence membership, the prompt and the review decision. A citation can point to the right record while its diagnosis is unsupported. Measuring assisted precision, recall or reviewer effort requires genuine paired draft and review observations. No model ranking or time saving can be calculated from this cohort alone.

## Run from the Tracker root

The deterministic arm uses the Python standard library and the checked-in inputs:

```sh
python3 -B scripts/python/triage_quality.py --deterministic-only > /tmp/triage-baseline.json
```

Read `metrics.holdout` for the evaluation and `metrics.calibration` for the two calibration controls. Each entry in `cases` retains its witness. The original full OLRC member independently reproduced the editorial mismatch for § 1002 and both the operative and editorial mismatches for § 1004. Tables and footnotes remain outside the qualified structure rule. Both § 1002's synthetic clean rendering and the joint repeal control passed the same full-member check.

| Held-out result | Count |
| --- | ---: |
| Labeled defects with a matching record-level finding | 4 of 4 |
| Historical defects with a matching finding | 2 of 2 |
| Seeded defects missed | 0 of 2 |
| Clean controls flagged | 0 of 4 |

With no arguments the same CLI also reports the availability of the draft arm. Synthetic replay requires the project's locked Node dependencies and built workspace packages. Its output includes the prompt version, evidence references and disposition separately from the deterministic object.

```sh
python3 -B scripts/python/triage_quality.py \
  --draft-receipt scripts/python/triage_quality_fixtures/synthetic-draft.json \
  > /tmp/triage-draft-replay.json
```

The scripted responses and their fixture adjudications are outside the frozen truth set. One suggests a regression test for § 1004. The other cites the Maryland capture evidence but incorrectly claims repeal. Its rejection demonstrates that a valid evidence ID alone cannot establish a diagnosis. Both responses are synthetic. The assisted efficacy and reviewer-time fields remain null.
