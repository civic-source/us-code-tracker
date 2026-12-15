# Keep comparison products out of the Tracker reader artifact

Tracker serves the accepted current code. Compare owns the independent, qualified comparison catalog. A fetched release tag is not enough to publish a comparison from it, even if the current-law commit was separately verified.

Remove the production reader’s diff generation and its diff cache. Build and pre-upload verification both reject legacy `diffs` entries, client bundles, and statute page mounts in the final artifact, even when a stale cache put them there. Retain the older `#diff-viewer` fragment as a plain link to Compare’s catalog. Coverage is explicitly limited; the absence of a comparison is not a statement of unchanged law. Known source withdrawals remain distinct. Direct legacy JSON paths no longer have products in the reader package.

This slice leaves the existing historical reader routes, nearby authority inspector and source qualification rules intact. Their migration requires a separate exact-route and content check. The generation code remains usable by existing qualification tools. Test both a clean reader build and an artifact seeded with a later comparison; a clean build must have no legacy comparison assets or client diff mount, with current text and retained history still reachable.
