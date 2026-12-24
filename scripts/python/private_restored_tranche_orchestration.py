"""Invented-only serial orchestration seam. No real launcher or registry I/O.

Existing outer collector owns the actual actor exit/receipt protocol; existing
tranche classifier alone classifies independently reviewed prefixes. Only an
invented dependency-injected executor is supported here. Real descendant
ownership, durable issuance and quarantine remain external prerequisites.
"""
from private_restored_tranche_report import classify_tranche, digest, hexpin, need, pin, wire

PLAN='usct.private-restored-invented-tranche-plan/v1'
OBS='usct.private-restored-invented-outer-observation/v1'
STEP='usct.private-restored-invented-tranche-step-review/v1'
QUARANTINE='usct.private-restored-invented-member-quarantine-review/v1'
REPORT='usct.private-restored-invented-tranche-orchestration/v1'
DESCRIPTOR_PINS=('outerApprovalSha256','rootIdentitySha256','stageIdentitySha256','outputIdentitySha256','intentSha256')
SHARED_PINS=('outerCollectorSha256','runnerSha256','sharedCustodySha256','registryIdentitySha256')
OBS_PINS=('attemptSha256','parentExitSha256','captureSha256','namespaceJoinSha256','candidateSha256')
AUTHORITY=dict(retryAuthorized=False,actualRunAuthorized=False,claimAuthority=False,candidateAuthority=False,
    censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseAuthority=False,publicationAuthority=False)


def exact(obj,*names):
    return type(obj) is dict and set(obj)==set(names)


def unpack(pair):
    need(type(pair) is tuple and len(pair)==2)
    raw,p=pair
    return pin(raw,p),raw,p


def scoped_plan(manifest_raw,manifest_pin,plan_raw,plan_pin):
    m=pin(manifest_raw,manifest_pin)
    # Zero-row classifier invocation is structural validation only. It emits
    # no evidence or permission, and is never returned as external review.
    empty=wire(dict(schema='usct.private-restored-tranche-postflight-review/v1',
        manifestSha256=manifest_pin,rows=[],authority=False))
    classify_tranche(manifest_raw,manifest_pin,empty,digest(empty))
    p=pin(plan_raw,plan_pin)
    need(exact(p,'schema','manifestSha256','inventedOnly','actualRunAuthorized','authority','descriptors',*SHARED_PINS)
         and p['schema']==PLAN and p['manifestSha256']==manifest_pin and p['inventedOnly'] is True and
         p['actualRunAuthorized'] is p['authority'] is False and all(hexpin(p[k]) for k in SHARED_PINS))
    used={p[k] for k in SHARED_PINS};need(len(used)==len(SHARED_PINS))
    descriptors=p['descriptors']
    need(type(descriptors) is list and len(descriptors)==len(m['members']))
    for i,d in enumerate(descriptors):
        need(exact(d,'member','conflictKey',*DESCRIPTOR_PINS) and d['member']==m['members'][i] and
             d['conflictKey']==m['conflictKeys'][i] and all(hexpin(d[k]) for k in DESCRIPTOR_PINS))
        values={d[k] for k in DESCRIPTOR_PINS}
        need(len(values)==len(DESCRIPTOR_PINS) and not values&used);used.update(values)
    return descriptors,p


def observed(value,descriptor_pin):
    need(exact(value,'schema','descriptorSha256','outerExit','authority',*OBS_PINS) and
         value['schema']==OBS and value['descriptorSha256']==descriptor_pin and value['authority'] is False)
    e=value['outerExit']
    need(exact(e,'returncode','disposition'))
    rc,disp=e['returncode'],e['disposition']
    need((rc is None or type(rc) is int and -255<=rc<=255) and disp in
         ('returned','spawn-held','ownership-held','deadline-held','signal-held','readiness-held') and
         (disp!='returned' or type(rc) is int) and (disp not in ('spawn-held','ownership-held') or rc is None))
    return e


def observed_receipts(value,used):
    pins=[value[k] for k in OBS_PINS if value[k] is not None]
    need(all(hexpin(k) for k in pins) and len(pins)==len(set(pins)) and not set(pins)&used)
    used.update(pins)


