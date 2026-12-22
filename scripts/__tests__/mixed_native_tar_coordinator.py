"""Test-only #455 coordinator after separately witnessed physical/native reports."""
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import secrets
import stat
import tarfile

from mixed_native_tar_verifier import (
    ASSET_CAP, HTML_CAP, TAR_CAP, bind_prior_reports, manifest, verify_mixed_candidate_tar,
    _bind_scoped_mixed_candidate, read_scoped_mixed_candidate_tar,
)

HEADER_CAP = 16 * 1024


def need(ok, why):
    if not ok:
        raise ValueError(why)


def read_packet(packet, expected):
    need(type(packet) is bytes and 4 < len(packet) <= ASSET_CAP + HEADER_CAP + 4,
         "native asset packet cap")
    size = int.from_bytes(packet[:4], "big")
    need(0 < size <= HEADER_CAP and 4 + size <= len(packet), "native asset header cap")
    rows = [{"name":name, "bytes":expected[name]["bytes"], "sha256":expected[name]["sha256"]}
            for name in sorted(expected)]
    need(packet[4:4+size] == json.dumps(rows,separators=(",", ":"),ensure_ascii=False).encode(),
         "asset packet does not match separately witnessed native manifest")
    leaves, at = {}, 4 + size
    for row in rows:
        data = packet[at:at+row["bytes"]]
        need(len(data) == row["bytes"] and hashlib.sha256(data).hexdigest() == row["sha256"],
             "native asset packet payload digest mismatch")
        leaves["pagefind/"+row["name"]] = data
        at += len(data)
    need(at == len(packet), "unexpected native asset bytes after final leaf")
    return leaves


def compose_candidate_tar(archive, *, html, asset_packet, receipt_raw, expected_receipt_sha256,
                          physical_raw, expected_physical_sha256, native_raw, expected_native_sha256):
    # All three expected SHA values are fixed by the independent coordinator
    # before opening output. None comes from the TAR or asset transfer.
    receipt = manifest(receipt_raw, expected_receipt_sha256)
    bind_prior_reports(receipt, physical_raw=physical_raw, native_raw=native_raw,
                       physical_pin=expected_physical_sha256, native_pin=expected_native_sha256)
    need(type(html) is dict and html.keys() == receipt["html"].keys(), "wrong HTML snapshot roster")
    need(all(type(b) is bytes and len(b) == receipt["html"][p]["bytes"]
             and hashlib.sha256(b).hexdigest() == receipt["html"][p]["sha256"] for p,b in html.items()),
         "HTML snapshot changed after physical checks")
    need(sum(map(len,html.values())) <= HTML_CAP, "HTML aggregate cap")
    leaves = {**html, **read_packet(asset_packet, receipt["assets"])}
    def checked(temp_path):
        return verify_mixed_candidate_tar(temp_path, receipt_raw=receipt_raw,
            expected_receipt_sha256=expected_receipt_sha256, physical_raw=physical_raw,
            expected_physical_sha256=expected_physical_sha256, native_raw=native_raw,
            expected_native_sha256=expected_native_sha256, expected_asset_packet=asset_packet)

    return _compose_checked_candidate_tar(archive, leaves, checked)


def compose_scoped_candidate_tar(archive, *, html, asset_packet, plan_raw, expected_plan_sha256,
                                  native_raw, expected_native_sha256, expected_asset_packet_sha256):
    """Opt-in private ordinary chapter composition from separately pinned prior witnesses."""
    proof = dict(plan_raw=plan_raw,expected_plan_sha256=expected_plan_sha256,native_raw=native_raw,
                 expected_native_sha256=expected_native_sha256,asset_packet=asset_packet,
                 expected_asset_packet_sha256=expected_asset_packet_sha256)
    pages,assets,_ = _bind_scoped_mixed_candidate(**proof)
    need(type(html) is dict and html.keys() == pages.keys(), "wrong scoped HTML snapshot roster")
    need(all(type(raw) is bytes and len(raw)==pages[path]["bytes"] and hashlib.sha256(raw).hexdigest()==pages[path]["sha256"]
             for path,raw in html.items()), "scoped HTML changed after physical checks")
    leaves = {**html, **read_packet(asset_packet, assets)}

    def checked(temp_path):
        return read_scoped_mixed_candidate_tar(temp_path, **proof)[0]

    return _compose_checked_candidate_tar(archive, leaves, checked)


