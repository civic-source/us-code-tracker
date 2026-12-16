"""Offline tests of the dormant private catalog admission profile."""
import gzip
import importlib.util
import json
from pathlib import Path
import sys
import unittest

_FILE = Path(__file__).resolve().parents[1] / "verify-private-repealed-catalog.py"
_spec = importlib.util.spec_from_file_location("private_catalog", _FILE)
catalog = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(catalog)
H = catalog.H
PATH = "private-reader/pl-119-154/catalog-fixture/index.html"
UID = "id12345678-1234-1234-1234-123456789abc"
CHAPTER_ID = "id22345678-1234-1234-1234-123456789abc"
SOURCE = "b" * 64


def encoded(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()


def pack(path, member):
    raw = catalog.device_octal_header(path, len(member)) + member
    raw += bytes((-len(raw)) % 512 + 1024)
    return raw + bytes((-len(raw)) % 10240)


def attach(policy, path, member):
    """Change transport pins only; independent role and owner data remain intact."""
    obj = json.loads(encoded(policy))
    raw = pack(path, member)
    obj["archiveSha256"] = H(raw)
    obj["members"][path].update(sha256=H(member), bytes=len(member))
    policy_bytes = encoded(obj)
    return raw, policy_bytes, H(policy_bytes)


def fixture():
    chapter = "/us/usc/t1/ch2"
    fragment = "notice-" + UID
    markup = (
        '<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">'
        f'<title>Catalog</title><link rel="canonical" href="https://candidate.invalid/{PATH.removesuffix("index.html")}">'
        f'</head><body><main data-pagefind-ignore="all" data-chapter="{chapter}" data-chapter-id="{CHAPTER_ID}">'
        f'<h1>Notices</h1><nav aria-label="Notices"><ul><li><a href="#{fragment}">§§1 to 2</a></li></ul></nav>'
        f'<section id="{fragment}" data-publisher-id="{UID}" data-role="grouped-notice" '
        f'aria-labelledby="notice-heading-{UID}" data-source-identifier="/us/usc/t1/s1...2" '
        f'data-source-member-sha256="{SOURCE}" data-edition="PL 119-154" data-status="repealed" '
        f'data-disposition="range" data-members=\'["1","2"]\'><h2 id="notice-heading-{UID}">Repealed</h2>'
        '</section></main></body></html>'
    ).encode()
    row = dict(chapter=chapter, chapterId=CHAPTER_ID, sourceSha256=SOURCE, count=1, excluded=[],
               owners=[dict(id=UID, fragment=fragment, status="repealed", identifier="/us/usc/t1/s1...2",
                            kind="range", members=["1", "2"])])
    policy = dict(schema=catalog.SCHEMA, role=catalog.ROLE, ustarProfile=catalog.PROFILE,
                  releaseEligible=False, edition="PL 119-154", members={PATH: row})
    return markup, policy


class CatalogTests(unittest.TestCase):
    def test_scoped_positive_and_budgets(self):
        m, p = fixture()
        raw, witness, seal = attach(p, PATH, m)
        self.assertEqual(catalog.validate(raw, witness, seal)["owners"], 1)
        with self.assertRaisesRegex(ValueError, "untrusted"):
            catalog.validate(raw, witness, "0" * 64)
        with self.assertRaisesRegex(ValueError, "archive byte budget"):
            catalog.validate(bytes(catalog.CAP+1), b"{", "0" * 64)
        with self.assertRaisesRegex(ValueError, "policy byte budget"):
            catalog.validate(raw, bytes(catalog.CAP+1), "0" * 64)
        p["members"][PATH]["count"] = 65
        with self.assertRaisesRegex(ValueError, "group cardinality"):
            catalog.validate(*attach(p, PATH, b"<invalid markup"))

    def test_repinned_browser_effect_and_ownership_rejected(self):
        m, p = fixture()
        vectors = (
            (b'<section ', b'<section popover="manual" ', "unapproved element attributes"),
            (b'<meta charset="utf-8">', b'<meta charset="utf-8" http-equiv="refresh" content="60;url=/elsewhere">', "unapproved element attributes"),
            (b'<a href=', b'<a ping="/unreviewed" href=', "unapproved element attributes"),
            (b'<section ', b'<section hidden ', "hidden, operative or search"),
            (b'<section ', b'<section data-pagefind-body ', "hidden, operative or search"),
            (b'<section ', b'<section/> <section ', "nonvoid self-close"),
            (b'/main>', b'/body>', "unbalanced"),
        )
        for old, new, reason in vectors:
            mutant = m.replace(old, new, 1)
            with self.subTest(reason=reason):
                self.assertNotEqual(mutant, m)
                with self.assertRaisesRegex(ValueError, reason):
                    catalog.validate(*attach(p, PATH, mutant))

    def test_transport_profile_does_not_accept_v1_empty_devices(self):
        m, p = fixture()
        raw, witness, _ = attach(p, PATH, m)
        replacement = bytearray(raw)
        replacement[329:345] = bytes(16)
        replacement[148:156] = b" " * 8
        replacement[148:156] = f"{sum(replacement[:512]):06o}".encode() + b"\0 "
        p = json.loads(witness)
        p["archiveSha256"] = H(replacement)
        witness = encoded(p)
        with self.assertRaisesRegex(ValueError, "unexpected catalog member header"):
            catalog.validate(bytes(replacement), witness, H(witness))


def actual(archive, policy_path, expected_seal):
    raw = catalog._composition.read_regular(Path(archive), catalog.CAP)
    if archive.endswith(".gz"):
        # This optional local test path is not an archive admission interface.
        with gzip.open(archive) as stream:
            raw = stream.read(catalog.CAP + 1)
    policy = catalog._composition.read_regular(Path(policy_path), catalog.CAP)
    result = catalog.validate(raw, policy, expected_seal)
    expected = json.loads(policy)
    path, = expected["members"]
    member = bytes(catalog.scoped_tar(raw, expected["members"])[path])
    row = expected["members"][path]
    prior = catalog._composition
    for count in (33, 37):
        older = dict(schema=prior.SCHEMA, edition=expected["edition"], releaseEligible=False,
                     members={path: dict(role="regular-notice", sha256=row["sha256"], owners=[
                         {k: o[k] for k in ("id", "status", "fragment")} | {"sourceSha256": row["sourceSha256"]}
                         for o in row["owners"][:count]])})
        try:
            prior.coverage(older)
        except ValueError as exc:
            catalog.need(str(exc) == "wrong owner cardinality", "unexpected v1 diagnostic")
        else:
            raise ValueError("existing v1 admitted expanded catalog")
    reds = (
        (b'<section ', b'<section popover="manual" '),
        (b'<meta charset="utf-8">', b'<meta charset="utf-8" http-equiv="refresh" content="60;url=/elsewhere">'),
        (b'<a href=', b'<a ping="/unreviewed" href='),
    )
    for old, new in reds:
        mutant = member.replace(old, new, 1)
        catalog.need(mutant != member, "actual mutation missed")
        try:
            catalog.validate(*attach(expected, path, mutant))
        except ValueError as exc:
            catalog.need(str(exc) == "unapproved element attributes", "unexpected actual rejection")
        else:
            raise ValueError("repinned actual mutation admitted")
    print(json.dumps({**result, "optimized": not __debug__, "v1Rejected": [33, 37], "actualMutantsRejected": len(reds)}, sort_keys=True))


if __name__ == "__main__":
    if len(sys.argv) == 5 and sys.argv[1] == "--actual":
        actual(*sys.argv[2:])
    else:
        unittest.main()
