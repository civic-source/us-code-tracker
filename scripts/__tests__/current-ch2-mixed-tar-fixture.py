"""Fixture runner under the existing private-only bounded CI test host."""
import hashlib
import io
import json
import os
from pathlib import Path
import stat
import sys
import tarfile
import tempfile

# Isolated interpreter: only this trusted checked-in fixture directory is added.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from mixed_native_tar_coordinator import compose_candidate_tar
from mixed_native_tar_verifier import ASSET_CAP, TAR_CAP, verify_mixed_candidate_tar


def held(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(fd, "rb") as file:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or not 0 < before.st_size <= limit:
            raise ValueError("unexpected bounded candidate packet")
        data = file.read(limit+1)
        after = os.fstat(fd)
        if len(data) != before.st_size or any(getattr(before,k) != getattr(after,k) for k in (
                "st_dev","st_ino","st_size","st_mtime_ns","st_ctime_ns")):
            raise ValueError("candidate packet changed")
        return data


def reject_mutations(root, final, arguments):
    original = held(final, TAR_CAP)
    observed = {}

    def reject(label, path, required, **changed):
        try:
            verify_mixed_candidate_tar(path, **(arguments | changed))
        except ValueError as error:
            if str(error) != required:
                raise AssertionError("wrong archive rejection: " + label) from error
            observed[label] = str(error)
        else:
            raise AssertionError("unexpected archive acceptance: " + label)

    reject("wrongPriorNativePin", final, "unbound prior native result", expected_native_sha256="0"*64)
    for remove in (False, True):
        join = json.loads(arguments["receipt_raw"])
        if remove:
            del join["assets"]["wasm.unknown.pagefind"]
            label, required = "missingWasm", "incomplete native asset roster"
        else:
            join["assets"]["wasm.unknown.pagefind"]["sha256"] = "0"*64
            label, required = "selfRepinnedJoin", "native report does not bind exact pages and assets"
        raw = json.dumps(join, separators=(",", ":"), sort_keys=True).encode()
        reject(label, final, required, receipt_raw=raw, expected_receipt_sha256=hashlib.sha256(raw).hexdigest())
    with tempfile.TemporaryDirectory(dir=root, prefix="negative-mixed-tar-") as temp:
        directory = Path(temp)
        with tarfile.open(final, mode="r:") as parsed:
            indexes = [m for m in parsed if m.name.startswith("pagefind/index/")]
            if len(indexes) != 1 or indexes[0].size < 2:
                raise AssertionError("missing independently expected native shard")
            offset = indexes[0].offset_data + 1
        mutated = directory/"changed-index.tar"
        mutated.write_bytes(original[:offset] + bytes([original[offset] ^ 1]) + original[offset+1:])
        if mutated.stat().st_size != len(original):
            raise AssertionError("negative shard changed width")
        reject("sameWidthIndex", mutated, "mixed TAR leaf digest mismatch")
        extra = directory/"extra-nonindex.tar"
        extra.write_bytes(original)
        with tarfile.open(extra, mode="a", format=tarfile.GNU_FORMAT) as parsed:
            member = tarfile.TarInfo("statute/title-42/chapter-21/section-1985/index.html")
            data = b'<!doctype html><meta name="robots" content="noindex,nofollow">'
            member.size = len(data)
            parsed.addfile(member, io.BytesIO(data))
        reject("extraNoindex", extra, "unexpected mixed TAR file or width")
        for label, tail, required in (
            ("unalignedTrailer", b"X", "incomplete TAR terminator"),
            ("nonzeroTrailer", b"X" + bytes(511), "unexpected content after the TAR terminator"),
        ):
            trailing = directory/(label + ".tar")
            trailing.write_bytes(original + tail)
            reject(label, trailing, required)
    if held(final, TAR_CAP) != original:
        raise AssertionError("original checked TAR changed during negative tests")
    return sorted(observed)


def main():
    root = Path(sys.argv[1])
    payload = json.loads(held(root/"candidate-input.json", 256*1024))
    if set(payload) != {"pages","physicalRaw","nativeRaw","receiptRaw"}:
        raise ValueError("unexpected mixed test packet")
    asset = held(root/"asset-packet.bin", ASSET_CAP+16*1024+4)
    arguments = dict(receipt_raw=payload["receiptRaw"].encode("utf-8"),
        physical_raw=payload["physicalRaw"].encode("utf-8"),
        native_raw=payload["nativeRaw"].encode("utf-8"), expected_physical_sha256=sys.argv[2],
        expected_native_sha256=sys.argv[3], expected_receipt_sha256=sys.argv[4])
    final = root/"candidate-final.tar"
    result = compose_candidate_tar(final, html={name:data.encode("utf-8") for name,data in payload["pages"].items()},
                                   asset_packet=asset, **arguments)
    result["negativeCases"] = reject_mutations(root, final, arguments)
    print(json.dumps(result, sort_keys=True))

if __name__ == "__main__":
    main()
