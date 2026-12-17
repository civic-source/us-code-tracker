#!/usr/bin/env python3
"""Render one already-qualified private reader capsule, never a release or a complete site.

Obtain the raw capsule and context SHA-256 pins from independent qualification.
The pins prove byte correspondence only; this command does not issue source proof.
Linux, installed Astro and a fresh private scratch directory are required.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import shutil
import signal
import stat
import subprocess
import sys
import tempfile

REPO = Path(__file__).resolve().parents[1]
CAP = 256 * 1024
OUTPUT_MAX = 2 * 1024 * 1024
SHA256 = re.compile(r"[a-f0-9]{64}")
ROUTE = re.compile(r"statute/title-[1-9][0-9]*/chapter-[1-9][0-9]*/section-[1-9][0-9]*/")
BASE = "/us-code-tracker/"
SCHEMA = "usct.private-reader-shard-capsule/v1"
LETTERED_SCHEMA = "usct.private-reader-lettered-capsule/v1"
LETTERED_ROUTE = re.compile(r"statute/title-27/chapter-[1-9][0-9]*/section-[1-9][0-9]*[a-z]/")
COMPONENTS = (
    "src/components/ReaderStatuteBody.astro",
    "src/components/candidate/PrivateOwnerLayout.astro",
)
CONFIG = """export default { base:'/us-code-tracker/', output:'static',
  trailingSlash:'always', compressHTML:true, build:{format:'directory'} };\n"""


class Refused(ValueError):
    pass


def need(ok, message):
    if not ok:
        raise Refused(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def wire(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                      allow_nan=False).encode()


def parse_capsule(raw, expected, context, *, lettered=False):
    need(0 < len(raw) <= CAP and SHA256.fullmatch(expected) and digest(raw) == expected,
         "capsule byte envelope or independent pin mismatch")
    val = json.loads(raw)
    need(type(val) is dict and val.keys() == {"schema", "contextSha256", "partition", "releaseEligible", "bodies"}
         and wire(val) == raw, "noncanonical or unexpected capsule")
    schema = LETTERED_SCHEMA if lettered else SCHEMA
    grammar = LETTERED_ROUTE if lettered else ROUTE
    need(val["schema"] == schema and SHA256.fullmatch(context) and val["contextSha256"] == context
         and val["releaseEligible"] is False and type(val["partition"]) is str
         and re.fullmatch(r"[a-z][a-z0-9-]{0,23}", val["partition"]), "not an admitted dry capsule")
    bodies = val["bodies"]
    need(type(bodies) is dict and 1 <= len(bodies) <= 64, "empty or oversized capsule")
    editions = set()
    for route, record in bodies.items():
        need(len(route) <= 120 and grammar.fullmatch(route) and type(record) is dict
             and record.get("route") == route and record.get("base") == BASE
             and type(record.get("edition")) is str and re.fullmatch(r"pl-[1-9][0-9]*-[1-9][0-9]*", record["edition"]),
             "unapproved capsule route or edition")
        editions.add(record["edition"])
    need(len(editions) == 1, "mixed capsule editions")
    return val


def put(root, relative, raw):
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as f:
        f.write(raw)


def paths_for(root, raw):
    put(root, "package.json", b'{"private":true,"type":"module"}')
    put(root, "astro.config.mjs", CONFIG.encode())
    put(root, "src/inputs/capsule.json", raw)
    for relative in COMPONENTS:
        put(root, relative, (REPO / "apps/web" / relative).read_bytes())
    put(root, "src/pages/statute/[...slug].astro",
        (REPO / "scripts/private-reader-capsule-route.astro").read_bytes())


def child_limits():
    resource.setrlimit(resource.RLIMIT_FSIZE, (OUTPUT_MAX, OUTPUT_MAX))


def build(root):
    dep = REPO / "apps/web/node_modules/astro/bin/astro.mjs"
    need(dep.is_file(), "install the existing locked workspace dependencies first")
    (root / "node_modules").mkdir()
    (root / "node_modules/astro").symlink_to(dep.parent.parent.resolve(strict=True), target_is_directory=True)
    node = shutil.which("node")
    unshare = shutil.which("unshare")
    need(node and unshare and sys.platform == "linux", "Linux private network-namespace runner required")
    namespace = os.readlink("/proc/self/ns/net")
    # The new namespace must not see any routable interface. No network fallback.
    gate = ('test "$(readlink /proc/self/ns/net)" != "$1" || exit 60; shift; '
            'test "$(wc -l </proc/net/route)" -le 1 && test "$(wc -l </proc/net/dev)" = 3 '
            '&& grep -q "^ *lo:" /proc/net/dev || exit 61; exec "$@"')
    for name in ("home", "cache", "tmp"):
        (root / name).mkdir()
    env = {"PATH": str(Path(node).parent)+":/usr/bin:/bin", "LANG": "C.UTF-8", "CI": "1",
           "HOME": str(root/"home"), "XDG_CACHE_HOME": str(root/"cache"), "TMPDIR": str(root/"tmp"),
           "ASTRO_TELEMETRY_DISABLED": "1", "DO_NOT_TRACK": "1", "NPM_CONFIG_OFFLINE": "true",
           "NODE_OPTIONS": "--max-old-space-size=704"}
    argv = [unshare, "--user", "--map-root-user", "--net", "/bin/sh", "-ec", gate, "capsule",
            namespace, node, str(dep.resolve(strict=True)), "build", "--root", str(root),
            "--config", "astro.config.mjs"]
    with (root/"build.log").open("xb") as log:
        child = subprocess.Popen(argv, cwd=root, stdin=subprocess.DEVNULL, stdout=log,
                                 stderr=subprocess.STDOUT, env=env, start_new_session=True,
                                 preexec_fn=child_limits)
        try:
            if child.wait(timeout=45) != 0:
                raise Refused("private Astro build failed")
        except subprocess.TimeoutExpired as exc:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()
            raise Refused("private Astro wall limit") from exc


def read_dist(root, capsule):
    dist = root / "dist"
    need(dist.is_dir() and not dist.is_symlink(), "missing or redirected output root")
    expected = {p+"index.html" for p in capsule["bodies"]}
    files = {}
    total = 0
    for directory, dirs, names in os.walk(dist, followlinks=False):
        for name in dirs:
            need(not Path(directory, name).is_symlink(), "unexpected private output symlink")
        for name in names:
            p = Path(directory, name)
            st = p.lstat()
            rel = p.relative_to(dist).as_posix()
            need(rel in expected and stat.S_ISREG(st.st_mode) and st.st_nlink == 1
                 and 0 < st.st_size <= OUTPUT_MAX-total, "unapproved output path or byte cap")
            raw = p.read_bytes()
            need(len(raw) == st.st_size and b'name="robots" content="noindex,nofollow"' in raw
                 and raw.count(b'id="current-statute-body"') == 1
                 and b"<script" not in raw and b"<astro-island" not in raw
                 and b'name="accepted-release"' not in raw and b'rel="canonical"' not in raw,
                 "output exceeds private reader role")
            total += len(raw)
            files[rel] = {"bytes": len(raw), "sha256": digest(raw)}
    need(files.keys() == expected, "incomplete private output")
    return files


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--capsule-sha256", required=True)
    p.add_argument("--context-sha256", required=True)
    p.add_argument("--scratch-dir", type=Path, required=True)
    p.add_argument("--lettered-title27", action="store_true")
    args = p.parse_args()
    stage = None
    success = False
    try:
        raw = sys.stdin.buffer.read(CAP+1)
        capsule = parse_capsule(raw, args.capsule_sha256, args.context_sha256, lettered=args.lettered_title27)
        scratch = args.scratch_dir.resolve(strict=True)
        need(scratch.is_dir() and not scratch.is_relative_to(REPO) and not REPO.is_relative_to(scratch),
             "scratch must be outside the checkout")
        stage = Path(tempfile.mkdtemp(dir=scratch, prefix="reader-capsule-preview-"))
        paths_for(stage, raw)
        build(stage)
        output = read_dist(stage, capsule)
        print(json.dumps({"privateDryOnly": True, "releaseEligible": False, "completeSite": False,
                          "partition": capsule["partition"], "capsuleSha256": args.capsule_sha256,
                          "contextSha256": args.context_sha256, "stage": str(stage), "files": output},
                         sort_keys=True))
        success = True
    except Refused as exc:
        print(f"Refused: {exc}", file=sys.stderr)
    except (OSError, ValueError, RecursionError):
        print("Refused: invalid or inaccessible private input", file=sys.stderr)
    finally:
        if stage is not None and not success:
            shutil.rmtree(stage)
    return 0 if success else 1


if __name__ == "__main__":
    raise SystemExit(main())
