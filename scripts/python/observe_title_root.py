"""Private CLI for one retained title-root observation. Caller verifies provenance."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

from olrc_archive_member import file_stamp
from title_root_observation import MAX_EVIDENCE, METADATA_FIELDS, observe_retained_title_root, wire

MANIFEST_CAP = 4096
OUTPUT_CAP = MAX_EVIDENCE + 2048
SCHEMA = "usct.private-retained-title-root-input/v1"
FIELDS = {"schema", "member", "memberBytes", "memberSha256", "memberCrc32",
          "edition", "publicationName", "titleNumber", "titleId", "titleIdentifier"}
READ = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
DIRECTORY = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY | os.O_CLOEXEC
USAGE = "Usage: observe_title_root.py MANIFEST.json MANIFEST_SHA256 MEMBER.xml PRIVATE_OUTPUT.json\n"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def require(condition):
    if not condition:
        raise ValueError("private-title-root-cli-refused")


def read_manifest(path, pin):
    require(re.fullmatch(r"[0-9a-f]{64}", pin))
    with os.fdopen(os.open(path, READ), "rb") as stream:
        before = os.fstat(stream.fileno())
        require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1
                and not before.st_mode & 0o022 and 0 < before.st_size <= MANIFEST_CAP)
        raw = stream.read(before.st_size + 1)
        require(len(raw) == before.st_size and sha(raw) == pin and
                file_stamp(before) == file_stamp(os.fstat(stream.fileno())) == file_stamp(os.lstat(path)))
    value = json.loads(raw)
    require(type(value) is dict and value.keys() == FIELDS and value["schema"] == SCHEMA and wire(value) == raw)
    require(all(type(value[k]) is str for k in ("edition", "publicationName", "titleId", "titleIdentifier",
                                                "memberSha256", "memberCrc32", "member")) and
            all(type(value[k]) is int for k in ("titleNumber", "memberBytes")) and
            re.fullmatch(r"[0-9a-f]{8}", value["memberCrc32"]))
    return value


class PrivateOutput:
    """One canonical private file, anonymous held inode and no-replace link."""
    def __init__(self, path):
        self.parent = path.parent
        self.leaf = path.name
        require(path.is_absolute() and self.parent.resolve(strict=True) == self.parent and
                re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,110}\.json", self.leaf))
        self.fd = os.open(self.parent, DIRECTORY)
        try:
            self.check()
            try:
                os.stat(self.leaf, dir_fd=self.fd, follow_symlinks=False)
            except FileNotFoundError:
                return
            raise FileExistsError()
        except BaseException:
            self.close()
            raise

    def check(self):
        held = os.fstat(self.fd)
        require(stat.S_ISDIR(held.st_mode) and held.st_uid == os.geteuid() and
                stat.S_IMODE(held.st_mode) == 0o700 and
                self.parent.resolve(strict=True) == self.parent and os.path.samestat(held, os.lstat(self.parent)))

    def close(self):
        os.close(self.fd)

    def rollback(self, inode):
        # Only consider the entry in our held directory; never follow a replacement.
        try:
            named = os.stat(self.leaf, dir_fd=self.fd, follow_symlinks=False)
        except FileNotFoundError:
            return
        if os.path.samestat(inode, named):
            os.unlink(self.leaf, dir_fd=self.fd)
            os.fsync(self.fd)

    def install(self, body):
        require(type(body) is bytes and 0 < len(body) <= OUTPUT_CAP)
        self.check()
        require(hasattr(os, "O_TMPFILE"))
        # Linux O_TMPFILE creates no pending name another process can substitute.
        # Do not add O_EXCL: it would make this anonymous inode unpublishable.
        flags = os.O_RDWR | os.O_TMPFILE | os.O_CLOEXEC
        with os.fdopen(os.open(".", flags, 0o400, dir_fd=self.fd), "w+b") as stream:
            stream.write(body)
            stream.flush()
            os.fsync(stream.fileno())
            inode = os.fstat(stream.fileno())
            require(stat.S_ISREG(inode.st_mode) and inode.st_uid == os.geteuid()
                    and stat.S_IMODE(inode.st_mode) == 0o400
                    and inode.st_nlink == 0 and inode.st_size == len(body))
            self.check()
            try:
                # Link the held, otherwise unnamed inode, not a writable pathname.
                os.link(f"/proc/self/fd/{stream.fileno()}", self.leaf,
                        dst_dir_fd=self.fd, follow_symlinks=True)
                os.fsync(self.fd)
                self.check()
                named = os.stat(self.leaf, dir_fd=self.fd, follow_symlinks=False)
                after = os.fstat(stream.fileno())
                require(stat.S_IMODE(after.st_mode) == 0o400 and after.st_nlink == 1
                        and after.st_size == len(body) and os.path.samestat(inode, after)
                        and file_stamp(after) == file_stamp(named)
                        and os.pread(stream.fileno(), len(body) + 1, 0) == body
                        and file_stamp(after) == file_stamp(os.fstat(stream.fileno()))
                        == file_stamp(os.stat(self.leaf, dir_fd=self.fd, follow_symlinks=False)))
            except BaseException:
                self.rollback(inode)
                raise


def summary(phase, width=0, pin=None, metadata=None):
    value = {"phase": phase, "privateBytes": width, "privateSha256": pin}
    if metadata is not None:
        require(type(metadata) is dict and metadata.keys() == METADATA_FIELDS
                and all(type(match) is bool for match in metadata.values()))
        value["nativeMetadata"] = metadata
    sys.stdout.buffer.write(wire(value) + b"\n")


def main(argv):
    if argv == ["--help"]:
        sys.stdout.write(USAGE)
        return 0
    if len(argv) != 4:
        sys.stderr.write(USAGE)
        return 2
    manifest_path, pin, source, output = argv
    try:
        m = read_manifest(manifest_path, pin)
    except (OSError, ValueError, TypeError, RecursionError):
        summary("manifest-rejected")
        return 4
    try:
        sink = PrivateOutput(Path(output))
    except (OSError, ValueError, TypeError, RecursionError):
        summary("private-output-rejected")
        return 6
    try:
        result = observe_retained_title_root(
            source, member=m["member"], member_bytes=m["memberBytes"], member_sha256=m["memberSha256"],
            member_crc32=int(m["memberCrc32"], 16), edition_key=m["edition"],
            publication_literal=m["publicationName"], title_number=m["titleNumber"],
            title_id=m["titleId"], title_identifier=m["titleIdentifier"])
        phase = result["phase"]
        metadata = result.get("nativeMetadata")
        if result["privateEvidence"] is None:
            summary(phase, metadata=metadata)
            return {"scope-rejected": 7, "retained-member-rejected": 5}.get(phase, 3)
        require(phase in ("native-observed", "native-shape-held"))
        raw = wire({"schema": "usct.private-retained-title-root-artifact/v1",
                    "manifestSha256": pin, "authority": False, "result": result})
        sink.install(raw)
        summary(phase, len(raw), sha(raw), metadata)
        return 0 if phase == "native-observed" else 3
    except (OSError, ValueError, TypeError, RecursionError):
        summary("private-output-rejected")
        return 6
    finally:
        sink.close()


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
