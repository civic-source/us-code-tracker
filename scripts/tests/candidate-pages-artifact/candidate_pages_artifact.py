"""Candidate-only handoff of a pinned raw Pages TAR; does not upload or deploy."""
from hashlib import sha256
import os
from pathlib import Path
import re
import stat
import tempfile

CAP = 1_000_000_000


def prepare_candidate(source: Path, expected_sha: str, private_parent: Path) -> Path:
    """Use an actor-owned mode-0700 scratch parent; upload only returned file.

    The expected digest must come from independent accepted-readback evidence.
    The caller must control the scratch parent through the subsequent upload.
    No untrusted concurrent process running as the caller is in scope.
    """
    if not re.fullmatch(r"[0-9a-f]{64}", expected_sha):
        raise ValueError("invalid independently expected raw TAR digest")
    parent = private_parent.lstat()
    if not stat.S_ISDIR(parent.st_mode) or stat.S_IMODE(parent.st_mode) != 0o700 or parent.st_uid != os.getuid():
        raise ValueError("expected private scratch parent")
    fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as src:
        before = os.fstat(src.fileno())
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or not 0 < before.st_size <= CAP:
            raise ValueError("expected bounded regular raw TAR")
        # Keep the pending name out of the upload contract. A failure yields no path.
        with tempfile.TemporaryDirectory(prefix=".pending-pages-", dir=private_parent) as pending:
            data = Path(pending) / "artifact.tar"
            digest = sha256()
            count = 0
            with data.open("x+b") as out:
                while block := src.read(min(1 << 20, before.st_size - count + 1)):
                    count += len(block)
                    if count > before.st_size:
                        raise ValueError("raw TAR grew while reading")
                    digest.update(block)
                    out.write(block)
                after = os.fstat(src.fileno())
                fields = ("st_dev", "st_ino", "st_mode", "st_nlink", "st_size", "st_mtime_ns", "st_ctime_ns")
                if count != before.st_size or any(getattr(before, k) != getattr(after, k) for k in fields):
                    raise ValueError("raw TAR changed while reading")
                if digest.hexdigest() != expected_sha:
                    raise ValueError("raw TAR digest differs from independently verified archive")
                out.flush()
                out.seek(0)
                check = sha256()
                while block := out.read(1 << 20):
                    check.update(block)
                if check.hexdigest() != expected_sha:
                    raise ValueError("candidate copy digest differs")
                os.fchmod(out.fileno(), 0o400)
            ready = Path(tempfile.mkdtemp(prefix="candidate-pages-", dir=private_parent))
            result = ready / "artifact.tar"
            os.link(data, result, follow_symlinks=False)
            return result
