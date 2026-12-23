"""Source-free draft: private Notes build output capture, no process or authority."""
import os
import re
import stat
from private_restored_batch_runner import FLAGS, exact_dir, ident, leaf, named, sha, stamp

HTML_CAP = 16384
MAX_ROWS = 8
UID = re.compile(r"id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
HEX = re.compile(r"[0-9a-f]{64}")
ROUTE = re.compile(r"(?:[a-z0-9]+(?:-[a-z0-9]+)*/){3}")
KEYS = {"owner","scopeSha256","frameSha256","state","route"}

class Held(ValueError):
    """Only finite phase values; never include raw exception data."""

def need(ok, phase="build-path-roster-held"):
    if not ok:
        raise Held(phase)

def full(pattern, value):
    return type(value) is str and pattern.fullmatch(value) is not None

def route_manifest(rows):
    """Already independently approved matched-only rows. No self-approval."""
    need(type(rows) is list and 1 <= len(rows) <= MAX_ROWS, "build-control-held")
    seen = {k:set() for k in ("owner","scopeSha256","frameSha256","route")}
    for row in rows:
        need(type(row) is dict and set(row) == KEYS and row["state"] == "matched"
             and full(UID,row["owner"]) and full(HEX,row["scopeSha256"])
             and full(HEX,row["frameSha256"]) and full(ROUTE,row["route"])
             and len(row["route"]) <= 180, "build-control-held")
        for k in seen:
            need(row[k] not in seen[k], "build-control-held")
            seen[k].add(row[k])
    return sorted(row["route"]+"index.html" for row in rows)

def children(fd, expected):
    # Open an independent directory description (do not reuse a scan offset).
    scan = os.open(".", os.O_RDONLY|os.O_DIRECTORY|FLAGS, dir_fd=fd)
    try:
        need(ident(os.fstat(scan)) == ident(os.fstat(fd)))
        with os.scandir(scan) as entries:
            found = set()
            for item in entries:
                need(item.name in expected and item.name not in found)
                found.add(item.name)
            need(found == expected)
    finally:
        os.close(scan)

def walk(fd, paths, prefix, raw, states):
    before = os.fstat(fd)
    need(stat.S_ISDIR(before.st_mode) and before.st_uid == os.geteuid())
    # Actual warm Astro dist directories from earlier singleton were mode0755;
    # stage root is held0700; child dirs may be0700 or0755, never group/world writable.
    need(stat.S_IMODE(before.st_mode) in (0o700,0o755))
    groups = {}
    for parts in paths:
        groups.setdefault(parts[0],[]).append(parts[1:])
    children(fd,set(groups))
    for name, tails in sorted(groups.items()):
        key = prefix+name
        if tails == [()]:
            need(name == "index.html")
            try:
                s = named(fd,name)
                need(stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode) in (0o400,0o600,0o644),
                     "build-output-held")
                value,st = leaf(fd,name,HTML_CAP,mode=stat.S_IMODE(s.st_mode))
                need(st == stamp(s), "build-output-held")
            except (OSError,ValueError):
                raise Held("build-output-held") from None
            raw[key] = value
            states[key] = st
        else:
            need(all(tails))
            sub = os.open(name,os.O_RDONLY|os.O_DIRECTORY|FLAGS,dir_fd=fd)
            try:
                parent_stamp = stamp(os.fstat(sub))
                need(parent_stamp == stamp(named(fd,name)))
                walk(sub,tails,key+"/",raw,states)
                need(parent_stamp == stamp(os.fstat(sub)) == stamp(named(fd,name)))
                states[key+"/"] = parent_stamp
            finally:
                os.close(sub)
    children(fd,set(groups))
    need(stamp(before) == stamp(os.fstat(fd)))

def capture_output(root, root_pin, rows):
    """Called only after true owned Astro exit0 and independent stage/runtime postflight.
    Return private in-memory HTML and metadata to the existing no-replace writer.
    This is NOT an authorization, renderer, independent DOM verification or process runner.
    Caller must recheck through this function after sealing and before acceptance.
    """
    paths = route_manifest(rows)
    try:
        fd = exact_dir(root,root_pin)
        try:
            base = stamp(os.fstat(fd))
            d = os.open("dist",os.O_RDONLY|os.O_DIRECTORY|FLAGS,dir_fd=fd)
            try:
                ds = stamp(os.fstat(d))
                need(ds == stamp(named(fd,"dist")))
                values,states = {},{}
                walk(d,[tuple(p.split("/")) for p in paths],"",values,states)
                need(ds == stamp(os.fstat(d)) == stamp(named(fd,"dist")))
                need(base == stamp(os.fstat(fd)) == stamp(os.lstat(root)))
                need(sorted(values) == paths)
                # The actual collector keeps this private; never print page bytes.
                result = [dict(path=p,bytes=len(values[p]),sha256=sha(values[p])) for p in paths]
                return result,values,dict(root=base,dist=ds,entries=states)
            finally:
                os.close(d)
        finally:
            os.close(fd)
    except Held:
        raise
    except (OSError,ValueError):
        raise Held("build-path-roster-held") from None

def postflight(root,root_pin,rows,prior):
    """Exact bounded re-read of derived HTML only; no re-render.
    The existing actual collector must also recheck the positive owned sealed output names.
    """
    try:
        need(capture_output(root,root_pin,rows)==prior,"build-postflight-held")
    except Held:
        raise Held("build-postflight-held") from None
