"""Opt-in candidate-only renumbered census association; not a reducer or issuer.

The independent review pin binds the actual observed parent return and exact
census receipt. A literal zero alone is not evidence of execution. No source,
registry, process, or report mutation here; default reducer rejects this v2.
"""
from hashlib import sha256
from collections import Counter
import re

from release_coverage import load, reduce, need, fields, hex64, slots_table, wire
from regular_ordered_census import MAX_MEMBER, read_roster, build_status_witness, append

SCHEMA='usct.private-digest-census-association/v2'
REVIEW='usct.private-renumbered-census-association-review/v1'
FLAGS=('candidateOnly','releaseAuthority','roleAuthority','routeAuthority','searchAuthority')
KEYS=('contract','metadata','witness','roster','statusWitness','censusReceipt','parentReturn')
SHA_FIELDS=('manifestSha256','attemptSha256','diagnosticSha256')
STATUS_POLICY='olrc-renumbered-held/v1'


def h(raw):return sha256(raw).hexdigest()


def bounded(raw,pin,cap):
    need(type(raw) is bytes and 0<len(raw)<=cap and hex64(pin) and h(raw)==pin,'renumbered-pin')
    return raw


def edition_key(edition):
    need(fields(edition,'release','exclusions') and type(edition['release']) is str and
         type(edition['exclusions']) is list and len(edition['exclusions'])<=8,'renumbered-edition')
    match=re.fullmatch(r'(pl-)?([1-9][0-9]{0,2})-([1-9][0-9]{0,4})',edition['release'])
    need(match is not None,'renumbered-edition')
    prefix,congress,law=match.groups();nums=[]
    for item in edition['exclusions']:
        need(type(item) is str and re.fullmatch(r'[1-9][0-9]{0,4}' if prefix else congress+r'-[1-9][0-9]{0,4}',item) is not None,
             'renumbered-edition')
        nums.append(int(item.rsplit('-',1)[-1]))
    need(nums==sorted(set(nums)) and all(n<int(law) for n in nums),'renumbered-edition')
    return 'Online@'+congress+'-'+law+('not'+'and'.join(map(str,nums)) if nums else '')


