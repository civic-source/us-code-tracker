# Official chapter headings in Tracker

Tracker publishes a chapter heading only when the accepted receipt's edition and the chapter route match a heading extracted from OLRC USLM XML. For chapters outside the catalog, the indexes show the chapter number and the section list. A section title is not a chapter heading.

The catalog reads all 53 regular titles from the complete OLRC archives for PL 119-142 and PL 119-154. It checks for the 53 regular title members and five appendix members; the appendices have different structures and are not assigned regular chapter headings. The older Title 18 two-chapter witness remains in `chapter-headings.json` for provenance only.

The generator traverses structural containers, not editorial or quoted chapters. Match the direct source number and complete chapter identifier to its structural parent. Keep an unqualified chapter number when an owner is missing, ambiguous, or synthetic (for example, Title 26 Chapter 38 is duplicated in OLRC, while Chapter 0 is a Tracker grouping). Reserved ranges and section numbers are not chapter headings. The USLM representation sometimes opens brackets in the chapter number and closes them in the heading; the UI preserves the paired punctuation.

To reproduce or check the catalog, obtain the two exact archives named in the generated JSON and run:

```sh
python scripts/generate-chapter-headings.py \
  --pl-119-142 /path/to/pl-119-142-all-titles.zip \
  --pl-119-154 /path/to/pl-119-154-all-titles.zip \
  --check
```

Omit `--check` to regenerate the catalog; use `--audit /tmp/chapter-audit.json` to emit per-member digests and withheld cases. No network access is needed by the build to display the headings.
