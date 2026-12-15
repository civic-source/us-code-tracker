# Source-owned footnotes at publication build time

The standalone statute route does not accept footnote proof from authored Markdown, generated page data, a network response, or an uncommitted file. A reviewed Tracker revision must commit the separate pin for the exact release and proof artifact.

For a release that uses the source-fidelity profile:

1. Verify the clean content-data tree, pinned publisher members, and independent section evidence. Stage the full title candidates and inspect corresponding final rendered content before release approval.
2. Create a `usct.source-footnote-bundle/v1` with the accepted publication ID, content commit, release tag and manifest digest. Each record uses the exact Astro route ID and the canonical JSON bytes of its source proof. A proof binds the publisher owner, edition, XML member digest, retained body digest, and independently inventoried occurrences and edges.
3. Commit `apps/web/build-inputs/source-footnotes/pin.json` in Tracker with the same release identity, the exact proof bundle SHA-256, and the independently accepted XML member SHA-256 per referenced title. Supply the binary-identical bundle as `bundle.json` in that directory. The receipt, clean data checkout and committed Tracker gitlink must agree.
4. Run a direct, uncached site build and validate the actual output routes, targets and backlinks. The reader refuses mismatched, missing, duplicated and orphaned proof. The input directory is not in the deployed public tree.

Older releases without a committed proof pin need neither file. The build checks the committed Tracker tree for the pin before treating local inputs as optional, and ignores local Git replacement objects when reading Tracker and accepted data. Omitting the files from a release that commits a pin fails the build even if its collected bodies have no reserved links. The pin anchors integrity and identity; it is not a substitute for independent content review or release authorization.
