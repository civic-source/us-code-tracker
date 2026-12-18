"""Bounded private comparison of independently authenticated publisher ZIP catalogues."""
from hashlib import sha256
import json
import re

LIMIT = 32 * 1024
MAX_ROWS = 128
MAX_MEMBER = 128 * 1024 * 1024
MAX_ARCHIVE = 256 * 1024 * 1024
SHA = r"[0-9a-f]{64}"
CRC = r"[0-9a-f]{8}"
NAME = r"usc[0-9]{2}(?:[aA])?\.xml"


def need(ok):
    if not ok:
        raise ValueError("publisher catalogue refused")


def wire(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def release(value):
    need(type(value) is dict and set(value) == {"congress", "law", "except", "slug"})
    c, law, skipped = (value[k] for k in ("congress", "law", "except"))
    need(type(c) is int and 1 <= c <= 999 and type(law) is int and 1 <= law <= 99999)
    need(type(skipped) is list and len(skipped) <= 16 and
         all(type(n) is int and 0 < n < law for n in skipped) and sorted(set(skipped)) == skipped)
    key = f"{c}-{law}" + ("not" + "and".join(map(str, skipped)) if skipped else "")
    need(value["slug"] == key)
    return value


def catalogue(raw, pin):
    need(type(raw) is bytes and 0 < len(raw) <= LIMIT and re.fullmatch(SHA, pin["manifestSha256"]) and
         sha256(raw).hexdigest() == pin["manifestSha256"])
    data = json.loads(raw)
    need(type(data) is dict and set(data) == {"schema", "edition", "archiveBytes", "archiveSha256", "members"} and
         data["schema"] == "usct.publisher-member-catalogue/v1" and wire(data) == raw)
    need(release(data["edition"]) == release(pin["edition"]) and
         type(data["archiveBytes"]) is int and 0 < data["archiveBytes"] <= MAX_ARCHIVE and
         data["archiveBytes"] == pin["archiveBytes"] and data["archiveSha256"] == pin["archiveSha256"] and
         isinstance(data["archiveSha256"], str) and re.fullmatch(SHA, data["archiveSha256"]))
    rows = data["members"]
    need(type(rows) is list and 0 < len(rows) <= MAX_ROWS)
    observed = {}
    canonical_names = set()
    for row in rows:
        need(type(row) is dict and set(row) == {"name", "role", "bytes", "crc32", "sha256"})
        name = row["name"]
        need(type(name) is str and re.fullmatch(NAME, name) and name.casefold() not in canonical_names)
        canonical_names.add(name.casefold())
        role = "appendix" if name[-5:-4].lower() == "a" else "regular"
        need(row["role"] == role and pin["memberRoles"].get(name) == role and
             type(row["bytes"]) is int and 0 < row["bytes"] <= MAX_MEMBER and
             type(row["crc32"]) is str and re.fullmatch(CRC, row["crc32"]) and
             type(row["sha256"]) is str and re.fullmatch(SHA, row["sha256"]))
        observed[name] = row
    need(set(observed) == set(pin["memberRoles"]))
    return data, observed


def compare_pinned_member_catalogues(old_raw, new_raw, *, old_policy, new_policy):
    """Compare external first-party acquisition receipts; this does not measure or authenticate a ZIP."""
    old, left = catalogue(old_raw, old_policy)
    new, right = catalogue(new_raw, new_policy)
    a, b = old["edition"], new["edition"]
    need((a["congress"], a["law"]) < (b["congress"], b["law"]) and
         old["archiveSha256"] != new["archiveSha256"])
    aliases = {name.casefold(): name for name in right}
    case_holds = [{"previous": name, "successor": aliases[name.casefold()]}
                  for name in sorted(left) if name not in right and name.casefold() in aliases]
    rows = []
    for name in sorted(set(left)|set(right)):
        x, y = left.get(name), right.get(name)
        rows.append({"name":name,"previous":x,"successor":y,"state":
                     "added" if x is None else "removed" if y is None else "identical" if x==y else "changed"})
    def authority(data, policy):
        return {k:data[k] for k in ("edition","archiveBytes","archiveSha256")} | {"manifestSha256":policy["manifestSha256"]}
    return {"schema":"usct.publisher-member-diff/v1","candidateOnly":True,"releaseEligible":False,
            "previous":authority(old,old_policy),"successor":authority(new,new_policy),"members":rows,
            "caseDispositionHolds":case_holds}
