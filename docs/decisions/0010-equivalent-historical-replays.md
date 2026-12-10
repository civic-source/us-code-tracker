# Reuse reviewed historical products after equivalent replay

Status: proposed for the bounded Title 18 pilot. This amends ADR 0008 for equivalent output.

Retain previously issued provision, collection and publisher-alias identities. An equivalent compiler recipe may serve the existing approved products after independent review of one tracked replay receipt. Changed products continue through ADR 0008. The receipt identifies a replay; it confers no new publisher edition or legal interpretation.

The producer must open both pinned OLRC ZIPs, verify archive and member bytes, and run the independent full-member oracle for each of the three sections in each edition. Pair rows by publisher and full source section identifier. Compare every decoded record field except the recipe digest and its derived provision version ID. Verify the candidate ID and record digest independently, and require the exact prior witness bytes by SHA-256. This includes section/chapter coordinates, raw Markdown, HTML, anchors, notes, credits, tables, source scope and original archive/member identity. Matching labels or IDs cannot establish equivalence.

The v1 receipt binds all six approved records and their witnesses, the full lockfile, compiler recipe, source pins, generation registry, historical reader inputs, and the path-and-byte inventory of tracked search and neighborhood products. The bounded reader fixture freezes all 19 historical paths and exact bytes under the project base: 12 immutable HTML pages, six aliases and one JSON download. Its test layout isolates the historical reader from the unrelated site shell. Check candidate output against an independently built approved fixture. A changed fixture, export, proof or recipe requires fresh investigation. Changes outside this checked scope require their own verification.

From the repository root use the locked environment and the verified original archive cache. To propose a receipt run:

```sh
pnpm exec tsx scripts/rebuild-historical-pilot.ts --cache CACHE --equivalence --reader-directory APPROVED_FIXTURE_DIST --output NEW_DIR
```

Review the resulting receipt, reproduce it twice, run the actual historical-reader test against the candidate, and compare its static output and regenerated catalog products to the approved reference. Version-control review is the trust boundary for admission. Keep the approved receipt in `data/olrc-history-pilot/replays/{candidateRecipeSha256}.json`. A missing, stale or altered receipt refuses active reader selection. When the recipe matches the active generation directly, existing generation admission still applies.

The normal rebuild command replays the current compiler and verifies the reviewed receipt before emitting the original reviewed records, qualifications and witnesses. Explicit `--candidate` continues to emit unaccepted recipe-derived records for inspection. An equivalence proposal emits only a receipt and reports `accepted: false`.
