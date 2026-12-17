"""Prospective private one-owner manifest gate. No filesystem writes or compile."""
from hashlib import sha256
import json
import re

APP = {
    "src/components/ReaderStatuteBody.astro": "apps/web/src/components/ReaderStatuteBody.astro",
    "src/components/candidate/ContentNodes.astro": "apps/web/src/components/candidate/ContentNodes.astro",
    "src/components/candidate/PrivateOwnerLayout.astro": "apps/web/src/components/candidate/PrivateOwnerLayout.astro",
    "src/pages/statute/[...slug].astro": "scripts/private-single-owner-route.astro",
}
INPUT = "src/inputs/single-owner.json"
POLICY = "src/inputs/single-owner-policy.json"
GRANT = "src/inputs/source-notes-grant.json"
ROSTER = set(APP) | {"package.json", "astro.config.mjs", INPUT, POLICY, GRANT}
CAP = 512 * 1024
HEX = re.compile(r"[a-f0-9]{64}")
ROUTE = re.compile(r"statute/title-([1-9][0-9]*)/chapter-([1-9][0-9]*)/section-([1-9][0-9]*)/")


def need(ok, why):
    if not ok:
        raise ValueError(why)


def sha(value):
    return sha256(value).hexdigest()


def wire(o, sort=True):
    return json.dumps(o, ensure_ascii=False, sort_keys=sort, separators=(",", ":"), allow_nan=False).encode()


def decode(raw, cap, canonical=True):
    need(type(raw) is bytes and 0 < len(raw) <= cap, "private input bounds")
    def unique(items):
        out = dict(items)
        need(len(out) == len(items), "duplicate JSON property")
        return out
    value = json.loads(raw, object_pairs_hook=unique)
    if canonical:
        need(wire(value) == raw, "noncanonical private plan")
    return value


def prepare_single_payloads(plan_raw, external_plan_sha, composite_raw, inputs, capture_checkout, config):
    """Return bounded byte snapshots only; real writer/runner remain separate.
    capture_checkout must be the held-FD capped #512 collector, not a pathname reread.
    Both trusted plan pin and runtime/config recipe belong to independent authorization.
    """
    need(type(external_plan_sha) is str and HEX.fullmatch(external_plan_sha)
         and type(plan_raw) is bytes and 0 < len(plan_raw) <= 16 * 1024
         and sha(plan_raw) == external_plan_sha, "independent single-owner prepare pin")
    plan = decode(plan_raw, 16 * 1024)
    need(type(plan) is dict and plan.keys() == {"schema", "compositeSha256", "files"}
         and plan["schema"] == "usct.private-one-owner-expected-stage/v1"
         and type(plan["files"]) is dict and plan["files"].keys() == ROSTER, "exact stage roster required")
    need(type(composite_raw) is bytes and 0 < len(composite_raw) <= 24 * 1024
         and sha(composite_raw) == plan["compositeSha256"], "independent composite DTO pin")
    dto = decode(composite_raw, 24 * 1024)
    need(type(inputs) is dict and inputs.keys() == {INPUT, POLICY, GRANT}, "required policy/grant/input roster")
    data, policy, grant = (decode(inputs[k], cap, canonical=False) for k, cap in
                           ((INPUT, 128*1024), (POLICY, 8192), (GRANT, 4096)))
    need(all(type(x) is dict for x in (data, policy, grant, dto)), "private input objects required")
    need(policy.keys() == {"profile","route","owner","identifier","edition","memberSha256",
                           "notesPosition","notesWrapper","contentSha256"}
         and policy["profile"] == "private-single-owner-v1", "missing single-owner policy")
    route = policy["route"]
    match = ROUTE.fullmatch(route) if type(route) is str else None
    need(match and policy["identifier"] == f"/us/usc/t{match[1]}/s{match[3]}", "invalid private route identity")
    need(data.keys() == {"base","edition","route","selected","approvedRoutes","content"}
         and data["base"] == "/us-code-tracker/" and data["route"] == route
         and data["edition"] == policy["edition"] and type(data["approvedRoutes"]) is dict
         and data["approvedRoutes"].keys() == {route}, "exact approvedRoutes singleton required")
    selected = data["selected"]
    need(type(selected) is dict and selected.keys() == {"role","owner","identifier","memberSha256","label"}
         and selected["role"] == "statute"
         and all(selected[k] == policy[k] for k in ("owner","identifier","memberSha256"))
         and data["approvedRoutes"][route] == {**selected,"externalHrefs":[]}, "approved owner or href authority differs")
    need(dto.get("profile") == "private-composite-owner-v1" and dto.get("role") == "candidate-only"
         and dto.get("route") == route and dto.get("owner") == policy["owner"]
         and dto.get("stageEligible") is False and dto.get("releaseEligible") is False
         and dto.get("notes",{}).get("model",{}).get("memberSha256") == policy["memberSha256"],
         "detached owner/member/role differs")
    pos = policy["notesPosition"]
    need(type(pos) is int and 0 <= pos <= 15 and type(data["content"]) is list and pos < len(data["content"])
         and sha(wire(data["content"], False)) == policy["contentSha256"], "exact reader-facing content hash")
    need(type(grant.get("position")) is int and grant == {**{k:policy[k] for k in ("route","owner","identifier","edition","memberSha256")},
                   "position":pos,"wrapper":policy["notesWrapper"]}, "exact source Notes grant required")
    notes_model = dto["notes"]["model"]
    need(notes_model.get("wrapper")==policy["notesWrapper"] and notes_model.get("owner")==policy["owner"]
         and notes_model.get("identifier")==policy["identifier"]
         and str(notes_model.get("edition","")).lower().replace(" ","-",1)==policy["edition"],"exact Notes identity")
    visited = 0
    def demand_no_active_links(nodes,depth=0):
        nonlocal visited
        need(type(nodes) is list and depth <= 10, "bounded renderer content")
        for x in nodes:
            visited += 1
            need(visited <= 2048 and type(x) is dict, "bounded renderer content")
            if x.keys() == {"text"}:
                need(type(x["text"]) is str, "bounded literal renderer content")
                continue
            need(x.keys() == {"tag","attrs","children"} and type(x["attrs"]) is dict
                 and x["tag"] != "a" and "href" not in x["attrs"], "active href outside private empty census")
            demand_no_active_links(x["children"],depth+1)
    demand_no_active_links(data["content"])
    lane = data["content"][pos]
    need(lane.get("tag") == "div" and lane.get("attrs") == {"data-editorial-lane":"notes","data-pagefind-ignore":"all"}
         and len(lane.get("children",[])) == 1 and lane["children"][0].get("attrs",{}).get("id")==policy["notesWrapper"],
         "exact Source Notes position")
    payloads={"package.json":b'{"private":true,"type":"module"}',"astro.config.mjs":config,**inputs}
    def compare(path, value):
        row=plan["files"][path]
        need(type(row) is list and len(row)==2 and type(row[0]) is int and row[0]>0
             and type(value) is bytes and row==[len(value),sha(value)], "pinned stage leaf differs")
    for path,value in payloads.items():
        compare(path,value)
    app=capture_checkout(APP, CAP-sum(map(len,payloads.values())))
    need(type(app) is dict and app.keys()==APP.keys(), "checkout snapshot roster differs")
    for path,value in app.items():
        compare(path,value)
    payloads.update(app)
    need(sum(map(len,payloads.values())) <= CAP, "bounded exact private payloads")
    return payloads
