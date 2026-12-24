# Scoped source-to-page fidelity checks

`scripts/python/uslm_fidelity.py` independently parses pinned USLM XML and a rendered HTML page using Python's standard library. It does not call the production transformer or use its output as the source oracle. Acquisition provenance must independently establish the publisher and release; a matching digest proves byte identity.

```bash
python3 scripts/python/uslm_fidelity.py \
  --xml /path/to/pinned/usc18.xml \
  --expected-source-sha256 d7cee2875371e43ada68ec936bc43fe5e8be62b86fa8175cabd8c80c261232c2 \
  --html /path/to/built/statute/title-18/chapter-7/section-111/index.html \
  --section /us/usc/t18/s111
```

The digest above identifies the `usc18.xml` member of the official PL 119-142 Title 18 ZIP (`14d9cf0ecaeb557246546fb837d2fa2e0871ae0d73e27ab8ea954d0f1de57836`). Keep the retained archive, member digest, release identity and acquisition record with the check. Select the actual matching source for a different release.

The default page root is exactly one `#current-statute-body`. `--fragment` checks a standalone renderer fragment; it does not establish a completed site build. Run the default mode against final built HTML before accepting that publication, and re-fetch the same page and publication receipt for deployment verification.

The JSON result names the exact source and HTML hashes, section identity, normalization version, checked scope, word counts, unknown source nodes and first mismatches. Exit codes are:

- `0`: the declared text and placement scope passes.
- `1`: an observed mismatch or an unqualified structure rejects acceptance.
- `2`: missing or ambiguous inputs, digest mismatch, unsupported encoding, prohibited DTD/entities, malformed HTML/XML or resource limits prevent comparison.

Every nonzero exit blocks acceptance for the affected scope. Source input must be UTF-8, at most 128 MiB; HTML is capped at 16 MiB, 128 levels and 200,000 elements. DTD and entity declarations are rejected before XML parsing, including alternate-encoding attempts.

Normalization performs NFC and presentation whitespace collapsing only. It preserves case, punctuation, signs and negation. Operative text, source credits and editorial notes compare separately; notes cannot satisfy a missing operative clause. Numbered provisions and continuations must retain their source parent marker paths and exact multiplicity. Subsection headings must remain in that parent's own content. Unknown text-bearing nodes are counted with member-relative locators and reject acceptance. Tables and footnote structures explicitly remain unqualified by this initial checker, even if their plain text matches; they need additional structural witnesses.

This scope does not certify citation-target resolution, table spans, footnote target identity, applicability, legal conclusions, full-title coverage or source-offset mappings. Track those acceptance conditions separately. The corresponding producer and data revision must still pass the protected review, candidate-data, build, browser and publication receipt gates. A passing renderer fixture or an engineering consensus vote cannot replace those gates.

Regression commands:

```bash
python3 -m unittest discover -s scripts/python -p test_uslm_fidelity.py
pnpm --filter @civic-source/web exec vitest run src/__tests__/operative-continuations.test.ts
```

The browser-independent renderer regressions invoke the real CLI on pinned official sections 19, 111 and 1001. They also invoke it on ten corrupted page variants. Separate synthetic controls cover repeated text, provenance, semantic lanes, source encodings, parser limits and unqualified structures. Synthetic controls are test data and are never published as statutory sources.

## Private neutral USLM observations

These opt-in Python APIs are evidence inputs, not reader or release gates. No
default importer, renderer, search, or publishing path calls them.

- `scripts/python/title_root_observation.py::observe_title_root` observes direct
  title-root heading and Notes structure for a pinned regular title member. The
  caller independently pins the publisher edition, title identity, archive and
  selected member. The held archive reader checks outer custody and the
  member's width, CRC, SHA-256 and EOF. `native-observed` means neutral source
  structure; `native-shape-held` may retain bounded private evidence after
  authenticated EOF. Scope, custody and XML refusals return no private evidence.
- `scripts/python/current_owner_notes_observation.py::observe_owner_notes`
  checks a separately pinned, structurally validated owner frame and exact
  external scope. The producer must authenticate the member and physical owner
  coordinates separately: the consumer **does not recompute physical
  ordinals**. `present-observed` preserves neutral direct Notes events, including
  ordered text, inert locator attributes and tails; it does not validate typed
  Notes grammar. `absent-observed` is limited to the complete checked owner
  frame. Unsupported shape, nonoperative status and unknown status stay held.
  Missing publisher status is reported as undeclared; explicit `active` is
  unknown in this profile, not silently treated as undeclared. A court-rule
  frame requires its own already-reviewed appendix owner selection.
- `scripts/python/regular_native_notes_observation.py::observe_regular_native_notes`
  is an opt-in producer for up to eight selected regular native owners in one
  archive-member traversal. It requires the independently pinned complete
  regular native roster and an independent frame digest and exact physical
  ordinals for every selected owner. Scope includes regular title-direct,
  chapter-direct and chapter/subchapter-direct sections with undeclared
  publisher status. It does not qualify heterogeneous or appendix layouts.
  The custom streaming observer does not issue a native census receipt; it
  returns neutral Notes only after the actual member reaches authenticated EOF
  and the independently pinned roster and selected frames match.
