"""Private, pure receipt byte index. No I/O, claims, execution or authority.

An index is a locator, not a receipt validator. Preserve original raw bytes,
including empty stderr and terminal LF; never infer success from a digest,
a caller's observation state, or the presence of a terminal. The independent
expected scope and index pins must come from retained review, not the bundle
being imported. Only explicit stage consumers can decide reuse.
"""
import re
from private_restored_member_registry import wire,digest,hexpin,need
from private_restored_replacement_planner import plan_replacement

SCOPE='usct.private-stage-receipt-scope/v1'
INDEX='usct.private-stage-receipt-index/v1'
STAGES=('acquisition','census','operative','credit','notes','dom','native-index','archive','coverage')
MEMBER=re.compile(r'usc(?:(?:0[1-9]|[1-4][0-9]|5[0-4])|(?:05|50)A|(?:11|18|28)a)\.xml')
NAME=re.compile(r'[A-Za-z][A-Za-z0-9._-]{0,79}')
FILE_CAP=2*1024**2
TOTAL_CAP=32*1024**2
COUNT_CAP=64
CONTROL_CAP=16384


def exact(x,keys):
    need(type(x) is dict and set(x)==set(keys))


def control(raw,pin):
    import json
    need(type(raw) is bytes and 0<len(raw)<=CONTROL_CAP and hexpin(pin) and digest(raw)==pin)
    try:
        x=json.loads(raw)
        need(type(x) is dict and wire(x)==raw)
    except (ValueError,TypeError,RecursionError):
        need(False)
    return x


def scope(raw,pin):
    x=control(raw,pin)
    exact(x,{'schema','stage','member','edition','archiveSha256','recipeSha256','inputPins','observationState'})
    need(x['schema']==SCOPE and type(x['stage']) is str and x['stage'] in STAGES and
         (x['member'] is None and x['stage'] in ('archive','coverage','native-index') or
          type(x['member']) is str and MEMBER.fullmatch(x['member']) is not None) and
         type(x['edition']) is str and re.fullmatch(r'Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})*',x['edition']) is not None and
         hexpin(x['archiveSha256']) and hexpin(x['recipeSha256']) and
         type(x['observationState']) is str and x['observationState'] in ('complete','held','unknown'))
    p=x['inputPins']
    need(type(p) is dict and len(p)<=COUNT_CAP and
         all(type(k) is str and NAME.fullmatch(k) and hexpin(v) for k,v in p.items()) and
         (x['observationState']=='unknown' or len(p)>0))
    return x


def export_index(*,scope_raw,scope_sha256,artifacts):
    """Canonical manifest from exact received bytes; retain artifacts separately.

    Names are logical keys only, never filesystem paths. The closed scope pins
    all required inputs; the resulting manifest pins every raw leaf.
    """
    s=scope(scope_raw,scope_sha256)
    need(type(artifacts) is dict and len(artifacts)<=COUNT_CAP and
         all(type(k) is str and NAME.fullmatch(k) and type(v) is bytes and len(v)<=FILE_CAP
             for k,v in artifacts.items()) and sum(map(len,artifacts.values()))<=TOTAL_CAP)
    rows={k:dict(bytes=len(v),sha256=digest(v)) for k,v in sorted(artifacts.items())}
    need(all(k in rows and rows[k]['sha256']==v for k,v in s['inputPins'].items()))
    raw=wire(dict(schema=INDEX,scopeSha256=scope_sha256,scope=s,artifacts=rows,
                  candidateOnly=True,reuseValidated=False,claimIssued=False,executionAuthorized=False,
                  censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseAuthority=False))
    need(len(raw)<=CONTROL_CAP)
    return raw


def import_index(*,index_raw,index_sha256,scope_raw,scope_sha256,artifacts):
    """Return byte-verified raw leaves only, not qualification or retry advice."""
    control(index_raw,index_sha256)
    need(export_index(scope_raw=scope_raw,scope_sha256=scope_sha256,artifacts=artifacts)==index_raw)
    return dict(artifacts)


def reuse_acquisition(*,index_raw,index_sha256,scope_raw,scope_sha256,artifacts):
    """Use existing signed acquisition reuse contract, preserving its full checks.

    The indexed scope must bind the complete prior review and every actual
    control pin; held/unknown or other stages cannot enter this adapter.
    Output is exactly the existing candidate-only proposal, not an extra grant.
    """
    s=scope(scope_raw,scope_sha256)
    need(s['stage']=='acquisition' and s['observationState']=='complete')
    old=import_index(index_raw=index_raw,index_sha256=index_sha256,scope_raw=scope_raw,
                     scope_sha256=scope_sha256,artifacts=artifacts)
    need('review' in old)
    review_raw=old.pop('review');review_pin=digest(review_raw)
    r=control(review_raw,review_pin)
    need(type(r.get('source')) is dict and type(r.get('oldPins')) is dict and
         wire(s['inputPins'])==wire(dict(r['oldPins'],review=review_pin)) and
         all(s[k]==r['source'].get(k) for k in ('member','edition','archiveSha256')) and
         s['recipeSha256']==r.get('priorRecipeSha256'))
    return plan_replacement(review_raw=review_raw,review_sha256=review_pin,old=old)
