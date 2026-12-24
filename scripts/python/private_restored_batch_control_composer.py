"""Compose private restored-member metadata only; never issue or reserve a scope."""
import re

import fresh_member_measurement as measurement
import private_restored_member_registry as registry

CONTROL_CAP=8192
SELECTION_CAP=8192
HEX=re.compile('[0-9a-f]{64}')
FACTS=('filename','uncompressedBytes','crc32','compressedBytes','headerOffset','flags','compressionMethod')
HISTORY={'history':'prior-history-incomplete','proof':'qualified-artifact-unavailable','knownEquivalent':False,
         'decision':'controlled-validation-approved'}

def encoded(value,cap=CONTROL_CAP):
    raw=measurement.wire(value)
    measurement.need(0<len(raw)<=cap)
    return raw

def compose(*,inventory,listing,restriction,custody,review,review_sha256):
    """Return canonical control bytes and their pins; input review is external.

    No archive I/O or stage/registry access. The supplied review hash must come
    from an independent decision, not from this helper or candidate output.
    Physical stage/registry identity, deployment, and launch approval are not
    produced here. A deterministic intent is a draft, not issuance.
    """
    need=measurement.need
    w=encoded
    h=measurement.digest
    # All raw inputs are bounded before any hashing or inherited calls.
    need(all(type(raw) is bytes and 0<len(raw)<=cap for raw,cap in
             ((inventory,131072),(listing,1048576),(restriction,8192),(custody,8192),(review,8192))))
    rev=measurement.pinned(review,review_sha256,8192)
    need(set(rev)=={'schema','inventorySha256','listingSha256','restrictionSha256','restoredCustodySha256',
        'runnerSha256','targets','knownTombstones'} and
        rev['schema'] in ('usct.private-restored-member-control-review/v1',
                          'usct.private-restored-large-singleton-control-review/v1') and
        type(rev['runnerSha256']) is str and HEX.fullmatch(rev['runnerSha256']))
    large=rev['schema']=='usct.private-restored-large-singleton-control-review/v1'
    known=rev['knownTombstones'];rows=rev['targets']
    need(type(rows) is list and 1<=len(rows)<=(1 if large else 2) and type(known) is list and len(known)<=256 and
        all(type(k) is str and HEX.fullmatch(k) for k in known) and known==sorted(set(known)))
    for k,raw in (('inventorySha256',inventory),('listingSha256',listing),
                  ('restrictionSha256',restriction),('restoredCustodySha256',custody)):
        need(rev[k]==h(raw))
    inv=measurement.pinned(inventory,rev['inventorySha256'],131072)
    restrict=measurement.pinned(restriction,rev['restrictionSha256'],8192)
    measurement.pinned(custody,rev['restoredCustodySha256'],8192)
    agg=inv['aggregate']
    need(type(inv['members']) is list and 1<len(inv['members'])<=64 and
         all(type(r) is dict and type(r['filename']) is str for r in inv['members']))
    by_name={r['filename']:r for r in inv['members']}
    need(len(by_name)==len(inv['members']))
    common=dict(inventorySha256=rev['inventorySha256'],listingSha256=rev['listingSha256'],measurementOnly=True)
    raw={'inventory.json':inventory,'listing.html':listing,'restriction.json':restriction,'custody.json':custody}
    expected=[];selections=[];specs=[]
    # A deliberately non-live SHA is used only to exercise #663's pure
    # schema checker in process. No claim, batch packet or placeholder is returned.
    nonlive=h(b'composer-only; no registry claim issued\n')
    for i,fact in enumerate(rows):
        need(type(fact) is dict and set(fact)==set(FACTS)|set(HISTORY)|{'reviewEvidenceSha256'} and
             all(type(fact[k]) is type(v) and fact[k]==v for k,v in HISTORY.items()) and
             type(fact['reviewEvidenceSha256']) is str and HEX.fullmatch(fact['reviewEvidenceSha256']))
        name=fact['filename'];key=registry.member_key(agg['sha256'],name)
        need(name in by_name)
        r=by_name[name]
        need(all(type(fact[k]) is type(r[k]) and fact[k]==r[k] for k in FACTS))
        width=fact['uncompressedBytes']
        p=w(dict(common,schema='usct.private-fresh-member-measurement-plan/v1',generation=inv['generation'],
                 member=name,archiveSha256=agg['sha256'],archiveBytes=agg['bytes'],
                 archiveEntries=agg['centralDirectoryEntries'],archiveStamp=agg['stamp'],
                 memberBytes=width,memberCrc32=fact['crc32']))
        policy=w(dict(common,schema='usct.private-fresh-member-measurement-policy/v1',planSha256=h(p),
                      allowedMember=name,stopMembers=restrict['stopMembers'],maxMemberBytes=width,
                      restrictionSha256=rev['restrictionSha256']))
        eligible=w(dict(HISTORY,schema='usct.private-controlled-measurement-eligibility/v1',
                        conflictKey=key,member=name,reviewEvidenceSha256=fact['reviewEvidenceSha256']))
        e_sha=h(eligible)
        synthetic=w(dict(schema='usct.private-controlled-measurement-claim/v1',conflictKey=key,member=name,
                         eligibilitySha256=e_sha,state='exclusive-claimed',registryCommitSha256=nonlive))
        raw.update({f't{i}-plan.json':p,f't{i}-policy.json':policy,f't{i}-eligibility.json':eligible})
        expected.append(dict(member=name,memberBytes=width,conflictKey=key,eligibilitySha256=e_sha,
                             planSha256=h(p),policySha256=h(policy)))
        specs.append(dict(member=name,planSha256=h(p),policySha256=h(policy),eligibilitySha256=e_sha,
                          claimSha256=h(synthetic)))
        selections.append((p,policy,eligible,synthetic))
    keys=registry.targets(expected,agg['sha256'],large=large)
    need(set(known).isdisjoint(keys))
    synthetic_batch=w(dict(common,schema=measurement.RESTORED_LARGE_SINGLETON if large else 'usct.private-restored-member-batch/v2',
                           restrictionSha256=rev['restrictionSha256'],restoredCustodySha256=rev['restoredCustodySha256'],
                           targets=specs))
    _,planned=measurement.approved_batch(inventory,listing,restriction,rev['restrictionSha256'],
                               synthetic_batch,h(synthetic_batch),custody,tuple(selections))
    members=[r['member'] for r in expected]
    need(members==[plan['member'] for plan,_,_,_ in planned])
    intent=w(dict(schema='usct.private-restored-batch-intent/v1',codeSha256=rev['runnerSha256'],
                  members=members,approvalSha256=review_sha256))
    raw['selection.json']=w(dict(schema=registry.LARGE_SELECTION if large else registry.SELECTION,
                archiveSha256=agg['sha256'],intentSha256=h(intent),targets=expected,knownTombstones=known),SELECTION_CAP)
    return {'controls':raw,'controlPins':{n:[len(b),h(b)] for n,b in raw.items()},
            'intentDraft':intent,'intentSha256':h(intent),'conflictKeys':keys}