- `scripts/python/title_metadata_structure.py::diagnose_retained_title_metadata`
  provides a separate, bounded structure-only diagnostic for a retained regular
  title. It reports metadata element and attribute **names** and shape counts,
  not attribute values, document text or statute content. Unknown names are
  opaque domain-separated fingerprints; they are correlation tokens, not
  anonymization. Keep the entire diagnostic private. Known literal comparison
  booleans are restricted to unique, attrless, bounded plain fields. No
  diagnostic qualifies the title structure or publication. The direct native
  `property` metadata leaf with only its schema-defined unqualified `role`
  is inert; neither the attribute value nor leaf text is evidence of an owner
  role, status, or other authority. Other identity-bearing shapes remain held.

The shared UTF-8 feeder reads up to 32 KiB per chunk and rejects unsupported
XML declarations. Title-root limits are 16 MiB per member, 48 KiB of private
evidence, 1.5 million parser events, 64 levels, 512 captured or omitted nodes,
and 1,024 direct slots. Owner Notes limits are a 64 KiB frame, 8 KiB external
scope and 32 KiB private Notes payload. Keep private literal evidence separate
from diagnostic summaries. A passing observation does not establish a typed
role, legal status, source-to-page fidelity or publication permission. A
caller that already holds the member can instead opt into
`title_root_observation.py::observe_retained_title_root`. It runs the same
observation on a held regular-file descriptor with stable named identity and
checks the exact width, SHA-256 and CRC at EOF. Its
`retained-member-bytes-verified` custody result does not authenticate publisher
origin or substitute for an archive receipt; the caller must independently
establish the retained artifact's origin and custody. No archive identity or
publication authority is inferred.

For a retained member and separately verified provenance, a local private
command accepts the exact canonical manifest and its SHA-256:

```bash
python3 scripts/python/observe_title_root.py \
  /absolute/input-manifest.json EXPECTED_MANIFEST_SHA256 \
  /absolute/retained-member.xml /absolute/private-dir/root-observation.json
```

The manifest schema is `usct.private-retained-title-root-input/v1` with
`member`, `memberBytes`, `memberSha256`, `memberCrc32` (eight lowercase
hex digits), `edition`, `publicationName`, `titleNumber`, `titleId`, and
`titleIdentifier`. Use canonical compact sorted-key UTF-8 JSON without a
trailing newline. The absolute output directory must be owned by the caller,
mode 0700, without an existing output file, on a filesystem supporting the
held anonymous-file installation used by the CLI. The stdout summary
contains a finite phase, private evidence size/digest (if any), and complete
metadata match booleans when available. Structural metadata holds are
distinguished from comparison mismatches; both deny private evidence. Exit 0
means the scoped neutral root observation passed, not that native Notes or a
public reader are qualified. Nonzero exits remain held even when a bounded
private shape record was written.

Source-free regressions (both Python modes are run by the Vitest controls):

```bash
for mode in -B -BO; do
  python3 "$mode" -m unittest discover -s scripts/python -p test_title_root_observation.py
  python3 "$mode" -m unittest discover -s scripts/python -p test_current_owner_notes_observation.py
  python3 "$mode" -m unittest discover -s scripts/python -p test_regular_native_notes_observation.py
done
pnpm exec vitest run scripts/__tests__/source-audit-python.test.ts \
  scripts/__tests__/current-owner-notes-observation.test.ts \
  scripts/__tests__/regular-native-notes-observation.test.ts
```


### Opt-in structural Notes AST

`scripts/python/neutral_notes_ast_oracle.py::issue_retained_neutral_notes_ast_plan`
adds a separate, bounded source-structure evidence profile for selected direct
chapter sections. It requires independently pinned complete roster, exact
selection, owner-frame scope and publisher ownership inventory; the independent
retained reader checks width, CRC, SHA-256 and EOF. The oracle emits the canonical
AST model size and digest, not Notes prose. A separate candidate implementation
must match the independent model; a matching digest is not legal-role or
publication authority.

The versioned AST preserves native note identity, exact topic and style as inert
metadata, explicit source role, heading content, ordered paragraphs, literal text,
date attributes, inert source locator attributes, and structural whitespace.
Topics are not inferred from their words or treated as an exhaustive vocabulary.
Locator values are not resolved or converted into links. Unknown nodes,
attributes or unsupported structures remain held; the profile does not flatten
or silently drop them. Existing single-paragraph and other Notes model wires
are unchanged. The opt-in AST has no default importer, public route, search or publishing
caller. It does not establish operative text, source Credit, source role or a
public reader. A separate private ContentNodes adapter described below accepts
only an externally matched AST; it does not change those boundaries.

The source-free regression suite uses invented Notes with independent literal
expected AST bytes, including multi-paragraph shape, unknown topic and opaque
locator preservation, same-visible metadata mutations, exact roster/scope
bindings and authenticated EOF. Normal and optimized Python verification run via
`scripts/__tests__/source-audit-python.test.ts`.

### Private matched AST to physical Notes DOM

