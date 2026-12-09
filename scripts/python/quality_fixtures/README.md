# Title 18 report controls

The Office of the Law Revision Counsel published the three source records in the PL 119-142 Title 18 XML. The fixture contains the exact bytes of each selected section in a minimal namespace wrapper. The original public ZIP was retrieved once and both archive and member matched the previously recorded sizes and SHA-256 digests in [the audit inventory](../../../docs/plan/SOURCE-AUDIT.md). [Provenance](provenance.json) records the half-open byte ranges and their independent digests. The derived XML has its own identity. An ADR 0007 acceptance run requires the complete original archive and member.

The HTML files are synthetic witnesses for the oracle's whole-page root. The § 1002 control preserves the text lanes. The § 1004 control removes the paragraph's opening text up to the first footnote callout, preserving the subsequent callout, tail and editorial text. Its source also has an inline footnote whose structural fidelity the oracle cannot qualify. One § 1008–1009 control represents the complete joint repeal record, including the distinct explanatory notes. Its two aliases come directly from the original section's space-delimited identifier. Status and the displayed number independently describe the repeal and its scope.

The selected denominator is three source records. The fixtures measure report behavior on this cohort. They do not establish coverage of the title, acceptance of an edition, a build, or a reader's current experience.

To verify a locally retained original, verify the pinned archive SHA-256, extract the exact member and verify its SHA-256. From the repository root, run the following command for each manifest row, substituting its literal identifier and page path. Preserve the space in the grouped identifier.

```bash
python3 scripts/python/uslm_fidelity.py \
  --xml /path/to/usc18.xml \
  --expected-source-sha256 d7cee2875371e43ada68ec936bc43fe5e8be62b86fa8175cabd8c80c261232c2 \
  --section '/us/usc/t18/s1008 /us/usc/t18/s1009' \
  --html scripts/python/quality_fixtures/s1008-1009.html
```

On the full member the standalone oracle returned exit 0 for § 1002 and the joint repeal, and exit 1 for § 1004 with an operative mismatch and an unqualified footnote. The derived member reproduced the same section outcomes.

## Pinned stored Markdown

A second manifest, `stored.json`, exercises two production-renderer fragments. Each Markdown file at content-data commit `7297bf86fe00c0f850e1da9df5af5a03383fea70` identifies its current edition as PL 119-142. The production `withSubsectionAnchors` entry point at Tracker commit `f2e62a4a4f10e005ee4c40f695cab3e7e8344827` rendered each body. The receipt records immutable input URLs and hashes, producer and output hashes. Both fragments were checked separately against the original full publisher member.

Run `python3 scripts/python/quality_report.py scripts/python/quality_fixtures/stored.json` from the Tracker root. Section 1002 preserves its operative and source-credit lanes and loses editorial notes. Section 1004 loses the opening of its operative text and also lacks editorial notes. Its inline footnote remains structurally unqualified. The evidence is local to these pinned fragments.
