"""Private source-free preflight calculations; no launch, no issuer.
Exact T7 and old owned caps only. The reviewed peak bound must come from
independent actual closure evidence; this module cannot establish one.
"""
import json
from private_compact_t7_admission import (
    ARCHIVE_SHA, ARCHIVE_BYTES, EDITION, MEMBER, MEMBER_BYTES, MEMBER_SHA,
    MEMBER_CRC, LISTING_SHA, need, held, sha, wire, exact,
)
from private_compact_owned_supervisor_adapter import terminal_candidate

START=2684354560
RESERVE=2147483648
MIN_MEM_KIB=3500000
WALL_MS=240000
RSS_KIB=1310720
M=1024**2
MAX=16*1024**3

def uint(x, cap):
    return type(x) is int and 0<=x<=cap

def inventory_descriptor(raw, independent_raw_pin):
    """The old worksheet's compact sorted-LF input is not the signed
    normalized descriptor. Both pins stay distinct, one exact known tuple.
    No external custody is proved by this pure comparison.
    """
    parsed=held(raw, independent_raw_pin, 8192)
    expected=dict(schemaVersion="usct.retained-source-inventory/v2", title="7", releaseLabel=EDITION,
        archive=dict(url="https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip",
                     sha256=ARCHIVE_SHA, byteLength=ARCHIVE_BYTES),
        member=dict(name=MEMBER, sha256=MEMBER_SHA, byteLength=MEMBER_BYTES),
        listing=dict(url="https://uscode.house.gov/download.html", sha256=LISTING_SHA, byteLength=42898),
        selection=dict(archiveEntries=58, memberCrc32=MEMBER_CRC))
    need(wire(parsed)==wire(expected))
    # All keys and values in this fixed tuple are ASCII. Construction order
    # matches signed aggregateInventory(), then auditJson() 2-space LF.
    normalized=(json.dumps(expected,indent=2,ensure_ascii=False,allow_nan=False)+"\n").encode("ascii")
    return dict(rawInventorySha256=sha(raw), rawInventoryBytes=len(raw),
                sourceInventorySha256=sha(normalized), sourceInventoryBytes=len(normalized),
                candidateOnly=True, releaseAuthority=False)

