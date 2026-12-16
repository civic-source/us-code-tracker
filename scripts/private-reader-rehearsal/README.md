# Private reader rehearsal
This standalone, opt-in shell cannot publish or create any accepted-release contract. It is not wired to the Tracker Astro app, workflows or release gate. It uses exactly three prior source-qualified owners and two private navigation pages, the already reviewed PL119-154 context, and six exact published-code presentation inputs. The frozen manifest and generated law/HTML/archive are deliberately not in Git. Do not substitute a fixture, a new edition, a publication receipt, or current public metadata.

From an already provisioned checkout, stage only from an external, independently reviewed frozen manifest. Supply its recorded SHA-256 separately (the stage also enforces the existing five-route review pin). The input shape and ownership are checked again by the isolated Astro app; stage does no install, index, network, writes outside a fresh temp root, Git, or publishing.

```sh
python3 scripts/private-reader-rehearsal/stage.py --frozen /external/frozen.json --sha256 150de4606bcde2fd491c87033ecf2c3f36f1d08631774021889e3db8b3541d14
# From the returned private temp root: ASTRO_TELEMETRY_DISABLED=1 node ./node_modules/astro/bin/astro.mjs build --outDir site
# From the repository root, after the detached build:
python3 scripts/private-reader-rehearsal/verify.py /detached/root/site /detached/root
node --test scripts/private-reader-rehearsal/test-context.mjs
PYTHONDONTWRITEBYTECODE=1 python3 scripts/private-reader-rehearsal/test-verify.py
```

The verifier checks pre-index owned HTML and the bounded mounted CSS/font/relative-ESM asset contract. Unsupported external assets, srcset/poster, CSS imports, bare ES imports, qualified SVG attributes, non-void singleton markup, and hidden or relocated owner fragments are held. The frozen mount uses no script src and permits only the two byte-pinned Astro inline bootstraps and the exact pinned island configuration and executable module bytes. This is a deliberately narrow fixture contract, not a browser or general HTML/CSS/JS verifier. It does not issue a receipt or package evidence and is meant to run before any private search index. Do not point this at a production build. For this draft the intended URL prefix is /private-reader/pl-119-154/ and the canonical origin is candidate.invalid. Main readers, comparisons, accepted index/history and release safeguards are unchanged.