`packages/transformer/src/private-neutral-notes-content.ts` accepts the
canonical AST only with independently issued model size, SHA-256, and exact
member/edition/owner/frame/scope/slot binding. It maps the structural heading
and ordered paragraphs to a fixed set of ContentNodes tags. Native note IDs
are inert data attributes for attachment checks; topics, styles and roles do
not generate labels or CSS classes. Ref attributes become escaped inert
`data-source-locator` values, never links, resolvers or anchors. Date display
and ISO values are both retained. No default renderer or publication caller
uses this adapter.

`scripts/python/neutral_notes_dom_witness.py` independently maps the exact
externally pinned AST to a closed private parsed HTML tree. It verifies all
selected Notes headings, ordering, native note identities, paragraph
boundaries, literal text and date/ref attributes. The witness requires a
single noindex/nofollow document without navigation or active content.
Its receipt establishes only private Notes DOM equality, not operative text,
Credit, full-body or route/search/release qualification.

The normal test suite executes an invented one-route static Astro fixture
using the existing ContentNodes component and bounded static-fixture host.
The independent Python literal fixture has two identical displayed headings
in distinct ordered groups, with distinct note IDs and payloads; the positive
preserves both. Same-visible date or locator changes, removal of a duplicate
heading's group, paragraph merging and an active link all reject. Python
normal and optimized unit controls also check swapped groups, wrong
attachment, exact external model pins and escaping. This exercises code
under the normal frozen-lock verification pipeline; it is not publisher
source or deployment evidence.

```bash
pnpm exec vitest run scripts/__tests__/private-neutral-notes-dom.test.ts
```

## Build troubleshooting

On GitHub Actions, the normal site build emits best-effort
`workspace_available_bytes` from POSIX `df -Pk .` at existing stage boundaries.
This is workspace free space, not whole-runner RAM, peak storage, or the
publication artifact-size gate. It does not change the build or its exit status.
The source-free control is `sh apps/web/scripts/test-build-site-disk.sh`.

## Retained-edition reader and export

The PL 119-142 historical reader for 18 U.S.C. § 1001 links its source evidence as JSON. Its collection count covers three independently checked provisions among 1,399 in that edition of Title 18. The selected checks cover text, list placement and note lanes. Tables and footnotes remain outside that qualification. The acquisition timestamp belongs to the pinned OLRC archive. Later source availability requires a separate observation.

Build with the clean accepted content-data submodule. Serve the resulting `apps/web/dist` under `/us-code-tracker/` on loopback. With Chromium and Python Playwright installed, run the browser check against that server:

```sh
python scripts/browser/historical-source-health.py --base http://127.0.0.1:4327/us-code-tracker/ --executable /usr/bin/chromium
```

The browser check exercises the immutable collection route and its export at mobile and desktop sizes. These local checks establish what the built files contain. A deployed reader needs its own verification.

## Candidate acquisition and publisher applicability

The opt-in exact current-only index analyzer checks the publisher's current
Downloads page and its reciprocal prior-release index. A publisher-current-only
observation means the current edition is not advertised in that prior index;
it does not assert that an undiscovered historical endpoint cannot exist.
The applicability report must bind the same raw current-listing capture already
approved for the current-listing method, the independent current/prior citations,
and the exact required member roster. Prior-listing remains held in the original
report. Only the separate applicable-roster field can reconcile the two applicable
methods, and its denominator still requires complete qualified acquisition and
owner census. No default reducer or release gate is changed by this report.

Verified acquisition reuse requires exact retained source, custody, terminal,
exit, capture and member EOF evidence. Documentary lost lineage is a distinct
planning state, never a fabricated old receipt. The recovery proposal's stable
key is based on executable identities, not review or registry changes; an
unproven prior method remains held. The compatibility scanner only reads
independently reviewed replacement records under the existing registry lock.
It does not issue claims, start actors, authorize retries or grant release
qualification. Ordinary registry callers continue to refuse unfamiliar records.

### Resumable candidate qualification

Retain a single immutable source generation and the exact per-member evidence
from each bounded attempt. A stage receipt index records canonical edition,
archive, member, executable recipe, input pins, observed state and the exact
named receipt byte counts and digests; retain raw receipt bytes separately.
On restart, validate the index and all retained bytes against the independently expected scope before reuse.
An index is not a success receipt: held and unknown states stay held, and
acquisition reuse must pass the existing independent acquisition verifier.
Other stages must invoke their own maintained verifier.

The opt-in replacement worker is separate from default acquisition. Its
invented fixture and explicitly approved restored-member profile share the
same executable and verification path. Exact source custody, independently
reviewed intent, durable registry reservation, observed process exits and
owned teardown are required for any actual candidate evidence. A failed or
ambiguous attempt must not be silently retried or represented as verified.
Retain the raw receipts before disposing of transient staging files.

The alternate census comparator counts only supported, precisely bound grouped
nonoperative entries as single physical publisher occurrences; it preserves
their native order and status, and refuses unsupported or ambiguous shapes.
A separately verified renumbered-status association must remain bound to
the exact ordered census and source. Neither evidence path confers source-role,
route, search or release authority. All default release gates remain unchanged.
