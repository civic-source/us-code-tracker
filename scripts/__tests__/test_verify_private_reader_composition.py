"""Private composition regression tests, including optimized Python execution."""
import copy
import gzip
import importlib.util
import io
import json
from pathlib import Path
import sys
import tarfile
import unittest

HERE = Path(__file__).resolve().parent
TOOL = (HERE.parent if HERE.name == "__tests__" else HERE) / "verify-private-reader-composition.py"
spec = importlib.util.spec_from_file_location("candidate_composition", TOOL)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

READER = "preview/statute/title-1/section-1/index.html"
NOTICE = "browse/title-26/chapter-1/index.html"
FRAG = "pagefind/fragment/en_a01.pf_fragment"
ID1 = "id12345678-1234-1234-1234-123456789abc"
ID2 = "id22345678-1234-1234-1234-123456789abc"
PIN = "a" * 64


def archive(files):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:", format=tarfile.USTAR_FORMAT) as tar:
        for path, content in sorted(files.items()):
            item = tarfile.TarInfo(path)
            item.size = len(content)
            item.mode = 0o644
            tar.addfile(item, io.BytesIO(content))
    return buffer.getvalue()


def native(path):
    return gzip.compress(b"pagefind_dcd" + json.dumps({"url": path}).encode(), mtime=0)


def site():
    files = {
        READER: (f'<main><article data-pagefind-body data-publisher-id="{ID1}" data-statute-release="PL 119-154" '
                 f'data-statute-status="active" data-source-sha256="{PIN}"><div id="current-statute-body">'
                 'Some private material.</div></article></main>').encode(),
        NOTICE: (f'<main><section id="notice-{ID2}" data-role="grouped-notice" data-publisher-id="{ID2}" '
                 f'data-source-member-sha256="{PIN}" data-status="repealed" data-edition="PL 119-154">'
                 'Nonoperative source material.</section></main>').encode(),
        FRAG: native("/" + READER.removesuffix("index.html")),
    }
    roles = {READER: ("reader", [{"id": ID1, "status": "active", "fragment": "current-statute-body", "sourceSha256": PIN}]),
             NOTICE: ("regular-notice", [{"id": ID2, "status": "repealed", "fragment": "notice-" + ID2, "sourceSha256": PIN}]),
             FRAG: ("index", [])}
    policy = {"schema": gate.SCHEMA, "releaseEligible": False, "edition": "PL 119-154", "members":
              {path: {"role": roles[path][0], "owners": roles[path][1], "sha256": gate.gate.sha256(value)}
               for path, value in files.items()}}
    return files, policy


def repinned(files, expected, path, changed):
    if changed == files[path]:
        raise ValueError("semantic mutation did not hit")
    revised = copy.deepcopy(expected)
    revised["members"][path]["sha256"] = gate.gate.sha256(changed)
    return archive({**files, path: changed}), revised


def nonzero_padding(raw):
    changed = bytearray(raw)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as t:
        member = next(m for m in t if m.size % 512)
    changed[member.offset_data + member.size] = 1
    return bytes(changed)


class CompositionTests(unittest.TestCase):
    def test_exact_role_and_search(self):
        files, expected = site()
        self.assertEqual(gate.verify(archive(files), expected)["nativeUrls"], 1)

    def test_repinned_same_owner_body_semantics(self):
        files, expected = site()
        marker = b'<div id="current-statute-body"'
        for replacement in (b'<div hidden id="current-statute-body"', b'<div style="display:none" id="current-statute-body"',
                            b'</article>'+marker, b'<div id="current-statute-body"></div>'+marker):
            changed = files[READER].replace(marker, replacement, 1)
            payload, policy = repinned(files, expected, READER, changed)
            with self.assertRaisesRegex(ValueError, "invalid visible statutory body boundary"):
                gate.verify(payload, policy)

    def test_semantic_archive_and_role_mutants(self):
        files, expected = site()
        cases = (
            (archive({**files, NOTICE: files[NOTICE].replace(b'data-publisher-id="', b'data-publisher-id="x')}), "same-count owner"),
            (archive({**files, NOTICE: files[NOTICE].replace(b'<main>', b'<main hidden>')}), "hidden typed owner"),
            (archive({**files, NOTICE: files[NOTICE].replace(b'<main>', b'<main data-pagefind-body>')}), "native search lane"),
            (archive({**files, FRAG: native("/" + NOTICE.removesuffix("index.html"))}), "native fragment URL"),
            (nonzero_padding(archive(files)), "nonzero TAR member padding"),
            (archive({(k if k != NOTICE else "browse/title-27/chapter-1/index.html"): v for k, v in files.items()}), "physical path"),
        )
        for payload, reason in cases:
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(ValueError, reason):
                    gate.verify(payload, expected)


