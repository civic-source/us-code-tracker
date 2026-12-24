"""Pure, private, T7 unissued admission worksheet for the existing owned supervisor.

No filesystem/registry/source access, claim, process, or execution authority.
This is the preflight control join only. The actual owned supervisor must
independently verify and bind all external pins and consume its existing
nonrepeat scope before any child source access. No production entry imports it
until separately reviewed exact signed integration; unissued controls can
never be passed as an actual runner approval.
"""
import hashlib
import json
import re

ARCHIVE_SHA = "8f51ac316a793c2a532ade2bbd9895cbe85e3fee2c53154c0000cac516ffa91a"
ARCHIVE_BYTES = 108778152
EDITION = "PL 119-162not155"
MEMBER = "usc07.xml"
MEMBER_BYTES = 28769323
MEMBER_CRC = "e2bf3ac4"
MEMBER_SHA = "ee82739d32fa613b0702c9a4e60e4b577448fe7d2972726d3bfb276d5416c57e"
LISTING_SHA = "6cc6d80c59e37e2dc063f063a4021d7c497ace71fe99659cee57876767480145"
ROSTER_PIN = "adeb2f2339aaa0dc56b86f478651078ce1acec0002072f6d0af11f6a648f9009"
PURPOSE = "private-compact-report-only/v1"
PROFILE = "sharded-title-compact-html/v3"
HEX = re.compile(r"[0-9a-f]{64}")
GIT = re.compile(r"[0-9a-f]{40}")

def need(value):
    if not value:
        raise ValueError("private compact T7 admission held")

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def wire(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")

def exact(value, keys):
    need(type(value) is dict and set(value) == set(keys.split()))

def pin(value, cap):
    exact(value, "byteLength sha256")
    need(type(value["byteLength"]) is int and 0 < value["byteLength"] <= cap
         and type(value["sha256"]) is str and HEX.fullmatch(value["sha256"]))

def held(raw, expected, cap):
    pin(expected, cap)
    need(type(raw) is bytes and len(raw) == expected["byteLength"] and sha(raw) == expected["sha256"])
    value = json.loads(raw)
    need(wire(value) == raw)
    return value

def scope_key(recipe_sha, accepted_ref):
    """Same stable canonical sorted-LF key domain as existing owned audit
    supervisor. No path, generation time, review hash or nonce contributes.
    """
    need(type(recipe_sha) is str and HEX.fullmatch(recipe_sha)
         and type(accepted_ref) is str and GIT.fullmatch(accepted_ref))
    return sha(wire(dict(purpose=PURPOSE, archiveSha256=ARCHIVE_SHA, member=MEMBER,
                         memberSha256=MEMBER_SHA, recipeSha256=recipe_sha, acceptedRef=accepted_ref)))

def validate_unissued(control_raw, control_pin, inventory_raw, expected_inventory_pin,
                      independent_review_raw, independent_review_pin):
    """Compare detached independently supplied pins, not data from the child.

    external.* are expected immutable scope commitments, not claims that the
    current runtime/registry/accepted tree was verified here. Existing owned
    supervisor must verify these against actual evidence and current state.
    """
    c = held(control_raw, control_pin, 32768)
    exact(c, "schema state purpose profile source external review scopeKey candidateOnly actualReadAuthorized releaseAuthority")
    need(c["schema"] == "usct.private-compact-t7-admission-worksheet/v1"
         and c["state"] == "unissued" and c["purpose"] == PURPOSE and c["profile"] == PROFILE
         and c["candidateOnly"] is True and c["actualReadAuthorized"] is False and c["releaseAuthority"] is False)
    source = c["source"]
    exact(source, "title edition archiveSha256 archiveBytes member memberBytes memberCrc32 memberSha256 rosterSha256 inventory")
    expected_source = dict(title="7", edition=EDITION, archiveSha256=ARCHIVE_SHA, archiveBytes=ARCHIVE_BYTES,
                           member=MEMBER, memberBytes=MEMBER_BYTES, memberCrc32=MEMBER_CRC, memberSha256=MEMBER_SHA,
                           rosterSha256=ROSTER_PIN, inventory=expected_inventory_pin)
    need(wire(source) == wire(expected_source))
    inv = held(inventory_raw, expected_inventory_pin, 8192)
    need(wire(inv) == wire(dict(schemaVersion="usct.retained-source-inventory/v2", title="7", releaseLabel=EDITION,
        archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip", sha256=ARCHIVE_SHA, byteLength=ARCHIVE_BYTES),
        member=dict(name=MEMBER, sha256=MEMBER_SHA, byteLength=MEMBER_BYTES),
        listing=dict(url="https://uscode.house.gov/download.html", sha256=LISTING_SHA, byteLength=42898),
        selection=dict(archiveEntries=58, memberCrc32=MEMBER_CRC))))
    ext = c["external"]
    exact(ext, "signedCommit signedTree recipeSha256 runtimeManifestSha256 custodySha256 registrySnapshotSha256 restrictionSha256 acceptedRef acceptedTree acceptedPathsSha256 priorEvidenceSha256 archiveStamp generatedAt")
    for key in ("signedCommit", "signedTree", "acceptedRef", "acceptedTree"):
        need(type(ext[key]) is str and GIT.fullmatch(ext[key]))
    for key in ("recipeSha256", "runtimeManifestSha256", "custodySha256", "registrySnapshotSha256", "restrictionSha256", "acceptedPathsSha256", "priorEvidenceSha256"):
        need(type(ext[key]) is str and HEX.fullmatch(ext[key]))
    need(type(ext["archiveStamp"]) is list and len(ext["archiveStamp"]) == 9
         and all(type(x) is str and re.fullmatch(r"(?:0|[1-9][0-9]{0,23})", x) for x in ext["archiveStamp"])
         and ext["archiveStamp"][6] == str(ARCHIVE_BYTES)
         and type(ext["generatedAt"]) is str and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", ext["generatedAt"]))
    need(c["scopeKey"] == scope_key(ext["recipeSha256"], ext["acceptedRef"]))
    review = held(independent_review_raw, independent_review_pin, 32768)
    need(wire(c["review"]) == wire(independent_review_pin))
    exact(review, "schema state scopeKey source external candidateOnly actualReadAuthorized releaseAuthority")
    need(review["schema"] == "usct.private-compact-t7-admission-review-worksheet/v1"
         and review["state"] == "unissued" and review["scopeKey"] == c["scopeKey"]
         and wire(review["source"]) == wire(source) and wire(review["external"]) == wire(ext)
         and review["candidateOnly"] is True and review["actualReadAuthorized"] is False and review["releaseAuthority"] is False)
    return dict(schema="usct.private-compact-t7-admission-plan/v1", state="unissued", scopeKey=c["scopeKey"],
                controlSha256=sha(control_raw), reviewSha256=sha(independent_review_raw), inventorySha256=sha(inventory_raw),
                candidateOnly=True, actualReadAuthorized=False, releaseAuthority=False)

def actual_entry(*_args, **_kwargs):
    """Hard-disabled: no unissued worksheet is an executable control."""
    raise ValueError("private compact T7 actual admission not issued")
