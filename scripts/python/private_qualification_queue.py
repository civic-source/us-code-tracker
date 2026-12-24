"""Report-only next-stage work from maintained independent coverage and receipt index."""
from collections import Counter

import release_coverage as coverage
import private_stage_receipt_index as index
from release_checkpoint import edition as checkpoint_edition

QUEUE_SCHEMA = "usct.private-qualification-work-queue/v1"
# These labels describe work, not aliases for independently verified stages.
OWNER_ORDER = ("identity", "operative", "credit", "notes", "route", "dom", "search", "archive", "live")
INDEXED = {"acquisition", "census", "operative", "credit", "notes", "dom", "archive"}
TOTAL_RECEIPT_CAP = 32 * 1024**2


def need(ok):
    if not ok:
        raise ValueError("private-qualification-queue-held")


def queue_edition(value):
    """Accept the retained V2 checkpoint spelling; preserve the old digest spelling."""
    if type(value) is dict and type(value.get("release")) is str and value["release"].startswith("pl-"):
        result = checkpoint_edition(value)
        through = int(value["release"].split("-")[2])
        exclusions = [int(x) for x in value["exclusions"]]
        need(exclusions == sorted(set(exclusions)) and all(x < through for x in exclusions))
        return result
    return coverage._online_edition(value)


def next_stage(row):
    if row["acquisition"] == "not-required":
        return None, "reserved"
    if row["acquisition"] != "verified":
        return "acquisition", row["acquisition"]
    if row["census"] not in ("verified", coverage.DIGEST_CENSUS):
        return "census", row["census"]
    if row["census"] == coverage.DIGEST_CENSUS:
        return "owner-rows", "digest-only"
    if row["ownerCount"] == 0:
        return None, "notice-census-only"
    rows = row["ownerRows"]
    for phase in OWNER_ORDER:
        counts = Counter(owner["phases"][phase]["state"] for owner in rows)
        if counts["held"] or counts["not-run"]:
            return phase, "held" if counts["held"] else "not-run"
    return None, "member-evidence-complete"


def queue(*, contract_bytes, contract_pin, metadata_bytes, metadata_pin,
          witness_bytes, witness_pin, archive_sha256, recipe_pins, receipts):
    """No IO/claim/reuse. Externally pin exact inputs and receipts; return report only.

    A complete index is not qualification. The reducer alone determines coverage.
    Receipt states advise which evidence to examine, never authorize execution.
    """
    need(coverage.hex64(archive_sha256) and type(recipe_pins) is dict and
         recipe_pins.keys()<=INDEXED and all(coverage.hex64(x) for x in recipe_pins.values()) and
         type(receipts) is list and len(receipts)<=256*len(INDEXED))
    report = coverage.reduce(contract_bytes,contract_pin,metadata_bytes,metadata_pin,witness_bytes,witness_pin)
    contract = coverage.load(contract_bytes,contract_pin)
    slots = coverage.slots_table(contract["slots"])
    members = {v["member"]:k for k,v in slots.items() if v["member"] is not None}
    edition = queue_edition(contract["edition"])
    found, manifest, total = {}, [], 0
    for receipt in receipts:
        need(type(receipt) is dict and receipt.keys()=={"index_raw","index_sha256","scope_raw","scope_sha256","artifacts"})
        a=receipt["artifacts"]
        need(type(a) is dict and all(type(x) is bytes for x in a.values()))
        total += sum(map(len,a.values()))
        need(total<=TOTAL_RECEIPT_CAP)
        s=index.scope(receipt["scope_raw"],receipt["scope_sha256"])
        need(s["member"] in members and s["stage"] in recipe_pins)
        key=(members[s["member"]],s["stage"])
        need(key not in found)
        index.import_index(**receipt)
        state = s["observationState"] if (s["edition"],s["archiveSha256"],s["recipeSha256"])==(
            edition,archive_sha256,recipe_pins[s["stage"]]) else "stale"
        found[key]=(state,receipt["index_sha256"])
        manifest.append(dict(slot=key[0],stage=key[1],indexSha256=receipt["index_sha256"],scopeSha256=receipt["scope_sha256"]))
    out=[]
    for row in report["members"]:
        stage,state=next_stage(row)
        receipt_state,receipt_pin=found.get((row["slot"],stage),("unindexed",None))
        out.append(dict(slot=row["slot"],member=slots[row["slot"]]["member"],
                        acquisition=row["acquisition"],census=row["census"],ownerCount=row["ownerCount"],
                        nextStage=stage,coverageState=state,receiptState=receipt_state if stage else None,
                        receiptSha256=receipt_pin,
                        nextAction=("review-complete-receipt" if receipt_state=="complete" else
                                    "review-stale-receipt" if receipt_state=="stale" else
                                    "review-held-attempt" if receipt_state=="held" or state=="held" else
                                    "evidence-needed") if stage else None))
    return dict(schema=QUEUE_SCHEMA,contractSha256=contract_pin,metadataSha256=metadata_pin,witnessSha256=witness_pin,
                archiveSha256=archive_sha256,recipePins=dict(sorted(recipe_pins.items())),
                receiptManifest=sorted(manifest,key=lambda r:(r["slot"],r["stage"])),edition=report["edition"],displayedSlots=report["displayedSlots"],
                requiredMembers=report["requiredMembers"],reservedSlots=report["reservedSlots"],
                methods=report["methods"],nationalOwnerDenominator=report["nationalOwnerDenominator"],
                knownOwnerLowerBound=report["knownOwnerLowerBound"],rows=out,
                candidateOnly=True,executionAuthorized=False,claimIssued=False,releaseAuthority=False)