def exact_archive_test(path, policy):
    """Optional audit of actual bytes only; not invoked by ordinary unit tests."""
    payload = Path(path).read_bytes()
    expected = gate.strict_json(Path(policy).read_bytes())
    files = gate.read_ustar(payload, expected["members"])
    group = next(k for k, r in expected["members"].items() if r["role"] == "regular-notice")
    apx = next(k for k, r in expected["members"].items() if r["role"] == "appendix-notice")
    original_id = expected["members"][group]["owners"][0]["id"].encode()
    fragments = sorted(k for k in files if gate.FRAGMENT.fullmatch(k))
    wrong_search = native("/" + apx.removesuffix("index.html"))
    mutations = [
        (archive({**files, group: files[group].replace(original_id, b"id00000000-0000-0000-0000-000000000000")}), "same-count owner"),
        (archive({**files, group: files[group].replace(b'<main ', b'<main style="display:none" ', 1)}), "hidden typed owner"),
        (archive({**files, apx: files[apx].replace(b'data-pagefind-ignore="all"', b'data-pagefind-body=""')}), "appendix document role"),
        (archive({**files, fragments[0]: wrong_search}), "native fragment URL"),
        (archive({**files, fragments[0]: files[fragments[1]]}), "native fragment URL"),
        (nonzero_padding(payload), "nonzero TAR member padding"),
        (archive({(k if k != group else "browse/title-27/chapter-1/index.html"): v for k, v in files.items()}), "physical path"),
    ]
    checked = gate.verify(payload, expected)
    for candidate, reason in mutations:
        if candidate == payload:
            raise ValueError("actual mutation did not change payload")
        try:
            gate.verify(candidate, expected)
        except ValueError as exc:
            if reason not in str(exc):
                raise
        else:
            raise ValueError(f"actual mutation admitted: {reason}")
    reader = next(k for k, row in expected["members"].items() if row["role"] == "reader")
    probes = [
        (reader, files[reader].replace(b'<div id="current-statute-body"', b'<div hidden id="current-statute-body"', 1), "invalid visible statutory body boundary"),
        (apx, files[apx].replace(b'data-edition="pl-119-154"', b'data-edition="pl-119-142"', 1), "wrong appendix document role"),
        (apx, files[apx].replace(b'id99cb630b-f24e-11f1-841c-9e54cabf3cf6', b'id00000000-0000-0000-0000-000000000000', 1), "wrong appendix document role"),
        (apx, files[apx].replace(b'<ul>', b'<ol>', 1).replace(b'</ul>', b'</ol>', 1), "wrong appendix list ancestry"),
    ]
    for name, mutation, reason in probes:
        candidate, policy = repinned(files, expected, name, mutation)
        try:
            gate.verify(candidate, policy)
        except ValueError as exc:
            if reason not in str(exc):
                raise
        else:
            raise ValueError(f"repinned actual semantic mutation admitted: {reason}")
    print(json.dumps({**checked, "actualMutantsRejected": len(mutations) + len(probes), "optimized": not __debug__}, sort_keys=True))


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--exact-archive":
        exact_archive_test(*sys.argv[2:])
    else:
        unittest.main()
