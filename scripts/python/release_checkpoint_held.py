"""Versioned closed regular-plan checkpoint with externally reviewed held metadata.

Pins are trusted caller inputs; this module cannot issue approval, acquire a
member, or promote data. Operational stops are per-generation external policy.
"""
import re

from release_checkpoint import checked, digest, edition, member_row, scope, MAX_MEMBER
from release_coverage import fields, hex64, need, slots_table, wire, SCHEMA, METHODS

GEN_V2='usct.checkpoint-generation/v2'
BASE=('slot','member','memberBytes','memberCrc32')
SOURCE_FIELDS=(*BASE,'acquisitionState','memberSha256','measurementSha256')
ARCHIVE=('edition','archiveBytes','archiveSha256','archiveEntries')
REASONS={'operational-stop','deferred','out-of-profile','shape-held','pending-approved-acquisition'}


def central_inventory(i):
    need(fields(i,'schema','sourceInventorySha256',*ARCHIVE,'members') and
         i['schema']=='usct.checkpoint-central-inventory/v1' and hex64(i['sourceInventorySha256']) and
         type(i['archiveBytes']) is int and 0<i['archiveBytes']<=128*1024**2 and
         hex64(i['archiveSha256']) and type(i['archiveEntries']) is int and i['archiveEntries']==58 and
         type(i['members']) is list and len(i['members'])==58,'checkpoint-central-inventory')
    edition(i['edition']);rows={}
    for row in i['members']:
        need(fields(row,*BASE) and type(row['slot']) is str and re.fullmatch(r'usc:[1-9][0-9]?[A-Z]?',row['slot'])
             and type(row['member']) is str and re.fullmatch(r'usc[0-9]{2}[Aa]?\.xml',row['member'])
             and type(row['memberBytes']) is int and 0<row['memberBytes']<=128*1024**2
             and type(row['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',row['memberCrc32'])
             and row['slot'] not in rows,'checkpoint-central-row')
        rows[row['slot']]=row
    need(len({x['member'].casefold() for x in rows.values()})==58,'checkpoint-central-duplicate')
    return rows


def split_inventory(i):
    rows=central_inventory(i)
    regular=[v for k,v in rows.items() if re.fullmatch(r'usc:[1-9][0-9]?',k)]
    appendix=[v for k,v in rows.items() if not re.fullmatch(r'usc:[1-9][0-9]?',k)]
    need(len(regular)==53 and len(appendix)==5 and
         all(r['member']==f"usc{int(r['slot'][4:]):02}.xml" for r in regular) and
         all(r['slot'].endswith('A') and r['member'].casefold()==
             f"usc{int(r['slot'][4:-1]):02}a.xml" for r in appendix),'checkpoint-central-profile')
    return regular,appendix


def measurement(m,g,row):
    need(fields(m,'schema',*ARCHIVE,'centralInventorySha256',*BASE,'memberSha256',
                'memberEofVerified','outerCustodyVerified','releaseAuthority') and
         m['schema']=='usct.checkpoint-member-measurement/v1' and
         all(m[k]==g[k] for k in (*ARCHIVE,'centralInventorySha256')) and
         all(type(m[k]) is type(row[k]) and m[k]==row[k] for k in (*BASE,'memberSha256')) and
         type(m['archiveBytes']) is int and type(m['archiveEntries']) is int and
         m['memberEofVerified'] is m['outerCustodyVerified'] is True and m['releaseAuthority'] is False,
         'checkpoint-member-measurement')


def source_rows(g,i,measurements):
    regular,appendix=split_inventory(i)
    need(type(g['members']) is list and len(g['members'])==53 and type(g['appendixExclusions']) is list and
         len(g['appendixExclusions'])==5,'checkpoint-source-roster')
    need(type(measurements) is list and len(measurements)<=53,'checkpoint-measurement-roster')
    pins={}
    for entry in measurements:
        need(fields(entry,'sha256','record') and hex64(entry['sha256']) and
             digest(wire(entry['record']))==entry['sha256'] and entry['sha256'] not in pins,
             'checkpoint-measurement-pin')
        pins[entry['sha256']]=entry['record']
    members={};used=set();sha_seen=set()
    for row,central in zip(g['members'],regular,strict=True):
        need(fields(row,*SOURCE_FIELDS) and all(type(row[k]) is type(central[k]) and row[k]==central[k] for k in BASE),
             'checkpoint-source-row')
        state=row['acquisitionState'];mp=row['measurementSha256'];digest_value=row['memberSha256']
        if state=='central-metadata-only':
            need(mp is None and digest_value is None,'checkpoint-unmeasured-member')
        else:
            need(state=='member-digest-verified' and hex64(mp) and mp in pins and mp not in used and
                 hex64(digest_value) and digest_value not in sha_seen,'checkpoint-measured-member')
            member_row({k:row[k] for k in (*BASE,'memberSha256')})
            measurement(pins[mp],g,row);used.add(mp);sha_seen.add(digest_value)
        members[row['slot']]=row
    need(used==set(pins),'checkpoint-unused-measurement')
    for row,central in zip(g['appendixExclusions'],appendix,strict=True):
        need(fields(row,*SOURCE_FIELDS,'exclusionReason') and
             all(type(row[k]) is type(central[k]) and row[k]==central[k] for k in BASE) and
             row['acquisitionState']=='central-metadata-only' and row['memberSha256'] is row['measurementSha256'] is None and
             row['exclusionReason']=='regular-profile-exclusion','checkpoint-appendix-exclusion')
    return members


def held_scope(g,members,policy):
    need(fields(policy,'schema','edition','centralInventorySha256','stopSlots') and
         policy['schema']=='usct.checkpoint-stop-policy/v1' and policy['edition']==g['edition'] and
         policy['centralInventorySha256']==g['centralInventorySha256'] and
         type(policy['stopSlots']) is list and all(type(x) is str and x in members for x in policy['stopSlots']) and
         len(policy['stopSlots'])==len(set(policy['stopSlots'])),'checkpoint-stop-policy')
    scope(g['plan'],g['holds'],members)
    reasons=g['holdReasons'];stops=set(policy['stopSlots'])
    need(type(reasons) is dict and set(reasons)==set(g['holds']) and
         all(type(v) is str and v in REASONS for v in reasons.values()) and
         {k for k,v in reasons.items() if v=='operational-stop'}==stops and
         all(members[x]['acquisitionState']=='member-digest-verified' for x in g['plan']) and
         all(members[x]['acquisitionState']=='central-metadata-only' for x in stops),
         'checkpoint-held-scope')


def generation_v2(g):
    need(fields(g,'schema','contractSha256','sourceSha256','recipeSha256',*ARCHIVE,'members','appendixExclusions',
                'centralInventorySha256','centralInventory','stopPolicySha256','stopPolicy','measurements',
                'plan','holds','holdReasons') and g['schema']==GEN_V2 and
         all(hex64(g[k]) for k in ('contractSha256','sourceSha256','recipeSha256','centralInventorySha256','stopPolicySha256')) and
         digest(wire(g['centralInventory']))==g['centralInventorySha256'] and
         digest(wire(g['stopPolicy']))==g['stopPolicySha256'],'checkpoint-held-generation')
    source=dict(schema='usct.checkpoint-source/v2',**{k:g[k] for k in
        (*ARCHIVE,'centralInventorySha256','members','appendixExclusions')})
    need(digest(wire(source))==g['sourceSha256'],'checkpoint-held-source-binding')
    i=g['centralInventory'];central_inventory(i)
    need(all(type(g[k]) is type(i[k]) and g[k]==i[k] for k in ARCHIVE),'checkpoint-central-scope')
    members=source_rows(g,i,g['measurements']);held_scope(g,members,g['stopPolicy'])
    return g,members


def build_generation_v2(contract_bytes,contract_pin,source_bytes,source_pin,recipe_bytes,recipe_pin,
                        inventory_bytes,inventory_pin,policy_bytes,policy_pin,measurement_inputs,plan,hold_reasons):
    """Freeze a closed fresh plan from individually externally approved metadata pins."""
    c,s,r,i,p=(checked(raw,pin) for raw,pin in ((contract_bytes,contract_pin),(source_bytes,source_pin),
        (recipe_bytes,recipe_pin),(inventory_bytes,inventory_pin),(policy_bytes,policy_pin)))
    central=central_inventory(i)
    need(fields(c,'schema','edition','generationSha256','slots','methodIdentities','proofScope') and
         c['schema']==SCHEMA and c['proofScope']=='candidate' and hex64(c['generationSha256']) and
         type(c['methodIdentities']) is dict and set(c['methodIdentities'])==set(METHODS),'checkpoint-contract')
    slots=slots_table(c['slots']);required={k:v for k,v in slots.items() if v['requirement']=='required'}
    regular,appendix=split_inventory(i)
    methods=c['methodIdentities']
    need(len(slots)==59 and set(required)==set(central) and
         all(required[x['slot']]['family']=='regular' and required[x['slot']]['interpretation']=='owner-bearing' for x in regular) and
         all(required[x['slot']]['family']=='appendix' for x in appendix) and
         all(required[k]['member']==v['member'] for k,v in central.items()) and
         all(type(ids) is list and 0<len(ids)<=256 and all(type(x) is str and 0<len(x)<=128 for x in ids)
             and len(ids)==len(set(ids)) for ids in methods.values()) and
         set(methods['aggregate-inventory'])=={v['member'] for v in central.values()},'checkpoint-contract-inventory')
    need(fields(s,'schema',*ARCHIVE,'centralInventorySha256','members','appendixExclusions') and
         s['schema']=='usct.checkpoint-source/v2' and s['edition']==c['edition'] and
         s['centralInventorySha256']==inventory_pin,'checkpoint-source-v2')
    need(fields(r,'schema','commit','tree','producerSha256','verifierSha256','runnerSha256') and
         r['schema']=='usct.checkpoint-recipe/v1' and
         all(type(r[k]) is str and re.fullmatch('[0-9a-f]{40}',r[k]) for k in ('commit','tree')) and
         all(hex64(r[k]) for k in ('producerSha256','verifierSha256','runnerSha256')) and
         len({r['producerSha256'],r['verifierSha256'],r['runnerSha256']})==3,'checkpoint-recipe')
    need(type(measurement_inputs) is list and len(measurement_inputs)<=53 and
         all(type(x) in (tuple,list) and len(x)==2 for x in measurement_inputs) and
         type(hold_reasons) is dict,'checkpoint-held-input')
    measurements=[dict(sha256=pin,record=checked(raw,pin)) for raw,pin in measurement_inputs]
    g=dict(schema=GEN_V2,contractSha256=contract_pin,sourceSha256=source_pin,recipeSha256=recipe_pin,
           **{k:s[k] for k in (*ARCHIVE,'members','appendixExclusions','centralInventorySha256')},
           centralInventory=i,stopPolicySha256=policy_pin,stopPolicy=p,measurements=measurements,
           plan=plan,holds=sorted(hold_reasons),holdReasons=hold_reasons)
    generation_v2(g)
    return wire(g)
