"""Pure documentary lost-lineage draft. No registry access or execution authority.

The independently supplied review attests historical facts; this module validates
the exact raw joins, not the truth of a search or the physical closure of an actor.
An unknown previous recipe remains held unless the independent review proves a
distinct documented method. Never reconstruct a missing old claim.
"""
import re
import calendar
from datetime import datetime
import stat
from fresh_member_measurement import approved
from private_restored_member_registry import wire,digest,hexpin,parse,need,member_key

REVIEW='usct.private-restored-documentary-review/v1'
OBSERVATION='usct.private-restored-documentary-observation/v1'
RECOVERY='usct.private-restored-documentary-recovery/v1'
RECIPE='usct.private-restored-recipe-identity/v1'
METHOD='usct.private-restored-documentary-distinct-method/v1'
RECIPE_FIELDS={'schema','runnerSha256','measurementSha256','archiveReaderSha256','registrySha256'}
EXEC_FIELDS=RECIPE_FIELDS-{'schema','registrySha256'}
SOURCE_KEYS={'edition','archiveSha256','member','memberBytes','memberCrc32','inventorySha256','listingSha256'}


def exact(x,keys):
    need(type(x) is dict and set(x)==set(keys))


def pinned(raw,pin,cap=8192):
    need(type(raw) is bytes and 0<len(raw)<=cap and hexpin(pin) and digest(raw)==pin)
    if cap<=8192:
        return parse(raw)
    # Larger witnessed inputs are validated by maintained approved().
    return raw


def documentary_path(path):
    return (type(path) is str and 0<len(path)<=1024 and
            re.fullmatch(r'[A-Za-z0-9_./-]+',path) is not None and not path.startswith('//') and
            all(component not in ('','.','..') for component in path.lstrip('/').split('/')))


def recipe(raw,pin):
    r=pinned(raw,pin)
    exact(r,RECIPE_FIELDS)
    need(r['schema']==RECIPE and all(hexpin(r[k]) for k in RECIPE_FIELDS-{'schema'}))
    return r


def checkpoint_observed_before(obs,document,evidence,generation):
    """Return end of attested UTC checkpoint minute, not an event timestamp."""
    cp=obs['observedAt']
    exact(cp,{'precision','utcMinute','recordLine','recordSha256'})
    minute=cp['utcMinute']
    need(cp['precision']=='documented-checkpoint-utc-minute' and type(minute) is str and
         re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}Z',minute) is not None and
         type(cp['recordLine']) is int and 1<cp['recordLine']<=4096 and hexpin(cp['recordSha256']))
    try:
        dt=datetime.strptime(minute,'%Y-%m-%dT%H:%MZ')
        # This narrow checkpoint form is for recent recovery-generation notes
        # whose header does not carry a year. Bind year/date to frozen inventory.
        gm=re.fullmatch(r'fresh-([0-9]{4}-[0-9]{2}-[0-9]{2})-recovery',generation)
        need(gm is not None)
        gd=datetime.strptime(gm[1],'%Y-%m-%d')
        need(0<=(gd.date()-dt.date()).days<=31)
        lines=document.split(b'\n')
        record=lines[cp['recordLine']-1]
    except (ValueError,IndexError):
        need(False)
    month=('jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec')[dt.month-1]
    name=f'civic-source-latest-admission-next-{month}{dt.day:02d}-{dt.hour:02d}{dt.minute:02d}.md'
    head=f'ACTIVE {month.title()}{dt.day:02d} {dt.hour:02d}:{dt.minute:02d} UTC.'.encode('ascii')
    need(obs['documentPath']==f'/agent_notes/{name}' and lines[0].startswith(head) and
         digest(record)==cp['recordSha256'] and 0<len(record)<=16384 and
         type(evidence['manifestBytes']) is int and 0<evidence['manifestBytes']<=8192 and
         evidence['manifestPath'] is None)
    # Bind the claimed unavailable manifest and both old result pins to a
    # literal contemporaneous record. No nonexistent pathname is synthesized.
    width=str(evidence['manifestBytes']).encode('ascii')
    manifest=evidence['manifestSha256'].encode('ascii')
    need(re.search(rb'\b[Mm]anifests?'+width+rb'\s+(?:SHA\s*)?'+manifest+rb'\b',record) is not None and
         all(re.search(rb'(?<![0-9a-f])'+evidence[k].encode('ascii')+rb'(?![0-9a-f])',record) is not None
             for k in ('resultSha256','bundleSha256')))
    return (calendar.timegm(dt.utctimetuple())+60)*10**9


