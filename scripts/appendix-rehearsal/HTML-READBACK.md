# Read the private appendix HTML TAR

`python3 scripts/verify-appendix-candidate-archive.py --publisher-zip /path/to/publisher-all.zip --registry scripts/appendix-rehearsal/pl-119-154.json --registry-sha256 0709f9cbf5fc2fb34cae4b43928b64f33dfe8f9628117f53fb40f840b3fcd868 --archive /path/to/private-appendix-html.tar`

The input is a deliberately separate, uncompressed HTML-only rehearsal TAR. Its file list must be the exact checked registry physical page list: regular files by canonical archive path, no directory entries, aliases, nonregular/PAX/GNU extension headers, assets, receipts, or other paths. The full private Astro distribution is not this input; never pass off a projection as verification of the full distribution. The readback verifies markup ownership and source/member/edition/status, grouped anchors and source contexts, the separate exact HTML Title 50A notice in the generated main/article wrapper, and TAR transport bounds. It does not evaluate browser CSS/JS, legal body fidelity, Pagefind, cross-route links, public asset closure, or production deployment.

Run unit tests with `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts/python -p test_verify_appendix_candidate_archive.py`. Candidate-only; no production reader or Pages workflow calls this command.
