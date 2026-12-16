#!/usr/bin/env python3
"""Stage only the bounded private reader. No build, network, or publication operation."""
from argparse import ArgumentParser
from hashlib import sha1, sha256
import os
import stat
from pathlib import Path
from shutil import rmtree
from tempfile import mkdtemp

INPUT_SHA256 = "150de4606bcde2fd491c87033ecf2c3f36f1d08631774021889e3db8b3541d14"
MAX_INPUT = 500_000
INERT = {
  "src/components/Breadcrumbs.astro": "afd0d530ed0d887eb8b1391f0a0612aa17651a70",
  "src/components/ThemeToggle.svelte": "44b50c68a2cbcb4f30f7bd4c3a25c3275432540c",
  "src/components/BackToTop.svelte": "ee4fa3244d145fbc58e00e887aa27b5c4825e9ae",
  "src/styles/global.css": "c91791f2398e15dacb48a898325c97cae33ddb69",
  "src/styles/tokens.css": "b3a52045d7d638bf74618123c03d16e0ea04b6e4",
  "public/favicon.svg": "675da4d30401d2f009329edbefeebba1f94f1fb2"
}
APP = ("astro.config.mjs", "src/layouts/PrivateCandidateLayout.astro",
       "src/lib/context.mjs", "src/pages/[...route].astro", "src/pages/feed.xml.ts")

def read_regular(path, maximum=MAX_INPUT):
    # Open nonblocking before fstat, so a FIFO cannot stall and symlinks never resolve.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as handle:
        before = os.fstat(handle.fileno())
        if not stat.S_ISREG(before.st_mode) or before.st_size > maximum:
            raise ValueError(f"expected a bounded regular input file: {path.name}")
        data = handle.read(maximum + 1)
        after = os.fstat(handle.fileno())
    if len(data) != before.st_size or len(data) > maximum or (
            after.st_size != before.st_size or after.st_mtime_ns != before.st_mtime_ns
            or after.st_ctime_ns != before.st_ctime_ns):
        raise ValueError(f"input changed or exceeded the private rehearsal limit: {path.name}")
    return data

def git_blob(raw):
    # Object identity only; this is not a cryptographic trust decision.
    return sha1(f"blob {len(raw)}\x00".encode() + raw, usedforsecurity=False).hexdigest()

def stage(external, digest, source, templates):
    if digest != INPUT_SHA256:
        raise ValueError("external pin is not the independently reviewed five-route manifest")
    frozen = read_regular(external)
    if sha256(frozen).hexdigest() != digest:
        raise ValueError("external frozen manifest differs from its pin")
    approved = {}
    for path, oid in INERT.items():
        body = read_regular(source / path)
        if git_blob(body) != oid:
            raise ValueError(f"pinned inert Tracker component changed: {path}")
        approved[path] = body
    for path in APP:
        approved[path] = read_regular(templates / path)
    deps = (source / "node_modules").resolve(strict=True)
    if not (deps / "astro/bin/astro.mjs").is_file() or not (deps / "@astrojs/svelte/package.json").is_file():
        raise ValueError("existing locked Tracker web dependencies are required")
    approved["package.json"] = b'{"name":"tracker-private-rehearsal","private":true,"type":"module"}\n'
    approved["frozen.json"] = frozen
    approved["frozen.sha256"] = digest.encode() + b"\n"

    # The caller cannot select an arbitrary destination. Never overwrite an existing root.
    root = Path(mkdtemp(prefix="tracker-private-rehearsal-"))
    try:
        for path, body in approved.items():
            target = root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as f:
                f.write(body)
        (root / "node_modules").symlink_to(deps, target_is_directory=True)
    except BaseException:
        rmtree(root)
        raise
    return root

if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--frozen", required=True, type=Path)
    parser.add_argument("--sha256", required=True)
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    try:
        print(stage(args.frozen, args.sha256, here.parent.parent / "apps/web", here / "app"))
    except (OSError, ValueError) as error:
        parser.exit(1, f"private rehearsal not staged: {error}\n")
