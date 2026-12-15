# USLM transformer

This package parses U.S. Legislative Markup and renders Markdown bodies.

## Staged source-owned title compilation

`compileOwnedTitle(xml, options)` is an opt-in, in-memory candidate step. Pass a complete OLRC USLM 1.0 title, a release label and title derived from the reviewed release manifest, the independently recorded XML member SHA-256, and a fixed UTC generation timestamp. A digest computed only from the input being accepted is not independent evidence.

The result contains:

- `provenance`: the supplied title, release, digest and generation timestamp.
- `sections`: ordinary publisher-owned sections with source metadata, a candidate path and a Markdown body. The publisher’s label and disposition are separate from the pathname. The path is not a published URL.
- `notices`: grouped nonoperative records with their own source metadata and Markdown body but no ordinary section path. A range records its endpoints, not a fabricated section for each number.

The API returns an error rather than a partial candidate when it cannot bind a publisher owner, chapter, number or disposition. A caller must retain notices, account for the complete inventory, and independently validate content and routes before publication. This step neither writes files nor certifies a release. The legacy `XmlToMarkdownAdapter` and qualified historical reader are unchanged.
