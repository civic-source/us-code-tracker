# Validate candidate annotations before promotion

## Decision

Run the annotation collection preflight on every promotion CLI invocation, before updating the data pin, receipt, history, or search manifest. Keep verify and rollback independent of this preflight. Both the sync and Pages workflows already install dependencies with the frozen lockfile before invoking the CLI.

The check reads the candidate's immutable Git tree, accepts only ordinary YAML blobs at canonical annotation paths, and stages them in temporary storage with the checked-in Tracker content schema. It uses the actual Astro loader and requires the complete set of loaded paths to match that tree. Bound the Git reads, artifact size, and Astro run; do not fall back to a permissive YAML reader when the check fails. Use a trusted checkout, executable path, and frozen dependency install. The scratch app and restricted child environment are not a filesystem or network sandbox.

## Scope

Passing proves that Astro consumed all annotation paths present in the candidate tree. It does not prove that every expected sidecar exists, that a case belongs to its named statute, that operative statute text matches the publisher, or that the full Pages artifact can deploy. An empty inventory is held until the project defines an explicit coverage policy. On failure, regenerate the candidate from the normal writer and recheck it; do not edit the release receipt or weaken the schema.