def associate_renumbered(*,inputs,pins,review_raw,review_pin):
    """Return only independently review-bound v2 evidence; no default admission."""
    need(type(inputs) is dict and set(inputs)==set(KEYS) and type(pins) is dict and set(pins)==set(KEYS),'renumbered-inputs')
    caps=dict(contract=131072,metadata=8*1024**2,witness=8*1024**2,roster=1024**2,
              statusWitness=8192,censusReceipt=8192,parentReturn=1024)
    for k in KEYS:bounded(inputs[k],pins[k],caps[k])
    r=load(bounded(review_raw,review_pin,8192),review_pin)
    need(fields(r,'schema','slot','pins','maintainedCommit','maintainedTree',*SHA_FIELDS,'archiveSha256','archiveBytes','archiveEntries','candidateOnly',
                'releaseAuthority','roleAuthority','routeAuthority','searchAuthority','actualReturnObserved') and
         r['schema']==REVIEW and r['pins']==pins and
         r['candidateOnly'] is True and r['actualReturnObserved'] is True and
         all(r[k] is False for k in FLAGS[1:]) and all(hex64(r[k]) for k in SHA_FIELDS) and
         all(type(r[k]) is str and re.fullmatch('[0-9a-f]{40}',r[k]) for k in ('maintainedCommit','maintainedTree')),
         'renumbered-review')
    need(len(set([*pins.values(),review_pin,*(r[k] for k in SHA_FIELDS)]))==len(KEYS)+1+len(SHA_FIELDS),'renumbered-reused')
    import json
    parent=json.loads(inputs['parentReturn'])
    need(fields(parent,'schema','attemptSha256','exit','finishedAtUnixNs','candidateOnly') and
         type(parent['finishedAtUnixNs']) is int and parent['finishedAtUnixNs']>0 and
         inputs['parentReturn']==wire(dict(schema='usct.private-external-parent-exit/v1',
             attemptSha256=r['attemptSha256'],exit=dict(disposition='returned',returncode=0),
             finishedAtUnixNs=parent['finishedAtUnixNs'],candidateOnly=True))+b'\n','renumbered-actual-return')
    c,m,w=(load(inputs[k],pins[k]) for k in ('contract','metadata','witness'))
    base=reduce(*(x for k in ('contract','metadata','witness') for x in (inputs[k],pins[k])))
    slot=r['slot'];slots=slots_table(c['slots'])
    need(type(slot) is str and slot in slots and slot in base['unknownRequiredSlots'],'renumbered-slot')
    s=slots[slot];member=m['members'][slot];wm=w['members'][slot]
    need(re.fullmatch(r'usc:([1-9][0-9]?)',slot) is not None and s['requirement']=='required' and
         s['family']=='regular' and s['interpretation']=='owner-bearing' and s['member']==f"usc{int(slot[4:]):02}.xml" and
         member['acquisition']=='verified' and member['census'] in ('unknown','held') and member['owners']==[] and
         member['ownerCount'] is None and wm['member']==s['member'],'renumbered-source')
    for k in ('memberBytes','memberSha256','memberCrc32'):
        need(type(member[k]) is type(wm[k]) and member[k]==wm[k],'renumbered-source')
    need(type(member['memberBytes']) is int and 0<member['memberBytes']<=MAX_MEMBER,'renumbered-member-cap')
    rows=read_roster(inputs['roster'],pins['roster'])
    status_raw=inputs['statusWitness']
    # The exact maintained status witness parser validates the original raw
    # insertion-order wire and exact diagnostic scope, not guessed tokens.
    sw=json.loads(status_raw)
    scope=dict(archive_bytes=r['archiveBytes'],archive_sha256=r['archiveSha256'],
               archive_entries=r['archiveEntries'],member=s['member'],member_bytes=member['memberBytes'],
               member_sha256=member['memberSha256'],member_crc32=member['memberCrc32'],edition=edition_key(c['edition']),
               roster_bytes=len(inputs['roster']),roster_sha256=pins['roster'],max_rows=4096)
    policy=build_status_witness(status_raw,pins['statusWitness'],**scope)
    need(type(scope['archive_bytes']) is int and 0<scope['archive_bytes']<=128*1024**2 and
         type(scope['archive_entries']) is int and 1<scope['archive_entries']<=64 and
         sw['diagnosticReceiptSha256']==r['diagnosticSha256'],'renumbered-diagnostic')
    identity=sha256(b'usct-identity-census-v1\0');coords=sha256(b'usct-coordinates-v1\0');statuses=Counter()
    # Only the witnessed exact unknown subset is projected. The maintained
    # compare/finish policy rederives selection, legacy digest and coordinates.
    for prior in rows:
        actual=prior.copy()
        if prior[5]=='unknown':actual[5]='renumbered'
        need(actual[5] in ('active','omitted','repealed','transferred','reserved','renumbered'),'renumbered-status')
        policy.compare(actual,prior);append(identity,actual[:6]);append(coords,actual[6]);statuses[actual[5]]+=1
    observed=dict(nativeOwners=len(rows),publisherStatuses=dict(sorted(statuses.items())),
                  orderedIdentitySha256=identity.hexdigest(),nativeCoordinatesSha256=coords.hexdigest())
    observed.update(policy.finish(observed))
    receipt=dict(schema='usct.private-independent-native-ordered-census/v2',edition=scope['edition'],
        member=s['member'],memberSha256=member['memberSha256'],memberBytes=member['memberBytes'],
        memberCrc32=member['memberCrc32'],archiveSha256=scope['archive_sha256'],comparedRosterSha256=pins['roster'],
        originalMemberEofVerified=True,independentMembershipStatusChecked=True,independentPhysicalOrderChecked=True,
        roleAuthority=False,routeAuthority=False,searchAuthority=False,releaseEligible=False,**observed)
    need(inputs['censusReceipt']==wire(receipt),'renumbered-independent-receipt')
    need(len(rows)*192<len(inputs['roster'])<=min(1024**2,len(rows)*384),'renumbered-roster-width')
    return dict(schema=SCHEMA,slot=slot,edition=scope['edition'],archiveSha256=scope['archive_sha256'],
        member=s['member'],memberSha256=member['memberSha256'],memberBytes=member['memberBytes'],
        memberCrc32=member['memberCrc32'],ownerIdentityDomain='usct-native-owner-id-v1',
        ownerCount=len(rows),publisherStatuses=observed['publisherStatuses'],rosterBytes=len(inputs['roster']),
        rosterSha256=pins['roster'],orderedIdentitySha256=observed['orderedIdentitySha256'],
        nativeCoordinatesSha256=observed['nativeCoordinatesSha256'],statusPolicy=STATUS_POLICY,
        statusWitnessSha256=pins['statusWitness'],legacyOrderedIdentitySha256=observed['legacyOrderedIdentitySha256'],
        renumberedWitnessRows=observed['renumberedWitnessRows'],renumberedSelectionSha256=observed['renumberedSelectionSha256'],
        manifestSha256=r['manifestSha256'],attemptSha256=r['attemptSha256'],diagnosticSha256=r['diagnosticSha256'],
        expectedReceiptSha256=pins['censusReceipt'],actualParentReturnSha256=pins['parentReturn'],reviewSha256=review_pin,
        maintainedCommit=r['maintainedCommit'],maintainedTree=r['maintainedTree'],contractSha256=pins['contract'],
        metadataSha256=pins['metadata'],baseWitnessSha256=pins['witness'],candidateOnly=True,
        censusAuthority=False,releaseAuthority=False,roleAuthority=False,routeAuthority=False,searchAuthority=False)
