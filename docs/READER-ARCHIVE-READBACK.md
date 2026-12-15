# Current-law reader archive readback

Run this check on the final, uncompressed GitHub Pages TAR, not on an earlier Astro build, a file count, or a compressed transfer size:

```sh
python3 scripts/verify-reader-archive.py artifact.tar expected-coverage.json \
  --expected-coverage-sha256 "$REVIEWED_COVERAGE_SHA256"
```

The expectation is a `usct.reader-archive-coverage/v1` manifest selected by the trusted release policy. It names the release, exact admitted data commit, exact receipt byte digest, and every current-law route. Each row names the route, per-record edition and status, and a SHA-256 of the independently expected reader text. The producer must derive the owner/route and reviewed text from pinned publisher evidence, not from the package being verified. The check reads the route and receipt bytes from a single archive and compares each section's canonical URL, accepted release, rendered statute identity, main heading and normalized text inside the visible current-law reader. An owner cannot be inside inactive markup or occur more than once. Its output names the exact archive SHA-256, uncompressed size and checked route count. It rejects missing, unexpected or duplicate pages, file/directory path conflicts, and archives above the 1,000,000,000-byte project budget.

For the text witness, concatenate HTML character data in statutory reading order, separate block boundaries with a space, collapse Unicode whitespace, and omit only the validated repeat-reference glyphs (not the numeric source note marker, note text, or source callout). Preserve punctuation, labels and word order. Text equality alone cannot prove nesting, visual appearance, links or native Pagefind result correctness. The accepted archive must still pass separate structural/footnote/search/historical-route evidence; the artifact uploaded by CI must be the same hashed TAR. This change adds no production workflow wiring or full-release expectation.

The local 50-page Astro exercise used a preview-derived **synthetic** 14-route witness to test the packaging/readback path, not to admit PL 119-154. Independent XML-based footnote checks on seven sampled routes are separate from that exercise.
