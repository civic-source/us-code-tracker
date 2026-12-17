# Pinned historical Title 18 source pilot

The source input contract retains the original OLRC ZIPs for `Online@119-73` and `Online@119-142`. `source-pins.json` records the actual bounded acquisitions and exact archive/member identities. `materializations.json`, `qualification.json` and the six independent witnesses retain the original reviewed compiler generation for **sections 1001, 111, 1114 only in each edition**. `generations.json` binds the original files and appended reviewed products under `generations/{recipeSha256}/`, and explicitly selects the active generation for each publisher edition. All eighteen source-qualified records cover the same three unique provisions per edition; additional compiler generations do not expand source coverage. The lookup-only generation retains identical checked articles and source witnesses. Each original member has 1,399 canonical provisions; 3 per edition are independently checked. The six unrelated Git-derived provisions in each retained legacy collection remain explicitly legacy-derived and partial. The search index exposes eight distinct collection selectors: two legacy 6-row collections and six genuine 3-row compiler-generation collections. A fresh `olrc-pilot-<digest>` collection identity binds the qualified cohort; `publisherReleaseId` separately identifies its OLRC edition. Old queries/tags are not silently rebased. Raw section-node counts are a different denominator.

The qualification covers the independent oracle's text lanes and list placement, including source credits and editorial notes. Tables, footnotes and unknown structures fail closed. It does not establish full-title fidelity, legal amendments, applicability, enactment or effective dates. Source acquisition/processing times are observation times. Identical selected text across snapshots does not prove that no law changed between them.

The small XML fragments in `scripts/__tests__/fixtures/genuine-olrc/` are **derived test envelopes**, with separate fragment hashes and provenance back to the original member. They are never accepted as the original publisher member. Production replay always opens the original retained ZIP, verifies its original member, compiles the selected sections, and runs the independent oracle against the full member. All retained materializations and renderer hashes must match exact reviewed pins. The active generation must additionally match the current compiler/oracle recipe; drift refuses production and publication until new full-member requalification and independent real-diff review. Existing products and collection IDs remain unchanged.

## Lookup-only generation review

