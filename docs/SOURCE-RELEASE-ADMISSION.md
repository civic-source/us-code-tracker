# Source-to-data admission for a new publication

The normal promotion CLI checks independently reviewed, complete source-to-data evidence before changing the data checkout, Git index, publication receipt, publication history, or search manifest. The exact already-published PL 119-142 commit and tree are grandfathered for unchanged rebuilds only; this does not qualify that older corpus or authorize moving another data commit.

For a new release, a reviewed Tracker commit must contain two small files under `data/source-admission/`:

- `<release>.policy.json`, schema `usct.source-fidelity-policy/v2`. It pins the complete independently obtained publisher title inventory, each title's member and ownership-inventory SHA-256 and owner count, the producer/verifier recipe digests, and the SHA-256 of the accepted source-to-data statement.
- `<release>.evidence.json`, schema `usct.source-fidelity-admission/v2`. The canonical statement reports the actual data commit and tree, every expected title, exact owner coverage, and no held owners after independent checking. Retain the per-title evidence separately for review. A subset, otherwise valid-looking output with held owners, or moved tree does not pass.

The gate reads both files from the same original committed Tracker tree, not from worktree-only files, data artifacts, or command-line overrides. The committed statute title-tree set must match the complete reviewed title set. Trust comes from independently checking the pinned publisher against the generated records and reviewing the Tracker pin; do not create an attestation by restating policy or counting files.

This step admits **source-to-data** coverage only. It does not qualify final rendered HTML, source hyperlinks, history aliases, search, or hosting capacity. Those checks still must run against the exact assembled Pages package before a release is published. No evidence for a new production release is supplied by this change.