def capacity_preview(available_bytes, mem_available_kib, block_bytes,
                     independently_reviewed_peak_additional_bytes=None):
    """Arithmetic only. Peak requires an external reviewed upper envelope
    over *all* simultaneous additional allocations including input, controls,
    retained previous windows, current scratch, metadata, outputs and outer
    postflight, not a past benchmark or per-window lower bound.
    Missing upper envelope always holds. Nothing is an execution grant.
    """
    need(uint(available_bytes,2**63-1) and uint(mem_available_kib,2**63-1)
         and type(block_bytes) is int and 0<block_bytes<=M)
    # Signed producer maximum current-window reservation (100 owners/tables).
    producer=101*2*M+100*256*1024
    member_alloc=((MEMBER_BYTES+block_bytes-1)//block_bytes)*block_bytes
    # A possible max pack window under the maintained guard (not a prediction).
    pack=2*256*M+200*65536+M+block_bytes*208
    floor_ok=available_bytes>=START and mem_available_kib>=MIN_MEM_KIB
    conservative_floor=member_alloc+max(producer,pack)
    bound=independently_reviewed_peak_additional_bytes
    if bound is not None:
        need(uint(bound,MAX) and bound>=conservative_floor)
    enough=floor_ok and bound is not None and bound<=available_bytes-RESERVE
    return dict(startFloorMet=floor_ok, remainingAboveContinuous=max(0,available_bytes-RESERVE),
                memberAllocated=member_alloc, maxProducerWindowReservation=producer,
                maxPackWindowReservation=pack, conservativeWindowFloor=conservative_floor,
                peakEnvelopeSupplied=bound is not None, capacityEnvelopeFits=enough,
                candidateOnly=True, actualReadAuthorized=False, releaseAuthority=False)

def terminal_candidate_at_old_owner_caps(scope_raw,scope_pin,attempt_raw,attempt_pin,
    wait_raw,wait_pin,stdout_raw,stdout_pin,stderr_raw,stderr_pin,index_raw,index_pin):
    """Reuse exact prior reviewed pure producer; enforce old owner limits first.
    True capture, external wait, filesystem and independent V3 postflight remain
    the outer owner's responsibility. No accepted terminal is written here.
    """
    wait=held(wait_raw,wait_pin,4096)
    need(uint(wait.get("elapsedMs"),WALL_MS) and uint(wait.get("peakSampledGroupRssKiB"),RSS_KIB))
    return terminal_candidate(scope_raw,scope_pin,attempt_raw,attempt_pin,wait_raw,wait_pin,
        stdout_raw,stdout_pin,stderr_raw,stderr_pin,index_raw,index_pin)

# Distinct monitored dynamic policy worksheet. No completion guarantee and
# no kernel quota. A higher sampled floor is an early hold alarm, not a proof
# the shared filesystem cannot change between samples.
MARGIN=64*M
SAMPLE_FLOOR=RESERVE+MARGIN
STDOUT_CAP=65536
STDERR_CAP=4096
PHASES=frozenset(("materialize","producer-window","pack-window","witness-window","final-report","outer-postflight"))

def dynamic_start_preview(available_bytes,mem_available_kib,block_bytes,sole_writer_attested):
    need(type(sole_writer_attested) is bool)
    v=capacity_preview(available_bytes,mem_available_kib,block_bytes)
    initial_bound=v["memberAllocated"]+v["maxProducerWindowReservation"]
    start_ok=v["startFloorMet"] and sole_writer_attested and available_bytes>=SAMPLE_FLOOR+initial_bound
    return dict(startCapacityAndExclusiveWriterAttestationMet=start_ok,
                availableBytes=available_bytes,startFloorBytes=START,
                continuousReserveBytes=RESERVE,earlySampleHoldFloorBytes=SAMPLE_FLOOR,
                marginBytes=MARGIN,initialMaterializeAndProducerReservation=initial_bound,
                remainingAfterInitialBoundAndMargin=available_bytes-SAMPLE_FLOOR-initial_bound,
                wallSeconds=WALL_MS//1000,sampledRssKiB=RSS_KIB,
                stdoutBytes=STDOUT_CAP,stderrBytes=STDERR_CAP,
                noCompletionGuarantee=True,hardFilesystemQuota=False,
                candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)

def dynamic_phase_preview(phase,available_bytes,additional_bound):
    """Caller must supply actual signed phase reservation, not an estimate.
    Pure preview adds early-hold margin; current signed phase checks separately
    own raw/physical/logical/count caps. This is not an allocation primitive.
    """
    need(type(phase) is str and phase in PHASES and uint(available_bytes,2**63-1)
         and uint(additional_bound,MAX))
    if phase=="materialize":need(additional_bound>=MEMBER_BYTES)
    return dict(phase=phase,additionalBound=additional_bound,
                phaseCapacityPreviewMet=available_bytes>=SAMPLE_FLOOR+additional_bound,
                continuousReserveBytes=RESERVE,earlySampleHoldFloorBytes=SAMPLE_FLOOR,
                noCompletionGuarantee=True,actualReadAuthorized=False,releaseAuthority=False)

def dynamic_terminal_candidate(scope_raw,scope_pin,attempt_raw,attempt_pin,
    wait_raw,wait_pin,stdout_raw,stdout_pin,stderr_raw,stderr_pin,index_raw,index_pin,
    *,final_available_bytes,sole_writer_attested,owned_capture_closed):
    """Only proposed terminal bytes after exact signed owned capture and
    independent external facts. Unknown/held/anomaly => no terminal.
    Subsequent true outer wait and full independent V3 verifier remain separate.
    """
    need(uint(final_available_bytes,2**63-1) and final_available_bytes>=SAMPLE_FLOOR
         and sole_writer_attested is True and owned_capture_closed is True)
    return terminal_candidate_at_old_owner_caps(scope_raw,scope_pin,attempt_raw,attempt_pin,
        wait_raw,wait_pin,stdout_raw,stdout_pin,stderr_raw,stderr_pin,index_raw,index_pin)

def validate_dynamic_unissued(control_raw,control_pin,inventory_raw,inventory_pin,review_raw,review_pin):
    """Reuse existing detached pure worksheet validation, then compare BOTH
    distinct inventory digests. No new registry/policy/issued capability.
    """
    from private_compact_t7_admission import validate_unissued
    base=validate_unissued(control_raw,control_pin,inventory_raw,inventory_pin,review_raw,review_pin)
    descriptor=inventory_descriptor(inventory_raw,inventory_pin)
    return dict(base=base,descriptor=descriptor,windowOwners=100,
                limits=dict(wallSeconds=WALL_MS//1000,sampledRssKiB=RSS_KIB,
                    reserveBytes=SAMPLE_FLOOR,stdoutBytes=STDOUT_CAP,stderrBytes=STDERR_CAP),
                noCompletionGuarantee=True,hardFilesystemQuota=False,
                candidateOnly=True,actualReadAuthorized=False,releaseAuthority=False)
