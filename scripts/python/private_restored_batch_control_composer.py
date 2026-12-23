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
