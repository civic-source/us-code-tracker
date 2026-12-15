# Keep comparison products out of the Tracker reader artifact

Tracker serves the accepted current code. Compare owns the independent, qualified comparison catalog. A fetched release tag is not enough to publish a comparison from it, even if the current-law commit was separately verified.

Remove the production reader’s diff generation and its diff cache. Turbo still includes the ignored legacy directory in the reader cache key: a stray payload must not allow a clean cache entry to skip the Astro check. Build and pre-upload verification both reject legacy `diffs` entries, client bundles, and statute page mounts in the final artifact, even when a stale cache put them there. Retain the older `#diff-viewer` fragment as a plain link to Compare’s catalog. Coverage is explicitly limited; the absence of a comparison is not a statement of unchanged law. Known source withdrawals remain distinct. Direct legacy JSON paths no longer have products in the reader package.

This slice leaves the existing historical reader routes, nearby authority inspector and source qualification rules intact. Their migration requires a separate exact-route and content check. The generation code remains usable by existing qualification tools. Test both a clean reader build and an artifact seeded with a later comparison; a clean build must have no legacy comparison assets or client diff mount, with current text and retained history still reachable.

## Compact statute layout and package budget

Keep legal text, source notices, stable anchors, previous and next links, chapter browse links and retained editions in semantic static HTML. Link the full browse and search entry points rather than repeating the title catalog and chapter menus on every statute page. Historical selection and the Inspector load shared code only when requested; an unhandled historical request must not label current text as historical. The Inspector keeps a no-script official-source link. Compare remains a separate service; this change does not migrate retained historical pages or grant broader data coverage.

Before the Pages upload, reject symbolic or hard links and enforce a conservative 1,000,000,000-byte ceiling on the exact uncompressed Linux tar selection used by the pinned upload action. Record this separately from the transported Actions artifact size. Check the byte limit on the full pinned corpus with Pagefind, not on a sample. Passing this gate is a capacity requirement, not proof of statute fidelity, completeness, or permission to release.
