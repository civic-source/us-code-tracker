# Read-only source-to-data admission checker

The standalone checker validates the reviewed source-to-data statement for a proposed release without writing the data checkout, index, receipts, history, or search manifest. This slice does not wire it into promotion, rollback, the Astro reader, or Pages. No new release evidence is included.

A reviewed Tracker commit must contain two files under `data/source-admission/` for every candidate:

- `<release>.policy.json` (`usct.source-fidelity-policy/v2`): binds the independently obtained publisher title inventory, XML member and ownership-inventory hashes, owner counts, producer/verifier recipes, and canonical evidence digest.
- `<release>.evidence.json` (`usct.source-fidelity-admission/v2`): binds the exact candidate data commit and tree and an independently checked record of coverage for every title, with zero held owners.

`checkedSourceRelease(tracker, data, { commitSha, treeSha, tagName })` reads both files from the same committed Tracker tree and checks the candidate Git tree and exact title-tree set. It does not inspect every section or independently produce the evidence. A trusted reviewer must verify the underlying publisher-to-data evidence before committing pins; restating counts or policy is not evidence. This checker does not qualify final HTML, links, historical URLs, search, or Pages capacity.

There is no legacy working-checkout exception in this slice. Git status can report normalized content as clean, so any later unchanged-rebuild exception needs explicit raw reader-input attestation. The currently published edition and its existing build path are unaffected.
