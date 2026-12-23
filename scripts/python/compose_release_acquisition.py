"""Compose acquisition-only v2 metadata; never issue or publish a report."""
import json
import re
from hashlib import sha256

from release_coverage import CAP, SCHEMA, WITNESS, fields, hex64, load, member_state, need, slots_table, wire

PACKET_CAP=65536
SOURCE_PINS=('archiveSha256','inventorySha256','listingSha256','restrictionSha256','restoredCustodySha256')
MEMBER_FIELDS=('memberBytes','memberCrc32','memberSha256')
AUTH=('candidateAuthority','censusAuthority','roleAuthority','releaseAuthority')


def digest(raw):return sha256(raw).hexdigest()


def key(archive,member):
    # Match the existing restored measurement conflict domain's canonical LF.
    return digest(wire(dict(archiveSha256=archive,member=member,purpose='digest-only'))+b'\n')


def compose_acquisition(contract_raw,contract_pin,metadata_raw,metadata_pin,witness_raw,witness_pin,
                        packets,review_raw,review_pin):
    """Return two candidate control byte strings, not a new reviewed witness.

    External review is independently pinned and joins exact prior controls,
    source and already-verified outer custody/exit proofs. Hashes supplied by
    a candidate itself cannot establish independent approval. No I/O or reducer.
    """
    try:return _compose(contract_raw,contract_pin,metadata_raw,metadata_pin,witness_raw,witness_pin,
                       packets,review_raw,review_pin)
    except (KeyError,TypeError,AttributeError,OverflowError,RecursionError):
        raise ValueError('acquisition-composition-held') from None


def _compose(cr,cp,mr,mp,wr,wp,packets,rr,rp):
    hold='acquisition-composition-held'
    need(all(type(b) is bytes and 0<len(b)<=cap and hex64(p) for b,p,cap in
             ((cr,cp,CAP),(mr,mp,CAP),(wr,wp,CAP),(rr,rp,PACKET_CAP))) and
         type(packets) is tuple and 1<=len(packets)<=8 and
         all(type(item) is tuple and len(item)==2 and type(item[0]) is bytes and
             0<len(item[0])<=PACKET_CAP and hex64(item[1]) for item in packets),hold)
    c,m,w,review=(load(b,p) for b,p in ((cr,cp),(mr,mp),(wr,wp),(rr,rp)))
    need(fields(c,'schema','edition','generationSha256','slots','methodIdentities','proofScope') and
         c['schema']==SCHEMA and c['proofScope']=='candidate' and hex64(c['generationSha256']) and
         fields(m,'schema','contractSha256','generationSha256','edition','methods','members','evidence') and
         m['schema']==SCHEMA and (m['contractSha256'],m['generationSha256'],m['edition'])==
             (cp,c['generationSha256'],c['edition']) and
         fields(w,'schema','contractSha256','generationSha256','methods','members','approvedEvidence') and
         w['schema']==WITNESS and (w['contractSha256'],w['generationSha256'])==(cp,c['generationSha256']),hold)
    need(fields(review,'schema','contractSha256','generationSha256','edition','predecessorMetadataSha256',
         'predecessorWitnessSha256','custodyEvidenceSha256','stopMembers','packets',*SOURCE_PINS) and
         review['schema']=='usct.private-release-acquisition-composition-review/v1' and
         (review['contractSha256'],review['generationSha256'],review['edition'],
          review['predecessorMetadataSha256'],review['predecessorWitnessSha256'])==
            (cp,c['generationSha256'],c['edition'],mp,wp) and
         all(hex64(review[k]) for k in (*SOURCE_PINS,'custodyEvidenceSha256')) and
         type(review['packets']) is list and len(review['packets'])==len(packets),hold)
    stops=review['stopMembers']
    need(type(stops) is list and len(stops)<=256 and all(type(x) is str and
        re.fullmatch(r'usc[0-9]{1,4}[a-z]?\.xml',x) for x in stops) and stops==sorted(set(stops)),hold)
    slots=slots_table(c['slots'])
    need(type(m['members']) is dict and m['members'].keys()==slots.keys() and
         type(w['members']) is dict and w['members'].keys()<=slots.keys(),hold)
    changed={}
    for (raw,pin),approval in zip(packets,review['packets'],strict=True):
        need(fields(approval,'packetSha256','terminalSha256','postflightSha256','members') and
             approval['packetSha256']==pin and hex64(approval['terminalSha256']) and
             hex64(approval['postflightSha256']) and digest(raw)==pin,hold)
        packet=json.loads(raw)
        need(wire(packet)+b'\n'==raw and fields(packet,'schema','batchSha256','historicalNeverIssuedProven',
             'measurementOnly','members',*SOURCE_PINS,*AUTH) and
             packet['schema']=='usct.private-restored-member-digest-batch-receipt/v2' and
             packet['measurementOnly'] is True and packet['historicalNeverIssuedProven'] is False and
             all(packet[k] is False for k in AUTH) and hex64(packet['batchSha256']) and
             all(packet[k]==review[k] for k in SOURCE_PINS) and
             type(packet['members']) is type(approval['members']) is list and
             1<=len(packet['members'])==len(approval['members'])<=2,hold)
        for row,expected in zip(packet['members'],approval['members'],strict=True):
            need(fields(row,'member','conflictKey','eligibilitySha256','claimSha256','originalMemberEofVerified',*MEMBER_FIELDS) and
                 fields(expected,'slot','member',*MEMBER_FIELDS) and type(row['member']) is str and
                 re.fullmatch(r'usc[0-9]{1,4}\.xml',row['member']) and
                 type(row['memberBytes']) is int and 0<row['memberBytes']<=128*1024*1024 and
                 type(row['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',row['memberCrc32']) and
                 all(hex64(row[k]) for k in ('memberSha256','eligibilitySha256','claimSha256')) and
                 row['originalMemberEofVerified'] is True and row['conflictKey']==key(review['archiveSha256'],row['member']) and
                 all(type(row[k]) is type(expected[k]) and row[k]==expected[k] for k in ('member',*MEMBER_FIELDS)),hold)
            slot=expected['slot'];s=slots[slot];prior=m['members'][slot]
            need(slot not in changed and slot not in w['members'] and s['family']=='regular' and
                 s['requirement']=='required' and s['member']==row['member'] and
                 row['member'].lower() not in stops and prior['slot']==slot and
                 prior['acquisition']=='held' and prior['census'] in ('held','unknown'),hold)
            member_state(prior,s,None)
            changed[slot]=dict(member=row['member'],**{k:row[k] for k in MEMBER_FIELDS},
                               censusSha256=None,noticeSha256=None,owners=None)
    need(bool(changed),hold)
    # Mutable objects were loaded from canonical bytes, never caller-owned.
    prior_rows={}
    for slot,proof in changed.items():
        row=m['members'][slot]
        prior_rows[slot]=dict(row)
        row.update(acquisition='verified',**{k:proof[k] for k in MEMBER_FIELDS})
        w['members'][slot]=proof
        member_state(row,slots[slot],proof)
    out_m,out_w=wire(m),wire(w)
    need(len(out_m)<=CAP and len(out_w)<=CAP,hold)
    # Check the exact inverse before releasing either result.
    for slot,row in prior_rows.items():
        m['members'][slot]=row;del w['members'][slot]
    need(wire(m)==mr and wire(w)==wr,hold)
    return out_m,out_w
