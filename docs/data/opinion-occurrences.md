# Replay the Mingo Flores citation occurrences

From the Tracker root, run the following command with Python 3.12. The input directory contains the retained span witnesses and U.S. Code excerpts.

```sh
python3 scripts/python/opinion_quality.py scripts/python/opinion_quality_fixtures > /tmp/opinion-quality.json
```

The report counts two selected literal occurrences in lead opinion 9496239. In the checked-in cohort, **2/2** spans match the pinned witnesses, **1/2** exact targets resolve in the expanded PL 119-142 inventory, and **0/2** have a separate editorial review decision. The combined representation also prints the first literal. Its corroborating witness is outside the lead-opinion denominator. Source, case, cluster, court, representation, occurrence and resolved target identities are inspectable under `nodes` and `edges`.

Each lookup records the searched identifier, target inventory digest, edition and result. Run with `--target-inventory baseline` to use the reviewed slice containing only § 841. The default expanded replay preserves both baseline attempts and links each recheck to its earlier attempt. In the second slice, § 3553(c)(2) resolves through its actual subsection and paragraph identifiers. The literal § 841(b)(1)(A) remains unresolved in both. The 2003 filing date and the PL 119-142 lookup are independently dated. Identifying a later-edition target supplies no finding about historical applicability, interpretation, holding or precedential treatment.

Exit 0 means the selected **literal span** checks completed. A missing primary witness yields exit 2 and 0/2 span coverage. A missing target inventory keeps its lookup unresolved with an explicit reason and leaves the observation counts intact. Changed bytes and invalid local transports yield exit 3 and null coverage. The CLI emits JSON to stdout and accepts only the two reviewed inventory selections. Offline replay checks the retained span extracts. The full-source verification procedure and reuse terms are in the [fixture README](../../scripts/python/opinion_quality_fixtures/README.md).

To validate the resulting rows and rollups separately in the pinned GX pilot environment, run:

```sh
uv sync --locked --project scripts/python/quality_gx
PYTHONPATH=scripts/python scripts/python/quality_gx/.venv/bin/python -m quality_gx /tmp/opinion-quality.json
```