def documentary_recovery(*,review_raw,review_sha256,inputs):
    """Return candidate-only evidence or an explicit unknown-recipe hold.

    All input bytes are documentary metadata, not source. No I/O in this
    function (approved() validates pure control bytes; it opens no archive).
    The old observation record must be independently reviewed and externally
    pinned; the raw text artifact is preserved verbatim, never parsed as an
    authentic old worker receipt. No old ID or prior recipe is inferred.
    """
    r=pinned(review_raw,review_sha256)
    exact(r,{'schema','source','pins','priorRecipeState','priorRecipeSha256','newRecipeSha256',
             'independentReviewSha256'})
    need(r['schema']==REVIEW and r['priorRecipeState'] in ('known','unknown','documented-mixed-method') and
         hexpin(r['newRecipeSha256']) and hexpin(r['independentReviewSha256']))
    s=r['source'];exact(s,SOURCE_KEYS)
    need(all(hexpin(s[k]) for k in ('archiveSha256','inventorySha256','listingSha256')) and
         type(s['edition']) is str and re.fullmatch(r'Online@[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4})*',s['edition']) and
         type(s['memberBytes']) is int and 0<s['memberBytes']<=128*1024**2 and
         type(s['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',s['memberCrc32']))
    key=member_key(s['archiveSha256'],s['member'])
    known=r['priorRecipeState']=='known'
    distinct=r['priorRecipeState']=='documented-mixed-method'
    fields={'inventory','listing','plan','policy','restriction','custody','observation',
            'oldDocument','recovery','recoveryDocument','newRecipe'}|({'priorRecipe'} if known else ({'methodEvidence','methodReviewDocument'} if distinct else set()))
    exact(inputs,fields);exact(r['pins'],fields)
    caps={'inventory':131072,'listing':1048576,'oldDocument':65536,'recoveryDocument':65536,'methodReviewDocument':65536}
    data={k:pinned(inputs[k],r['pins'][k],caps.get(k,8192)) for k in sorted(fields)}
    need(r['pins']['inventory']==s['inventorySha256'] and r['pins']['listing']==s['listingSha256'])
    # Validate exact current metadata and restriction with the maintained source-free join.
    plan,row=approved(inputs['inventory'],inputs['listing'],inputs['plan'],inputs['policy'],
                      r['pins']['policy'],inputs['restriction'],r['pins']['restriction'])
    import json
    inv=json.loads(inputs['inventory'])
    need(inv['edition']==s['edition'] and row['family']=='regular' and
         wire([plan[k] for k in ('archiveSha256','member','memberBytes','memberCrc32')])==
         wire([s[k] for k in ('archiveSha256','member','memberBytes','memberCrc32')]))
    custody=data['custody']
    exact(custody,{'schema','path','libraryFileId','backingFileId','version','archiveSha256',
                   'archiveBytes','archiveEntries','archiveStamp','opaqueReceiptSha256'})
    st=custody['archiveStamp']
    need(custody['schema']=='usct.private-restored-archive-custody/v2' and
         documentary_path(custody['path']) and custody['path'].startswith('/') and
         type(custody['version']) is int and custody['version']==0 and
         type(custody['libraryFileId']) is str and re.fullmatch(r'libfile[_-][A-Za-z0-9_-]{1,200}',custody['libraryFileId']) and
         type(custody['backingFileId']) is str and re.fullmatch(r'file[_-][A-Za-z0-9_-]{1,200}',custody['backingFileId']) and
         hexpin(custody['opaqueReceiptSha256']) and
         all(type(custody[k]) is type(plan[k]) and custody[k]==plan[k] for k in ('archiveSha256','archiveBytes','archiveEntries')) and
         type(st) is list and len(st)==8 and all(type(v) is int and v>=0 for v in st) and
         stat.S_ISREG(st[2]) and st[3]==1 and st[5]==custody['archiveBytes'])
    obs=data['observation']
    checkpoint=distinct and obs.get('schema')=='usct.private-restored-documentary-observation/v2'
    exact(obs,{'schema','source','documentPath','documentSha256','recordKind','rawLineage',
               'priorRecipeState','priorRecipeSha256'}|({'observedAt'} if checkpoint else {'observedAtUnixNs'})|({'documentedMethod','oldExecutableEvidence'} if distinct else set()))
    need((checkpoint or obs['schema']==OBSERVATION) and wire(obs['source'])==wire(s) and
         documentary_path(obs['documentPath']) and obs['documentSha256']==r['pins']['oldDocument'] and
         (checkpoint or type(obs['observedAtUnixNs']) is int and obs['observedAtUnixNs']>0) and
         obs['recordKind']=='prior-member-observation' and obs['rawLineage']=='unavailable' and
         obs['priorRecipeState']==r['priorRecipeState'] and obs['priorRecipeSha256']==r['priorRecipeSha256'])
    recovery=data['recovery']
    exact(recovery,{'schema','source','observationSha256','currentCustodySha256','currentRestrictionSha256',
                   'documentPath','documentSha256','checkedAtUnixNs','result','oldActorStatus',
                   'sourceMismatchStatus','independentReviewSha256'})
    need(recovery['schema']==RECOVERY and wire(recovery['source'])==wire(s) and
         recovery['observationSha256']==r['pins']['observation'] and
         recovery['currentCustodySha256']==r['pins']['custody'] and
         recovery['currentRestrictionSha256']==r['pins']['restriction'] and
         documentary_path(recovery['documentPath']) and recovery['documentSha256']==r['pins']['recoveryDocument'] and
         recovery['documentSha256']!=obs['documentSha256'] and
         type(recovery['checkedAtUnixNs']) is int and (checkpoint or recovery['checkedAtUnixNs']>obs['observedAtUnixNs']) and
         recovery['result']=='raw-lineage-unavailable-after-review' and recovery['oldActorStatus']=='independently-reviewed-not-active' and
         recovery['sourceMismatchStatus']=='no-known-source-mismatch' and
         recovery['independentReviewSha256']==r['independentReviewSha256'])
    need(r['pins']['newRecipe']==r['newRecipeSha256'])
    new=recipe(inputs['newRecipe'],r['newRecipeSha256'])
    execution_identity=digest(wire(dict(schema='usct.private-restored-executable-recipe-identity/v1',
                                        **{k:new[k] for k in EXEC_FIELDS})))
    replacement=None
    if known:
        need(hexpin(r['priorRecipeSha256']) and r['pins']['priorRecipe']==r['priorRecipeSha256'])
        prior=recipe(inputs['priorRecipe'],r['priorRecipeSha256'])
        need(r['priorRecipeSha256']!=r['newRecipeSha256'] and any(prior[k]!=new[k] for k in EXEC_FIELDS))
        replacement=digest(wire(dict(legacyMemberKey=key,executableRecipeSha256=execution_identity,
                                     purpose='digest-only-replacement/v1')))
    elif distinct:
        # A distinct method is not a recovered old executable recipe. The
        # reviewer binds actual old mixed-scope documentary evidence and
        # separately reviews the complete new digest-only executable.
        need(r['priorRecipeSha256'] is None)
        method=data['methodEvidence']
        exact(method,{'schema','source','observationSha256','recoverySha256',
            'oldMethod','newMethod','oldExecutableEvidence','newRecipeSha256','newScope',
            'reviewDocumentPath','reviewDocumentSha256','independentReviewSha256'})
        need(method['schema']==METHOD and wire(method['source'])==wire(s) and
             method['observationSha256']==r['pins']['observation'] and method['recoverySha256']==r['pins']['recovery'] and
             method['oldMethod']=='mixed-acquisition-roster-v1' and method['newMethod']=='independent-digest-only-v1' and
             obs['documentedMethod']==method['oldMethod'] and
             method['newRecipeSha256']==r['newRecipeSha256'] and
             wire(method['newScope'])==wire(dict(purpose='digest-only',parserInvoked=False,rosterProduced=False,
                                                   censusOutput=False,reviewOnly=True)) and
             documentary_path(method['reviewDocumentPath']) and
             method['reviewDocumentSha256']==r['pins']['methodReviewDocument'] and
             method['reviewDocumentSha256'] not in (obs['documentSha256'],recovery['documentSha256']) and
             method['independentReviewSha256']==r['independentReviewSha256'])
        evidence=method['oldExecutableEvidence']
        exact(evidence,{'actorSha256','pilotSha256','launcherSha256','archiveReaderSha256',
                        'resultPath','resultSha256','bundlePath','bundleSha256','manifestPath','manifestSha256','scopePlanSha256'}|({'manifestBytes'} if checkpoint else set()))
        need(wire(evidence)==wire(obs['oldExecutableEvidence']) and
             all(hexpin(evidence[k]) for k in ('actorSha256','pilotSha256','launcherSha256','resultSha256','bundleSha256',
                                              'manifestSha256','scopePlanSha256')) and
             evidence['archiveReaderSha256'] is None and
             all(documentary_path(evidence[k]) for k in (('resultPath','bundlePath') if checkpoint else ('resultPath','bundlePath','manifestPath'))) and
             len({evidence[k] for k in ('resultPath','bundlePath','manifestPath')})==3 and
             len({evidence[k] for k in ('resultSha256','bundleSha256','manifestSha256')})==3 and
             new['runnerSha256']!=evidence['actorSha256'] and new['measurementSha256']!=evidence['pilotSha256'])
        if checkpoint:
            need(recovery['checkedAtUnixNs']>=checkpoint_observed_before(obs,data['oldDocument'],evidence,plan['generation']))
        replacement=digest(wire(dict(legacyMemberKey=key,executableRecipeSha256=execution_identity,
                                     purpose='digest-only-replacement/v1')))
    else:
        need(r['priorRecipeSha256'] is None)
    return wire(dict(schema='usct.private-restored-documentary-proposal/v1',source=s,legacyMemberKey=key,
        state=('documentary-distinct-method-review-only' if distinct else
               'documentary-review-only' if known else 'held-unknown-prior-recipe'),replacementKey=replacement,
        **({'distinctMethodEvidenceSha256':r['pins']['methodEvidence']} if distinct else {}),
        historicalRawLineageAvailable=False,oldClaimSha256=None,oldTerminalSha256=None,
        observationSha256=r['pins']['observation'],recoverySha256=r['pins']['recovery'],
        custodySha256=r['pins']['custody'],restrictionSha256=r['pins']['restriction'],
        priorRecipeSha256=r['priorRecipeSha256'],newRecipeSha256=r['newRecipeSha256'],executableRecipeSha256=execution_identity,
        reviewSha256=review_sha256,candidateOnly=True,claimIssued=False,executionAuthorized=False,
        censusAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseAuthority=False))