TRANCHE_CAP=98304
TRANCHE_TOTAL=registry.LARGE_MAX

def compose_tranche(*,inventory,listing,restriction,custody,manifest,manifest_sha256):
    """Compose an externally approved ordered 4--8 singleton tranche, not an actor.

    Each embedded singleton review and raw review pin comes from the external
    pinned manifest. The same original inventory, listing, restriction,
    custody, runner and known-tombstone snapshot bind every review. Returned
    controls/intents are unissued; each needs its own physical review and live
    registry transaction. No stage, source or registry I/O occurs here.
    """
    need=measurement.need;h=measurement.digest
    need(all(type(raw) is bytes and 0<len(raw)<=cap for raw,cap in
             ((inventory,131072),(listing,1048576),(restriction,8192),(custody,8192),(manifest,TRANCHE_CAP))))
    m=measurement.pinned(manifest,manifest_sha256,TRANCHE_CAP)
    common=('inventorySha256','listingSha256','restrictionSha256','restoredCustodySha256','runnerSha256','knownTombstones')
    need(set(m)==set(common)|{'schema','members','singletons'} and
         m['schema']=='usct.private-restored-singleton-tranche-review/v1' and
         type(m['runnerSha256']) is str and HEX.fullmatch(m['runnerSha256']))
    for k,raw in zip(common[:4],(inventory,listing,restriction,custody),strict=True):
        need(m[k]==h(raw))
    inv=measurement.pinned(inventory,m['inventorySha256'],131072)
    archive=inv['aggregate']['sha256']
    known=m['knownTombstones'];members=m['members'];entries=m['singletons']
    need(type(known) is list and len(known)<=256 and all(type(k) is str and HEX.fullmatch(k) for k in known) and
         known==sorted(set(known)) and type(members) is list and 4<=len(members)<=8 and
         all(type(n) is str for n in members) and len(set(members))==len(members) and
         type(entries) is list and len(entries)==len(members))
    planned=[];keys=[];total=0
    for name,entry in zip(members,entries,strict=True):
        need(type(entry) is dict and set(entry)=={'member','review','reviewSha256'} and entry['member']==name and
             type(entry['review']) is dict)
        rev=entry['review'];raw=encoded(rev)
        need(h(raw)==entry['reviewSha256'] and all(k in rev and encoded({'v':rev[k]})==encoded({'v':m[k]}) for k in common) and
             type(rev.get('targets')) is list and len(rev['targets'])==1 and
             type(rev['targets'][0]) is dict and rev['targets'][0].get('filename')==name)
        row=rev['targets'][0];width=row.get('uncompressedBytes')
        large=rev.get('schema')=='usct.private-restored-large-singleton-control-review/v1'
        need(rev.get('schema') in ('usct.private-restored-member-control-review/v1',
                                   'usct.private-restored-large-singleton-control-review/v1') and
             type(width) is int and (registry.TOTAL if large else 0)<width<=(registry.LARGE_MAX if large else registry.TOTAL))
        total+=width;need(total<=TRANCHE_TOTAL)
        key=registry.member_key(archive,name);need(key not in keys and key not in known)
        keys.append(key);planned.append((name,raw,entry['reviewSha256'],key))
    singletons=[]
    for name,raw,pin,key in planned:
        result=compose(inventory=inventory,listing=listing,restriction=restriction,custody=custody,
                       review=raw,review_sha256=pin)
        need(result['conflictKeys']==[key])
        singletons.append(dict(member=name,reviewSha256=pin,**result))
    return dict(schema='usct.private-restored-singleton-tranche-draft/v1',manifestSha256=manifest_sha256,
                archiveSha256=archive,generation=inv['generation'],members=members,totalMemberBytes=total,
                conflictKeys=keys,singletons=singletons,actualRunAuthorized=False,claimAuthority=False,
                candidateAuthority=False,censusAuthority=False,roleAuthority=False,routeAuthority=False,
                searchAuthority=False,releaseAuthority=False,publicationAuthority=False)
