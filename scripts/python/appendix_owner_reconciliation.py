"""Reconcile a validated independent appendix inventory and private producer outcomes.

No file, Git, network, route, or publication operations. The caller must separately
validate the expected manifest and authenticate independently pinned manifest and
producer/artifact bytes. Use strict JSON decoding (reject duplicate keys) and cap
aggregate input bytes before decoding; BODY_LIMIT only bounds one staged body.
"""
from hashlib import sha256
import json
import re

SCHEMA = "usct.appendix-expected-owner-inventory/v1"
OUTCOMES = "usct.appendix-producer-outcomes/v1"
OWNER = ("publisherId", "role", "locator", "identifier", "declaredStatus")
CONTEXT = ("edition", "member", "memberSha256")
BODY_LIMIT = 8 * 1024 * 1024
HEX = re.compile(r"[0-9a-f]{64}")
MEMBERS = {"usc05A.xml": "5a", "usc11a.xml": "11a", "usc18a.xml": "18a",
           "usc28a.xml": "28a", "usc50A.xml": "50a"}
NOTICE_MEMBER = "usc50A.xml"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return sha256(data).hexdigest()


def canonical(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode()


def digest(value):
    return isinstance(value, str) and HEX.fullmatch(value) is not None


def strings(row, names):
    return all(isinstance(row.get(key), str) and row[key] for key in names)


def add_unique(lookup, key, value, error):
    require(key not in lookup, error)
    lookup[key] = value


def reconcile(expected, outcomes):
    require(expected.get("schema") == SCHEMA and expected.get("candidateOnly") is True
            and expected.get("releaseEligible") is False, "Expected nonpublishing inventory required")
    edition = expected.get("edition")
    archive = expected.get("sourceArchiveSha256")
    require(isinstance(edition, str) and edition and digest(archive), "Expected edition or archive malformed")
    require(outcomes.get("schema") == OUTCOMES and outcomes.get("edition") == edition
            and outcomes.get("sourceArchiveSha256") == archive, "Producer edition or archive mismatch")
    require(type(expected.get("documents")) is list and type(outcomes.get("owners")) is list
            and type(outcomes.get("notices")) is list, "Expected member and outcome lists")
    required, notices, members = {}, {}, {}
    for doc in expected["documents"]:
        require(strings(doc, ("member", "title")) and digest(doc.get("memberSha256")), "Malformed expected member")
        member = doc["member"]
        require(MEMBERS.get(member) == doc["title"], "Wrong appendix member/title pair")
        require(type(doc.get("owners")) is list, "Invalid expected owner list")
        context = {"edition": edition, "member": member, "memberSha256": doc["memberSha256"]}
        add_unique(members, member, context, "Duplicate expected member")
        if member == NOTICE_MEMBER:
            notice = doc.get("notice")
            require(not doc["owners"] and type(notice) is dict
                    and set(notice) == {"role", "locator", "displayLabel", "heading", "paragraphs"}
                    and notice["role"] == "document-notice" and strings(notice, ("locator", "displayLabel", "heading"))
                    and type(notice["paragraphs"]) is list and notice["paragraphs"]
                    and all(isinstance(line, str) and line.strip() for line in notice["paragraphs"]),
                    "Title 50A requires one separate canonical notice and no owners")
            notices[member] = {**context, "notice": notice}
        else:
            require("notice" not in doc, "Unexpected document notice outside Title 50A")
        for row in doc["owners"]:
            require(strings(row, ("publisherId", "role", "locator")), "Malformed expected owner")
            add_unique(required, (member, row["publisherId"]), {**context, **{k: row[k] for k in OWNER}},
                       "Duplicate expected owner")
    require(set(members) == set(MEMBERS), "Missing official appendix member in expected inventory")
    require(expected.get("expectedOwnerCount") == len(required), "Expected owner count disagrees")
    count = {"staged": 0, "held": 0}
    checked = []
    seen = set()
    for row in outcomes["owners"]:
        require(type(row) is dict and strings(row, ("member", "publisherId")), "Malformed producer outcome")
        key = (row["member"], row["publisherId"])
        require(key in required and key not in seen, "Extra or duplicate producer owner")
        seen.add(key)
        binding = required[key]
        require(all(k in row and row[k] == v for k, v in binding.items()), "Producer owner identity mismatch")
        state = row.get("state")
        if state == "staged":
            require(set(row) == set(binding) | {"state", "body", "bodySha256"}, "Unexpected staged owner fields")
            body = row["body"]
            require(isinstance(body, str) and body and len(body) <= BODY_LIMIT and digest(row["bodySha256"]),
                    "Malformed staged body")
            raw = body.encode("utf-8")
            require(len(raw) <= BODY_LIMIT and sha(raw) == row["bodySha256"], "Staged body digest mismatch")
            checked.append({**binding, "state": state, "bodySha256": row["bodySha256"], "bodyBytes": len(raw)})
        elif state == "held":
            require(set(row) == set(binding) | {"state", "reason"} and isinstance(row["reason"], str)
                    and bool(row["reason"].strip()) and len(row["reason"]) <= 1000,
                    "Held owner must carry only an explicit reason")
            checked.append({**binding, "state": state, "reason": row["reason"]})
        else:
            raise ValueError("Owner has no terminal outcome")
        count[state] += 1
    require(seen == set(required), "Missing producer owner")
    done_notices = {}
    for row in outcomes["notices"]:
        require(type(row) is dict and strings(row, ("member",)), "Malformed producer notice")
        want = notices.get(row["member"])
        require(want is not None and row == want, "Missing, extra, or changed document notice content")
        add_unique(done_notices, row["member"], {
            **members[row["member"]], "noticeSha256": sha(canonical(row["notice"])),
        }, "Duplicate document notice")
    require(set(done_notices) == set(notices), "Missing producer document notice")
    return {
        "schema": "usct.appendix-owner-reconciliation/v1", "edition": edition,
        "sourceArchiveSha256": archive, "expectedInventorySha256": sha(canonical(expected)),
        "candidateOnly": True, "releaseEligible": False, "bodyFormat": "utf-8",
        "ownerCounts": count, "documentNoticeCount": len(done_notices),
        "owners": sorted(checked, key=lambda row: (row["member"], row["publisherId"])),
        "notices": [done_notices[k] for k in sorted(done_notices)],
    }
