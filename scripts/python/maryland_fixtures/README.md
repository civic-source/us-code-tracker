# Maryland General Provisions collection witness

The declared inventory consists of §§ 1–101 and 1–102 on printed page 1 of the Maryland General Assembly’s **2025RS** General Provisions PDF. PDF metadata names the General Assembly as author and gives a creation time of January 3, 2025 at 03:24:19 UTC. The acquisition time is December 9, 2026 at 16:57:18 UTC. The edition label comes from the publisher's session-specific URL. Neither date establishes when either provision became effective. The [inventory](inventory.json) records those dates, the original PDF’s SHA-256 and byte length, and each excerpt's digest. [Publisher PDF](https://mgaleg.maryland.gov/2025RS/Statute_Web/ggp/ggp.pdf)

The General Assembly describes its online Code as a Department of Legislative Services compilation and identifies the Session Laws as controlling if they conflict. Only enacted statutory wording and section numbers are retained here. Reuse rests on the government-edicts doctrine for enacted legislative text. No commercial annotations, website design, or derivative vendor material is included. No Vaquill sample was supplied. A separately attributed and licensed comparison remains unavailable. [Publisher’s description](https://mgaleg.maryland.gov/mgawebsite/Laws/About) · [Georgia v. Public.Resource.Org, Inc., 590 U.S. 255 (2020)](https://www.supremecourt.gov/opinions/19pdf/18-1150_7m58.pdf)

## Verify the source

Acquire the fixed article URL with a 2 MiB cap. Verify its exact byte length and SHA-256 against the receipt before extracting. With Poppler 25.03.0, run the following command on the retained PDF.

```sh
pdftotext -f 1 -l 1 -layout -enc UTF-8 ggp.pdf page1.txt
```

For each numbered unit, take the text from its section marker to the next section marker exclusively. Strip leading and trailing whitespace from that block and append one LF. Preserve internal spacing and UTF-8, including the en dash in each number. Compare with the retained text digest. The original PDF stays with the publisher.

## Replay the collection check

From the Tracker root, run the adapter on a directory of local excerpt files. The fixed inventory digest lives in the adapter and changing the scope requires reviewing both. The check reads only its two named inputs. A matching digest verifies possession of the selected excerpt. A different digest fails the scan. A missing file reports a local acquisition gap. The output contains hashes, locators and counts without an excerpt body. It makes no determination about other Maryland law, the section’s legal effect, the renderer or publication.

```sh
python3 scripts/python/maryland_quality.py scripts/python/maryland_fixtures > /tmp/maryland.json
PYTHONPATH=scripts/python scripts/python/quality_gx/.venv/bin/python -m quality_gx /tmp/maryland.json
```

With both files, the report returns 0 and covers 2/2. Supply a temporary directory containing only `1-101.txt` to reproduce exit 2 and 1/2 coverage. The second row is an acquisition gap. A damaged or linked excerpt returns 3 and null coverage. The existing isolated GX environment checks the same versioned report envelope used for the Title 18 pilot.