def reviewed_step(value,plan,plan_pin,descriptor_pin,observation,observation_pin,prior_rows,manifest_raw,manifest_pin):
    need(exact(value,'schema','planSha256','descriptorSha256','observationSha256','sharedCustodySha256',
               'registryIdentitySha256','classificationReviewSha256','classificationReview','authority') and
         value['schema']==STEP and value['authority'] is False and
         (value['planSha256'],value['descriptorSha256'],value['observationSha256'],value['sharedCustodySha256'],value['registryIdentitySha256'])==
         (plan_pin,descriptor_pin,observation_pin,plan['sharedCustodySha256'],plan['registryIdentitySha256']))
    reviewed=value['classificationReview'];raw=wire(reviewed);review_pin=value['classificationReviewSha256']
    need(hexpin(review_pin) and digest(raw)==review_pin)
    report=classify_tranche(manifest_raw,manifest_pin,raw,review_pin)
    rows=reviewed['rows']
    need(len(rows)==len(prior_rows)+1 and wire(rows[:-1])==wire(prior_rows))
    row=rows[-1]
    need(wire(row['outerExit'])==wire(observation['outerExit']))
    # Exact observed receipts are never replaced by a reviewer's new values.
    for k in ('attemptSha256','parentExitSha256'):
        need(row[k]==observation[k])
    relevant=[row[k] for k in ('attemptSha256','parentExitSha256','namespaceJoinSha256','candidateSha256','memberHeldEvidenceSha256') if row[k] is not None]
    need(len(relevant)==len(set(relevant)))
    state=report['rows'][len(prior_rows)]['state']
    if state=='candidate-observed':
        need(hexpin(observation['captureSha256']) and row['namespaceJoinSha256']==observation['namespaceJoinSha256'] and
             row['candidateSha256']==observation['candidateSha256'])
    elif state=='member-held':
        need(hexpin(observation['captureSha256']) and observation['namespaceJoinSha256'] is observation['candidateSha256'] is None)
    return report,rows,raw,review_pin,state


def verified_quarantine(value,plan,plan_pin,descriptor_pin,observation_pin,step_pin,held_evidence):
    need(exact(value,'schema','planSha256','descriptorSha256','observationSha256','stepReviewSha256','memberHeldEvidenceSha256',
               'sharedCustodySha256','registryIdentitySha256','quarantineVerified','authority') and
         value['schema']==QUARANTINE and value['quarantineVerified'] is True and value['authority'] is False and
         (value['planSha256'],value['descriptorSha256'],value['observationSha256'],value['stepReviewSha256'],
          value['memberHeldEvidenceSha256'],value['sharedCustodySha256'],value['registryIdentitySha256'])==
         (plan_pin,descriptor_pin,observation_pin,step_pin,held_evidence,plan['sharedCustodySha256'],plan['registryIdentitySha256']))


def run_invented_tranche(manifest_raw,manifest_pin,plan_raw,plan_pin,*,execute,review,quarantine):
    """Serial pure adapter using invented injected callbacks only.

    Each callback returns (canonical bytes, external SHA256 pin). The
    execute callback represents true waited status and exact receipt pins, not
    a command string; review supplies an independently approved cumulative
    classifier prefix bound to that observation; quarantine supplies separate
    reviewed isolation of an already classified member hold. The caller must
    not use these interfaces to self-authorize a real run. There is no CLI,
    default executor, durable claim or cross-invocation replay permission.
    """
    descriptors,plan=scoped_plan(manifest_raw,manifest_pin,plan_raw,plan_pin)
    need(all(callable(x) for x in (execute,review,quarantine)))
    rows=[];prior_rows=[];prior_raw=None;prior_pin=None;reviewed_report=None;stopped=False;used_receipts=set()
    for d in descriptors:
        descriptor=wire(d);dp=digest(descriptor)
        out=dict(member=d['member'],conflictKey=d['conflictKey'],descriptorSha256=dp,state='not-started',
                 reason=None,outerExit=None,observationSha256=None,stepReviewSha256=None,quarantineReviewSha256=None)
        rows.append(out)
        if stopped:continue
        # Invoke one supplied executor exactly once. No retries or launch of a
        # subsequent item until exact postflight and (when needed) quarantine.
        out['state']='tranche-held'
        phase='outer-observation-held'
        try:
            obs,obs_raw,op=unpack(execute(descriptor,dp))
            e=observed(obs,dp);out['outerExit']=e;out['observationSha256']=op
            observed_receipts(obs,used_receipts)
            phase='independent-postflight-held'
            step,step_raw,sp=unpack(review(descriptor,dp,obs_raw,op,prior_raw,prior_pin))
            report,new_rows,raw,rp,state=reviewed_step(step,plan,plan_pin,dp,obs,op,prior_rows,manifest_raw,manifest_pin)
            if state=='member-held':
                held=new_rows[-1]['memberHeldEvidenceSha256']
                need(held not in used_receipts);used_receipts.add(held)
            # Keep external review even if its verified member hold cannot be
            # separately quarantined, but do not continue on that failure.
            reviewed_report=report;prior_rows=new_rows;prior_raw=raw;prior_pin=rp;out['stepReviewSha256']=sp
            if state=='tranche-held':
                out['reason']='global-or-unknown-held';stopped=True;continue
            if state=='member-held':
                phase='member-quarantine-held'
                q,_,qp=unpack(quarantine(descriptor,dp,obs_raw,op,step_raw,sp))
                verified_quarantine(q,plan,plan_pin,dp,op,sp,prior_rows[-1]['memberHeldEvidenceSha256'])
                out['quarantineReviewSha256']=qp
            out['state']=state
        except (Exception,KeyboardInterrupt):
            out['reason']=phase;stopped=True
    return dict(schema=REPORT,manifestSha256=manifest_pin,planSha256=plan_pin,inventedOnly=True,rows=rows,
                reviewedReport=reviewed_report,authority=False,**AUTHORITY)
