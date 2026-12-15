# Source-to-data admission for a new publication

The normal promotion CLI checks independently reviewed, complete source-to-data evidence before changing the data checkout, Git index, publication receipt, publication history, or search manifest. The exact already-published PL 119-142 commit and tree are grandfathered for unchanged rebuilds only; this does not qualify that older corpus or authorize moving another data commit.

For a new release, a reviewed Tracker commit must contain two small files under `data/source-admission/`:

- `<release>.policy.json`, schema `usct.source-fidelity-policy/v2`. It pins the complete independently obtained publisher title inventory, each title's member and ownership-inventory SHA-256 and owner count, the producer/verifier recipe digests, and the SHA-256 of the accepted source-to-data statement.
- `<release>.evidence.json`, schema `usct.source-fidelity-admission/v2`. The canonical statement reports the actual data commit and tree, every expected title, exact owner coverage, and no held owners after independent checking. Retain the per-title evidence separately for review. A subset, otherwise valid-looking output with held owners, or moved tree does not pass.

The gate reads both files from the same original committed Tracker tree, not from worktree-only files, data artifacts, or command-line overrides. The committed statute title-tree set must match the complete reviewed title set. Trust comes from independently checking the pinned publisher against the generated records and reviewing the Tracker pin; do not create an attestation by restating policy or counting files.

This step admits **source-to-data** coverage only. It does not qualify final rendered HTML, source hyperlinks, history aliases, search, or hosting capacity. Those checks still must run against the exact assembled Pages package before a release is published. No evidence for a new production release is supplied by this change.

## Rebuild and rollback

The legacy rebuild exception requires the committed active receipt, committed content-data gitlink, and staged gitlink to agree on the exact legacy release. Its working receipt must match the committed receipt and the actual, clean reader data checkout must be at the accepted commit. A qualifying rebuild is a no-op in the promotion CLI; it does not repair or reissue metadata.

Rollback uses the active receipt and history from the same Tracker commit. Commit accepted release state before attempting rollback; do not override the canonical paths or edit generated receipts as a workaround. The working copies must agree with the committed files, both predecessor fields must match a unique history entry, and its gitlink must equal its accepted data SHA. A refusal leaves the receipt, index and search manifest unchanged. Rollback requires a clean reader data checkout at the current edition and the predecessor commit already available locally; it does not fetch or force checkout. It does not write a predecessor receipt when checkout or staging fails. A successful rollback still needs the normal final artifact checks before deployment.