def _compose_checked_candidate_tar(archive, leaves, checked):
    parents = {str(parent) for leaf in leaves for parent in PurePosixPath(leaf).parents}
    # Closed inputs allow no extended-name records. Account for entry headers,
    # data padding, two terminator blocks, and standard GNU TAR record padding.
    width = 512*(len(parents)+len(leaves)+2) + sum((len(b)+511)//512*512 for b in leaves.values())
    need((width+10239)//10240*10240 <= TAR_CAP, "uncompressed candidate TAR cap")
    archive = Path(archive)
    parent = os.open(archive.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    temp = ".candidate-mixed-" + secrets.token_hex(16) + ".tar"
    fd = None
    linked = False
    try:
        parent_st = os.fstat(parent)
        need(parent_st.st_uid == os.geteuid() and not (parent_st.st_mode & 0o077),
             "candidate archive parent is not private")
        fd = os.open(temp, os.O_CREAT | os.O_EXCL | os.O_RDWR | os.O_NOFOLLOW | os.O_CLOEXEC,
                     0o600, dir_fd=parent)
        with os.fdopen(os.dup(fd), "wb") as output, tarfile.open(
                fileobj=output, mode="w", format=tarfile.GNU_FORMAT) as tar:
            for path in sorted(parents):
                info = tarfile.TarInfo(path)
                info.type, info.mode = tarfile.DIRTYPE, 0o755
                tar.addfile(info)
            for path,data in sorted(leaves.items()):
                info = tarfile.TarInfo(path)
                info.size, info.mode = len(data), 0o644
                tar.addfile(info, io.BytesIO(data))
        os.fsync(fd)
        before = os.fstat(fd)
        temp_path = Path(f"/proc/self/fd/{parent}") / temp
        result = checked(temp_path)

        def proof(st):
            return st.st_dev, st.st_ino, st.st_mode, st.st_size, st.st_ctime_ns, st.st_mtime_ns

        named = os.stat(temp, dir_fd=parent, follow_symlinks=False)
        current_parent = os.lstat(archive.parent)
        need(stat.S_ISREG(before.st_mode) and before.st_nlink == named.st_nlink == 1
             and proof(before) == proof(named) == proof(os.fstat(fd))
             and stat.S_ISDIR(current_parent.st_mode)
             and (current_parent.st_dev, current_parent.st_ino) == (parent_st.st_dev, parent_st.st_ino),
             "candidate TAR custody changed")
        # Linux linkat AT_SYMLINK_FOLLOW on the trusted proc descriptor link
        # links the verified inode, not a re-resolved temporary filename.
        # EEXIST (including a dangling final symlink) leaves the final untouched.
        os.link(f"/proc/self/fd/{fd}", archive.name, dst_dir_fd=parent, follow_symlinks=True)
        linked = True
        final = os.stat(archive.name, dir_fd=parent, follow_symlinks=False)
        final_parent = os.lstat(archive.parent)
        need(stat.S_ISDIR(final_parent.st_mode)
             and (final_parent.st_dev, final_parent.st_ino) == (parent_st.st_dev, parent_st.st_ino),
             "candidate TAR parent custody changed after exposure")
        need(stat.S_ISREG(final.st_mode)
             and (final.st_dev, final.st_ino, final.st_size, final.st_mtime_ns) ==
                 (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns),
             "candidate TAR exposure lost custody")
        return result
    except BaseException:
        if linked and fd is not None:
            # This check/unlink pair assumes manager-exclusive directory custody.
            # It does not isolate the directory from hostile same-UID writers.
            try:
                exposed = os.stat(archive.name, dir_fd=parent, follow_symlinks=False)
            except FileNotFoundError:
                exposed = None
            owned = os.fstat(fd)
            if exposed is not None and stat.S_ISREG(exposed.st_mode) and (
                    exposed.st_dev, exposed.st_ino) == (owned.st_dev, owned.st_ino):
                os.unlink(archive.name, dir_fd=parent)
        raise
    finally:
        try:
            if fd is not None:
                try:
                    current = os.stat(temp, dir_fd=parent, follow_symlinks=False)
                except FileNotFoundError:
                    current = None
                held = os.fstat(fd)
                if current is not None and (current.st_dev,current.st_ino) == (held.st_dev,held.st_ino):
                    os.unlink(temp, dir_fd=parent)
        finally:
            if fd is not None:
                os.close(fd)
            os.close(parent)
