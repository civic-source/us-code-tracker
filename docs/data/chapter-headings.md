# Official chapter headings in Tracker

Tracker publishes a chapter heading only when the accepted receipt's edition and the chapter route match a heading extracted from OLRC USLM XML. For chapters outside the catalog, the indexes show the chapter number and the section list. A section title is not a chapter heading.

The checked-in catalog currently covers Title 18 in PL 119-142 and PL 119-154. The older two-chapter witness remains in `chapter-headings.json`; it is not the runtime catalog. The generator reads direct structural chapter records, validates the exact publisher archive and XML member, and withholds a label if multiple source chapters share the same normalized route key. When OLRC splits outer brackets between the chapter number and the heading, the catalog records the bracket pair around the combined label. Unbalanced punctuation is not published as a heading. A new edition needs its own pinned source; never reuse a different edition's labels as if they were current.

To reproduce or check the catalog, obtain the two exact archives named in the generated JSON and run:

```sh
python scripts/generate-chapter-headings.py \
  --pl-119-142 /path/to/title-18.zip \
  --pl-119-154 /path/to/all-titles.zip \
  --check
```

Omit `--check` to regenerate the catalog. No network access is needed by the build to display the headings.
