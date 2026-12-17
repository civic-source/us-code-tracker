#!/usr/bin/env python3
"""Prepare-only. Trusted local one-use private scratch; no build/serve/index."""
import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
import secrets
import stat
import types

D = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY | os.O_CLOEXEC
F = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC


def need(ok, why):
    if not ok:
        raise ValueError(why)


def absolute(raw):
    need(type(raw) is str and raw.startswith("/") and not raw.startswith("//")
         and raw != "/" and os.path.normpath(raw) == raw and len(raw) <= 4096,
         "canonical absolute private path required")
    return Path(raw)


def open_dir(path):
    fd = os.open("/", D)
    try:
        for part in path.parts[1:]:
            nxt = os.open(part, D, dir_fd=fd)
            os.close(fd)
            fd = nxt
        return fd
    except BaseException:
        os.close(fd)
        raise


def ident(st):
    return (st.st_dev, st.st_ino, st.st_mode, st.st_uid, st.st_gid)


def load_sibling(home, name):
    with ExitStack() as stack:
        parent = open_dir(home)
        stack.callback(os.close, parent)
        fd = os.open(name, F, dir_fd=parent)
        f = stack.enter_context(os.fdopen(fd, "rb"))
        before = os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and 0 < before.st_size <= 128*1024,
             "bounded reviewed sibling required")
        data = f.read(before.st_size + 1)
        after = os.fstat(fd)
        named = os.stat(name, dir_fd=parent, follow_symlinks=False)
        fields = lambda s: (ident(s), s.st_size, s.st_nlink, s.st_mtime_ns, s.st_ctime_ns)
        need(len(data) == before.st_size and fields(before) == fields(after) == fields(named),
             "reviewed sibling changed during read")
    # The external caller pins these exact reviewed sibling bytes; this is not an issuer.
    path = str(home / name)
    module = types.ModuleType(name.removesuffix(".py").replace("-", "_"))
    module.__file__ = path
    exec(compile(data, path, "exec"), module.__dict__)
    return module


def write_leaf(stage_fd, name, raw):
    parent = os.dup(stage_fd)
    try:
        *parts, tail = name.split("/")
        for part in parts:
            try:
                os.mkdir(part, mode=0o700, dir_fd=parent)
            except FileExistsError:
                pass  # only already-created fixed directories in our fresh sole-writer stage
            nxt = os.open(part, D, dir_fd=parent)
            os.close(parent)
            parent = nxt
        fd = os.open(tail, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC,
                     0o600, dir_fd=parent)
        with os.fdopen(fd, "wb") as f:
            f.write(raw)
    finally:
        os.close(parent)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("plan","composite","input","policy","grant"):
        parser.add_argument("--"+key,required=True,type=Path)
    parser.add_argument("--scratch-dir",required=True)
    parser.add_argument("--expected-plan-sha256",required=True)
    a=parser.parse_args()
    launcher=absolute(__file__)
    home=launcher.parent
    shared=load_sibling(home,"render-private-reader-capsule.py")
    preparer=load_sibling(home,"private_single_owner_prepare.py")
    plan=shared.notes_input(a.plan,16*1024)
    need(shared.digest(plan)==a.expected_plan_sha256,"independent single-owner prepare pin")
    scratch=absolute(a.scratch_dir)
    need(not scratch.is_relative_to(shared.REPO) and not shared.REPO.is_relative_to(scratch),
         "private scratch must be outside checkout")
    with ExitStack() as stack:
        root=open_dir(scratch)
        stack.callback(os.close,root)
        observed=os.fstat(root)
        need(stat.S_ISDIR(observed.st_mode) and observed.st_uid==os.geteuid()
             and stat.S_IMODE(observed.st_mode)==0o700,"owned scratch must be mode 0700")
        def still_named():
            check=open_dir(scratch)
            try:
                need(ident(os.fstat(check))==ident(os.fstat(root))==ident(observed),"private scratch anchor changed")
            finally:
                os.close(check)
        def capture(paths,left):
            return shared.snapshot_checkout_payloads({},tuple(paths.items()),cap=min(left,shared.PREPARE_CAP))
        payloads=preparer.prepare_single_payloads(plan,a.expected_plan_sha256,shared.notes_input(a.composite,24*1024),
           {preparer.INPUT:shared.notes_input(a.input,128*1024),preparer.POLICY:shared.notes_input(a.policy,8192),
            preparer.GRANT:shared.notes_input(a.grant,4096)},capture,shared.CONFIG.encode())
        still_named()
        label="private-single-owner-"+secrets.token_hex(12)
        os.mkdir(label,mode=0o700,dir_fd=root)  # exclusive, no retry
        fd=os.open(label,D,dir_fd=root)
        stack.callback(os.close,fd)
        stage=scratch/label
        opened=os.fstat(fd)
        need(opened.st_dev==observed.st_dev and opened.st_uid==os.geteuid()
             and stat.S_IMODE(opened.st_mode)==0o700,"owned fresh stage identity")
        for rel,raw in payloads.items():
            write_leaf(fd,rel,raw)
        still_named()
        need(ident(os.stat(label,dir_fd=root,follow_symlinks=False))==ident(opened),"stage pathname changed")
        files=shared.prepared_files(stage,payloads,private_single_owner=True)
        still_named()
        need(ident(os.stat(label,dir_fd=root,follow_symlinks=False))==ident(os.fstat(fd))==ident(opened),
             "stage pathname changed after readback")
        policy=json.loads(payloads[preparer.POLICY])
        print(json.dumps(dict(schema="usct.private-single-owner-prepared-input/v1",route=policy["route"],
             approvedLinks=[],privateDryOnly=True,releaseEligible=False,serveEligible=False,searchEligible=False,
             compiled=False,rendered=False,stage=str(stage),files=files,filesSha256=shared.digest(shared.wire(files)),
             externalPlanSha256=a.expected_plan_sha256),sort_keys=True))


if __name__ == "__main__":
    main()
