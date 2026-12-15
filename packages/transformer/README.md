# USLM transformer

This package parses U.S. Legislative Markup and renders Markdown bodies.

## Staged source-owned title compilation

`compileOwnedTitle(xml, options)` is an opt-in, in-memory candidate step. Pass a complete OLRC USLM 1.0 title, a release label and title derived from the reviewed release manifest, the independently recorded XML member SHA-256, and a fixed UTC generation timestamp. A digest computed only from the input being accepted is not independent evidence.

The result contains:

- `provenance`: the supplied title, release, digest and generation timestamp.
- `sections`: ordinary publisher-owned sections with source metadata and a Markdown body. A section with a publisher chapter has a candidate path; the compiler rejects destinations that collide after reader case and dash normalization. A chapterless section retains its body with a null path rather than acquiring an invented chapter.
- `notices`: grouped nonoperative records with their own source metadata and Markdown body but no ordinary section path. A range records its endpoints, not a fabricated section for each number.

The compiler checks the expanded XML namespace of the publisher ownership fields before the body parser removes prefixes. Status evidence distinguishes an explicit publisher attribute from an unmarked record; the compatibility default is not a legal-force determination. A caller must retain notices and unrouted records, reconcile the source inventory, independently validate text and structure, and qualify routes before publication. The compiler returns an error rather than a partial result for unsupported ownership shapes. It neither writes files nor certifies a release. The legacy `XmlToMarkdownAdapter` and qualified historical reader are unchanged.

The optional `bodyProfile: 'source-fidelity-v1'` keeps simple, contiguous publisher chapeaux separate and projects supported source-owned inline footnotes into the editorial lane. Other repeated structures and ambiguous inline notes fail closed. The scoped renderer accepts distinct operative and editorial notes, and preserves validated official citations. Footnote links still require independently pinned evidence and an HTML readback; a Markdown body or candidate digest is not that proof. The default and the historical reader continue to use the existing projection.
