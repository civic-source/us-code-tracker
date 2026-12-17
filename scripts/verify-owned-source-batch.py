#!/usr/bin/env python3
"""Verify externally pinned dry source receipts; never run workers or grant publication.

Run with --plan-sha256 obtained independently; pass {"plan":..., "receipts":[...]}
on stdin as compact ASCII JSON, sorted keys, no terminal newline. The plan lists
expected members in increasing title order with census and projected owner/model
digests. Receipts carry identical member facts in separate dry-only envelopes.
This checks equality to an accepted plan, not worker execution, authority of the
issuer, lawful text, or route/render/release eligibility. It verifies unique member
commitments and disjoint projected owner IDs, not disjoint full-census owner sets.
Never derive the expected
pin from the batch being verified.
"""
import argparse
import hashlib
import json
import re
import sys

LIMIT = 256 * 1024
PROFILE = "usct.operative-dated-credit-dry/v1"
SCHEMA = "usct.owned-source-batch/v1"
MEMBER_DIGESTS = ("sourceSha256", "inventorySha256", "orderedCensusSha256")
SHA256 = re.compile(r"[a-f0-9]{64}")
PUBLISHER = re.compile(r"id[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


class Refused(ValueError):
    pass


def need(ok, message):
    if not ok:
        raise Refused(message)


def wire(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True,
                      allow_nan=False).encode("ascii")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def shape(obj, fields):
    return type(obj) is dict and obj.keys() == set(fields.split())


def is_sha(value):
    return type(value) is str and SHA256.fullmatch(value) is not None


def valid_member(row):
    need(shape(row, "title sourceSha256 inventorySha256 orderedCensusSha256 ownerCount placementHeld projected"),
         "invalid member receipt fields")
    need(type(row["title"]) is int and 1 <= row["title"] <= 54, "invalid member title")
    for key in MEMBER_DIGESTS:
        need(is_sha(row[key]), "invalid member digest")
    n, held, projected = row["ownerCount"], row["placementHeld"], row["projected"]
    need(type(n) is int and 1 <= n <= 32768 and type(held) is int and 0 <= held <= n,
         "invalid member census totals")
    need(type(projected) is dict and 1 <= len(projected) <= min(128, n-held),
         "invalid projected owner set")
    for owner, digest in projected.items():
        need(PUBLISHER.fullmatch(owner) is not None and is_sha(digest), "invalid projected owner")


def validate(raw, pin):
    need(0 < len(raw) <= LIMIT, "bounded receipt input required")
    bundle = json.loads(raw)
    # Canonical byte equality also rejects duplicate keys and alternate numeric/string encodings.
    need(wire(bundle) == raw, "noncanonical or duplicate-key receipt JSON")
    need(shape(bundle, "plan receipts"), "invalid batch envelope")
    plan, receipts = bundle["plan"], bundle["receipts"]
    need(is_sha(pin) and sha(wire(plan)) == pin, "independent plan digest mismatch")
    need(shape(plan, "schema profile edition expected") and plan["schema"] == SCHEMA and plan["profile"] == PROFILE,
         "unapproved receipt profile")
    edition = plan["edition"]
    need(type(edition) is str and re.fullmatch(r"PL [1-9][0-9]{0,2}-[1-9][0-9]{0,3}", edition),
         "invalid edition")
    expected = plan["expected"]
    need(type(expected) is list and type(receipts) is list and 1 <= len(expected) == len(receipts) <= 16,
         "incomplete or unapproved receipt roster")
    title = 0
    owners = set()
    commitments = {key: set() for key in MEMBER_DIGESTS}
    for want, receipt in zip(expected, receipts, strict=True):
        valid_member(want)
        need(want["title"] > title, "duplicate or unordered member identity")
        title = want["title"]
        for key, seen in commitments.items():
            need(want[key] not in seen, "duplicate member commitment")
            seen.add(want[key])
        projected = want["projected"].keys()
        need(owners.isdisjoint(projected), "projected owner appears in multiple members")
        owners.update(projected)
        need(shape(receipt, "edition profile privateDryOnly releaseEligible member")
             and receipt["edition"] == edition and receipt["profile"] == PROFILE
             and receipt["privateDryOnly"] is True and receipt["releaseEligible"] is False,
             "invalid dry-only receipt envelope")
        valid_member(receipt["member"])
        need(receipt["member"] == want, "member receipt differs from the independent plan")
    return {
        "schema": SCHEMA,
        "profile": PROFILE,
        "edition": edition,
        "planSha256": pin,
        "members": len(expected),
        "identityOwners": sum(row["ownerCount"] for row in expected),
        "projectedOwners": len(owners),
        "placementHeld": sum(row["placementHeld"] for row in expected),
        "privateDryOnly": True,
        "releaseEligible": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan-sha256", required=True, help="independently trusted canonical plan SHA-256")
    args = parser.parse_args()
    try:
        result = validate(sys.stdin.buffer.read(LIMIT + 1), args.plan_sha256)
    except Refused as ex:
        print(f"Refused: {ex}", file=sys.stderr)
        return 1
    except (ValueError, RecursionError, UnicodeError):
        print("Refused: invalid receipt JSON", file=sys.stderr)
        return 1
    sys.stdout.buffer.write(wire(result) + b"\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