[Tracker #495](https://github.com/civic-source/us-code-tracker/pull/495) proposes the append-only generation described in [ADR 0008](../../docs/decisions/0008-retained-historical-generations.md). The December 17, 2026 replay used the two original OLRC ZIP pins in [source-pins.json](source-pins.json). A separate source and artifact review recomputed both archive and complete `usc18.xml` member hashes, checked the six original source owners, and compared the resulting records with the previously reviewed generation. The source credits, notes, Markdown, article HTML and six independent witnesses are byte-identical. Only the recipe and its derived version and record identities change. This evidence is limited to the six retained Title 18 records; it neither approves a current-law release nor expands the historical scope.

| Publisher edition | Provision | New version identity | Reviewed record SHA-256 |
| --- | --- | --- | --- |
| PL 119-73 | §1001 | `pv-olrc-pilot-6211d45df647ffabf5b4b0f9c8118c1adccc0515abc3599b5cd0d454b6626128` | `41b1300d71c9b7c09f78fe6a801956d3ae8aae2416188dbe61cf3fb373bb8a1a` |
| PL 119-73 | §111 | `pv-olrc-pilot-8321153936565eace0d2b260366336ecea22933d7005fed8c1a83b425822b2f6` | `839aef376c480285f4ea68e6dbe94f54148fed1107b8aa4ffc08e93e263c4612` |
| PL 119-73 | §1114 | `pv-olrc-pilot-abb87d9b8a64e320f690197ec2ef7c3907f7df1cefc6be7ce90bf48de96c5fbe` | `3a8ed9338752805023d8f5adb687808354ea3e93a145e410f1b07f0d0bc045b7` |
| PL 119-142 | §1001 | `pv-olrc-pilot-ed8fc2994026143b2768dc71a848c2a792e3d2c90f1f5167162a5f531f351e41` | `470274d2608b0ba1997907ca710030ef2dc0ac7beca6f7d852e309806769d7d8` |
| PL 119-142 | §111 | `pv-olrc-pilot-5896e69483c4770fde385e4a05e3fbccc6f6e6177eb48b9832a94e7a3a065685` | `aa770a9a3306c80fb24cdff56d2ce48bf44b8d13b41794f2380f43152e5c2682` |
| PL 119-142 | §1114 | `pv-olrc-pilot-93372a0976be20dd5d5e88b12bddf7b0c85d2950bea9a3438d73af12a9573a5a` | `0f09a77d002255f83eb33f4c12cbb09c92a89f2c0280e03e91ce5e7469c7a26c` |

The proposed generation manifest and six witness files are bound by `generations.json`. The materialization SHA-256 is `8beae280b344b2ec14a8356e56ce56b7946e12f0deb5e9ed8043a5d2bae11b61`; the reviewed record and witness binding SHA-256 is `de0e9ce050946aa83035300c7f9305322aadfbb4c18ab05ec468114c29dce4e9`. The registry selects only the two new exact collection IDs for publisher aliases; the twelve previous immutable routes are retained. A bounded before/after Astro test confirmed byte parity for those twelve pages and the current control, then checked six new immutable pages and all six publisher aliases against the source receipts and actual peer links. It also confirmed that native Pagefind indexed the current control alone. This is a fixture test, not a deployed-site check.

The real canonical workbench reproduced the prior tracked historical outputs before adding two search shards and six relationship neighborhoods and updating their respective manifests. Prior historical and legacy payloads, the curated topic and the current publication receipt are unchanged. Human or ordinary protected merge decisions are separate from these source and rendering checks.

## Restore and replay

Run from the tracker root with the pinned Node/pnpm environment and Python 3.12 (the witness records the Unicode normalization version). Install the existing lockfile and build the workspace packages first. No weights, corpus overwrite, model claims, or bulk backfill is part of these commands.

Restore the exact source closure from its content-addressed GitHub release (the tag is derived from the known two archive pins; no latest-release lookup or repinning):

```sh
pnpm exec tsx scripts/historical-source-cache.ts --action github-restore \
  --repository civic-source/us-code-tracker --cache .workbench/olrc-cache \
  --directory .workbench/NEW-source-readback
pnpm exec tsx scripts/rebuild-historical-pilot.ts --cache .workbench/olrc-cache \
  --output .workbench/NEW-history-replay
```

`--directory` and `--output` must be new. The archive manifest and complete asset closure are checked, downloads are bounded before disk writes, and every original ZIP digest is verified before cache admission. Unknown, missing, oversized, same-size corrupt, symlinked or extra transport entries refuse. Immutable objects are never overwritten. A failed import can retain verified immutable blobs, but it never selects a catalog or accepts an edition. Keep the release receipt alongside the build/publication receipt; GitHub server immutability is reported independently from application-level no-overwrite and digest checks.

Directory export/import uses original bytes without recompression or time-dependent archive metadata:

```sh
pnpm exec tsx scripts/historical-source-cache.ts --action export --cache .workbench/olrc-cache --directory .workbench/NEW-source-export
pnpm exec tsx scripts/historical-source-cache.ts --action import --cache .workbench/NEW-restored-cache --directory .workbench/NEW-source-export
```

The cache checks available storage using the existing minimum-free/quota contract. Default reserve is 2 GiB; the two original archives total 3,940,851 bytes. Export/readback/isolated restore each need another original-byte copy. They are stored in local cache and GitHub release assets, outside Pages.

After the reviewed producer commit is merged, archive its original source inputs with an exact producer revision. Publication first creates a new draft release and content-addressed tag, then verifies download and import, publishes, and repeats readback/import. Existing releases/assets/tags are never clobbered; interrupted publication requires explicit reconciliation.

```sh
pnpm exec tsx scripts/historical-source-cache.ts --action github-publish \
  --repository civic-source/us-code-tracker --producer-revision EXACT_REVIEWED_COMMIT \
  --cache .workbench/olrc-cache --directory .workbench/NEW-source-publication \
  --receipt .workbench/NEW-source-archive-receipt.json
```

## Publication boundary

`build-canonical-slice` rebuilds the canonical catalog, search shards, relationship neighborhoods and neutral topic navigation from reviewed materializations plus separately labelled legacy Git members. Source-qualified records use fresh IDs bound to source/member/section/compiler/rendering identities. The withdrawn constructed records, raw Git objects, old tags and source-correction event remain addressable as history; none is relabelled as an original OLRC snapshot.

The immutable cold `/history/collection/{collectionId}/18/{section}/` pages contain that exact reviewed generation without JavaScript or an API. Their same-edition navigation, search exports and citation links remain inside the selected collection. `/history/{publisherReleaseId}/18/{section}/` is an explicitly disclosed alias to the reviewed active generation, with its collection and recipe visible. Their statutory article retains the independent oracle's body selector; visible edition/provenance labels identify the historical snapshot. Query-selected legacy views disclose their JavaScript requirement and link to the complete source-checked static reader when one is available. Missing editions and unsupported pinpoints refuse; current text is never silently substituted.

Code-tested, source-qualified historical pilot, current-corpus data acceptance, completed static build and verified live deployment are separate receipts. This historical source pilot does not mutate or promote the current `us-code` corpus.
