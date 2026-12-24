"""Pure review-bound acquisition reuse proposal; replacement generation is held."""
import json,re,stat
from private_restored_member_registry import (wire, digest, hexpin, parse, need, member_key,
                                               targets, observed_host, RESERVATION, LARGE_RESERVATION)

from fresh_member_measurement import approved_batch

SCHEMA = 'usct.private-restored-replacement-review/v1'
COMMON = {'claim', 'plan', 'restriction', 'attempt', 'parentExit', 'inventory', 'priorRecipe', 'currentRestriction'}
POSITIVE = {'candidate', 'namespaceJoin','workerExit','wrapperExit','capture','listing','custody','policy','eligibility'}
STOP_EXTRA = {'usc05a.xml'}


def exact(obj, keys):
    need(type(obj) is dict and set(obj) == set(keys))


def pinned(raw, pin):
    need(type(raw) is bytes and 0<len(raw)<=8192 and hexpin(pin) and digest(raw) == pin)
    return parse(raw)


def plan_replacement(*,review_raw,review_sha256,old):
    """External independent review pins all retained evidence; output is an unissued draft.

    This is not an issuer or a reconstruction of missing history. Only the current
    canonical singleton claims/terminal ABI are admitted. Source-identity mismatch,
    registry ambiguity, missing terminal, STOP and same-recipe attempts hold.
    """
    r=pinned(review_raw,review_sha256)
    exact(r,{'schema','mode','source','oldPins','priorRecipeSha256','newRecipeSha256',
             'priorReviewSha256','correctionEvidenceSha256','priorClosed','noSourceMismatch',
             'currentDisposition'})
    need(r['schema']==SCHEMA and r['mode']=='reuse' and
         r['priorClosed'] is True and r['noSourceMismatch'] is True and
         all(hexpin(r[k]) for k in ('priorRecipeSha256','priorReviewSha256')))
    s=r['source']
    exact(s,{'archiveSha256','edition','member','memberBytes','memberCrc32','inventorySha256','listingSha256'})
    need(all(hexpin(s[k]) for k in ('archiveSha256','inventorySha256','listingSha256')) and
         type(s['edition']) is str and re.fullmatch(r'Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})*',s['edition']) and
         type(s['memberBytes']) is int and 0<s['memberBytes']<=128*1024**2 and
         type(s['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',s['memberCrc32']))
    key=member_key(s['archiveSha256'],s['member'])
    need(s['member'] not in STOP_EXTRA)
    # No maintained failure-postflight/teardown and correction evidence ABI yet.
    # A nonzero return and reviewer declarations do not qualify a replacement.
    names=COMMON|POSITIVE
    exact(old,names);exact(r['oldPins'],names)
    inventory=old['inventory']
    need(type(inventory) is bytes and 0<len(inventory)<=131072 and digest(inventory)==r['oldPins']['inventory']==s['inventorySha256'])
    inv=json.loads(inventory)
    need(wire(inv)==inventory and inv['edition']==s['edition'] and inv['aggregate']['sha256']==s['archiveSha256'] and
         type(inv['members']) is list and 0<len(inv['members'])<=64)
    matches=[m for m in inv['members'] if m['filename']==s['member']]
    need(len(matches)==1 and matches[0]['family']=='regular' and matches[0]['uncompressedBytes']==s['memberBytes'] and
         matches[0]['crc32']==s['memberCrc32'])
    listing=old['listing']
    need(type(listing) is bytes and 0<len(listing)<=1024**2 and digest(listing)==r['oldPins']['listing']==s['listingSha256'])
    v={k:pinned(old[k],r['oldPins'][k]) for k in sorted(names-{'inventory','listing'})}
    claim=v['claim'];exact(claim,{'schema','purpose','archiveSha256','intentSha256','hostNS','targets','selectionSha256'})
    need(claim['schema'] in (RESERVATION,LARGE_RESERVATION) and claim['purpose']=='digest-only' and
         claim['archiveSha256']==s['archiveSha256'] and observed_host(claim['hostNS']) and
         all(hexpin(claim[k]) for k in ('intentSha256','selectionSha256')) and
         targets(claim['targets'],s['archiveSha256'],large=claim['schema']==LARGE_RESERVATION)==[key])
    row=claim['targets'][0]
    p=v['plan']
    exact(p,{'schema','archiveBytes','archiveEntries','archiveSha256','archiveStamp','generation',
             'inventorySha256','listingSha256','measurementOnly','member','memberBytes','memberCrc32'})
    need(p['schema']=='usct.private-fresh-member-measurement-plan/v1' and p['measurementOnly'] is True and
         all(p[k]==s[k] and type(p[k]) is type(s[k]) for k in ('archiveSha256','member','memberBytes',
                                                               'memberCrc32','inventorySha256','listingSha256')) and
         row['memberBytes']==s['memberBytes'] and row['planSha256']==r['oldPins']['plan'])
    restrict=v['restriction']
    exact(restrict,{'schema','generation','inventorySha256','listingSha256','measurementOnly','stopMembers'})
    need(restrict['schema']=='usct.private-fresh-generation-measurement-restrictions/v1' and restrict['measurementOnly'] is True and
         restrict['generation']==p['generation'] and
         all(restrict[k]==s[k] for k in ('inventorySha256','listingSha256')) and
         type(restrict['stopMembers']) is list and len(restrict['stopMembers'])<=64 and
         all(type(x) is str for x in restrict['stopMembers']) and
         s['member'] not in restrict['stopMembers'])
    a=v['attempt'];exact(a,{'schema','candidateOnly','members','hostNS','approvalSha256','codeSha256',
                          'deploymentSha256','intentSha256','selectionSha256','startedAtUnixNs'})
    need(a['schema']=='usct.private-external-batch-attempt/v1' and a['candidateOnly'] is True and
         a['members']==[s['member']] and all(a[k]==claim[k] for k in ('hostNS','intentSha256','selectionSha256')) and
         all(hexpin(a[k]) for k in ('approvalSha256','codeSha256','deploymentSha256')) and
         type(a['startedAtUnixNs']) is int and a['startedAtUnixNs']>0)
    current=v['currentRestriction']
    exact(current,{'schema','generation','inventorySha256','listingSha256','measurementOnly','stopMembers'})
    need(current['schema']==restrict['schema'] and current['generation']==p['generation'] and current['measurementOnly'] is True and
         all(current[k]==s[k] for k in ('inventorySha256','listingSha256')) and
         type(current['stopMembers']) is list and len(current['stopMembers'])<=64 and
         all(type(x) is str and re.fullmatch(r'usc[0-9]{2}[a-z]?\.xml',x) for x in current['stopMembers']) and
         current['stopMembers']==sorted(set(current['stopMembers'])) and
         s['member'] not in current['stopMembers'])
    recipe_fields={'schema','runnerSha256','measurementSha256','archiveReaderSha256','registrySha256'}
    for label,review_field in [('priorRecipe','priorRecipeSha256')]:
        recipe=v[label];exact(recipe,recipe_fields)
        need(recipe['schema']=='usct.private-restored-recipe-identity/v1' and
             all(hexpin(recipe[k]) for k in recipe_fields-{'schema'}) and
             r['oldPins'][label]==r[review_field])
    need(v['priorRecipe']['runnerSha256']==a['codeSha256'])
    t=v['parentExit'];exact(t,{'schema','attemptSha256','exit','finishedAtUnixNs','candidateOnly'})
    need(t['schema']=='usct.private-external-parent-exit/v1' and t['candidateOnly'] is True and
         t['attemptSha256']==r['oldPins']['attempt'] and type(t['finishedAtUnixNs']) is int and
         t['finishedAtUnixNs']>=a['startedAtUnixNs'])
    exit=t['exit'];exact(exit,{'returncode','disposition'})
    need(exit['disposition']=='returned' and type(exit['returncode']) is int)
    replacement=None;member_sha=None
    if r['mode']=='reuse':
        need(exit['returncode']==0 and r['currentDisposition']=='verified' and
             r['newRecipeSha256'] is None and r['correctionEvidenceSha256'] is None)
        c=v['candidate'];j=v['namespaceJoin']
        exact(c,{'schema','candidateOnly','authority','hostNS','wrapperNS','transactionSha256','intentSha256',
                 'workerExitSha256','wrapperExitSha256','packetSha256','measurement'})
        exact(j,{'schema','candidateOnly','authority','parentExitSha256','candidateSha256','transactionSha256',
                 'workerExitSha256','wrapperExitSha256','hostNS','wrapperNS'})
        need(c['schema']=='usct.private-restored-batch-candidate-terminal/v1' and
             j['schema']=='usct.private-external-batch-namespace-join/v1' and
             all(x['candidateOnly'] is True and x['authority'] is False and x['hostNS']==claim['hostNS'] and
                 x['transactionSha256']==r['oldPins']['claim'] for x in (c,j)) and
             all(c[k]==j[k] for k in ('workerExitSha256','wrapperExitSha256','wrapperNS')) and
             observed_host(c['wrapperNS']) and all(x!=y for x,y in zip(c['wrapperNS'],c['hostNS'],strict=True)) and
             all(hexpin(c[k]) for k in ('workerExitSha256','wrapperExitSha256')) and
             c['intentSha256']==claim['intentSha256'] and j['parentExitSha256']==r['oldPins']['parentExit'] and
             j['candidateSha256']==r['oldPins']['candidate'])
        need(old['workerExit']==wire(dict(returncode=0,disposition='returned',transactionSha256=r['oldPins']['claim'],wrapperNS=c['wrapperNS'])) and
             old['wrapperExit']==wire(dict(returncode=0,disposition='returned',transactionSha256=r['oldPins']['claim'],hostNS=c['hostNS'])) and
             c['workerExitSha256']==r['oldPins']['workerExit'] and c['wrapperExitSha256']==r['oldPins']['wrapperExit'])
        empty=dict(bytes=0,sha256=digest(b''))
        need(old['capture']==wire(dict(schema='usct.private-external-capture/v1',parentExitSha256=r['oldPins']['parentExit'],
                          output=dict(stdout=empty,stderr=empty),candidateOnly=True)))
        m=c['measurement']
        exact(m,{'schema','archiveSha256','batchSha256','restoredCustodySha256','inventorySha256','listingSha256',
                 'restrictionSha256','historicalNeverIssuedProven','measurementOnly','members',
                 'candidateAuthority','censusAuthority','roleAuthority','releaseAuthority'})
        need(m['schema']=='usct.private-restored-member-digest-batch-receipt/v2' and
             digest(wire(m))==c['packetSha256'] and m['restrictionSha256']==r['oldPins']['restriction'] and
             all(m[k]==s[k] for k in ('archiveSha256','inventorySha256','listingSha256')) and
             m['measurementOnly'] is True and all(m[k] is False for k in ('historicalNeverIssuedProven',
                 'candidateAuthority','censusAuthority','roleAuthority','releaseAuthority')) and
             all(hexpin(m[k]) for k in ('batchSha256','restoredCustodySha256')) and
             type(m['members']) is list and len(m['members'])==1)
        mr=m['members'][0]
        exact(mr,{'member','memberBytes','memberCrc32','memberSha256','conflictKey','eligibilitySha256','claimSha256','originalMemberEofVerified'})
        need(wire([mr[k] for k in ('member','memberBytes','memberCrc32')])==wire([s[k] for k in ('member','memberBytes','memberCrc32')]) and
             mr['conflictKey']==key and mr['eligibilitySha256']==row['eligibilitySha256'] and
             mr['originalMemberEofVerified'] is True and hexpin(mr['memberSha256']) and
             mr['claimSha256']==digest(wire(dict(schema='usct.private-controlled-measurement-claim/v1',
               conflictKey=key,member=s['member'],eligibilitySha256=row['eligibilitySha256'],state='exclusive-claimed',
               registryCommitSha256=r['oldPins']['claim']))))
        claim_raw=wire(dict(schema='usct.private-controlled-measurement-claim/v1',
               conflictKey=key,member=s['member'],eligibilitySha256=row['eligibilitySha256'],state='exclusive-claimed',
               registryCommitSha256=r['oldPins']['claim']))
        spec=dict(member=s['member'],planSha256=r['oldPins']['plan'],policySha256=r['oldPins']['policy'],
                  eligibilitySha256=r['oldPins']['eligibility'],claimSha256=digest(claim_raw))
        need(spec['policySha256']==row['policySha256'] and spec['eligibilitySha256']==row['eligibilitySha256'])
        batch=wire(dict(schema=('usct.private-restored-large-singleton/v1' if claim['schema']==LARGE_RESERVATION else
                               'usct.private-restored-member-batch/v2'),
             inventorySha256=s['inventorySha256'],listingSha256=s['listingSha256'],
             restrictionSha256=r['oldPins']['restriction'],restoredCustodySha256=r['oldPins']['custody'],
             targets=[spec],measurementOnly=True))
        need(m['batchSha256']==digest(batch) and m['restoredCustodySha256']==r['oldPins']['custody'])
        # Maintained pure control validator: no archive path opened here.
        approved_batch(inventory,listing,old['restriction'],r['oldPins']['restriction'],batch,digest(batch),
                       old['custody'],((old['plan'],old['policy'],old['eligibility'],claim_raw),))
        member_sha=mr['memberSha256']
    return wire(dict(schema='usct.private-restored-replacement-proposal/v1',decision=r['mode'],
                     source=s,legacyMemberKey=key,replacementKey=replacement,memberSha256=member_sha,
                     reviewSha256=review_sha256,priorClaimSha256=r['oldPins']['claim'],
                     priorTerminalSha256=r['oldPins']['parentExit'],priorRecipeSha256=r['priorRecipeSha256'],
                     newRecipeSha256=r['newRecipeSha256'],currentRestrictionSha256=r['oldPins']['currentRestriction'],candidateOnly=True,claimIssued=False,
                     censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,
                     releaseAuthority=False,executionAuthorized=False))
