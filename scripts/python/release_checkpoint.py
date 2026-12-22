"""Pure metadata-only checkpoint chain. External pins authorize evidence, not publication."""
from collections import Counter
from hashlib import sha256
import re

from release_coverage import fields, hex64, load, need, slots_table, wire, SCHEMA, METHODS
from regular_ordered_census import read_roster, append, MAX_MEMBER, MAX_ROSTER

CAP = 256*1024
GEN = 'usct.checkpoint-generation/v1'
INDEX = 'usct.checkpoint-index/v1'


def digest(raw):
    return sha256(raw).hexdigest()


def checked(raw, pin):
    need(type(raw) is bytes and len(raw) <= CAP, 'checkpoint-size')
    return load(raw, pin)


def edition(value):
    need(fields(value,'release','exclusions') and type(value['release']) is str
         and re.fullmatch(r'pl-[1-9][0-9]{0,2}-[1-9][0-9]{0,4}',value['release'])
         and type(value['exclusions']) is list and len(value['exclusions'])<=16
         and all(type(x) is str and re.fullmatch('[1-9][0-9]{0,4}',x) for x in value['exclusions'])
         and value['exclusions']==sorted(set(value['exclusions'])),'checkpoint-edition')
    return 'Online@'+value['release'][3:]+('not'+'and'.join(value['exclusions']) if value['exclusions'] else '')


def member_row(row):
    need(fields(row,'slot','member','memberBytes','memberSha256','memberCrc32')
         and type(row['slot']) is str and re.fullmatch(r'usc:[1-9][0-9]?',row['slot'])
         and row['member']==f"usc{int(row['slot'][4:]):02}.xml"
         and type(row['memberBytes']) is int and 0<row['memberBytes']<=128*1024**2
         and hex64(row['memberSha256']) and type(row['memberCrc32']) is str
         and re.fullmatch('[0-9a-f]{8}',row['memberCrc32']),'checkpoint-member')


def scope(plan,holds,members):
    need(type(plan) is list and 0<len(plan)<=58 and type(holds) is list and len(holds)<=58
         and all(type(x) is str and x in members for x in plan+holds)
         and len(set(plan+holds))==len(plan+holds) and set(plan+holds)==set(members)
         and all(members[x]['memberBytes']<=MAX_MEMBER for x in plan),'checkpoint-scope')


def build_generation(contract_bytes,contract_pin,source_bytes,source_pin,recipe_bytes,recipe_pin,plan,holds):
    c,s,r=(checked(raw,pin) for raw,pin in ((contract_bytes,contract_pin),(source_bytes,source_pin),(recipe_bytes,recipe_pin)))
    need(fields(c,'schema','edition','generationSha256','slots','methodIdentities','proofScope')
         and c['schema']==SCHEMA and c['proofScope']=='candidate' and hex64(c['generationSha256'])
         and type(c['methodIdentities']) is dict and c['methodIdentities'].keys()==set(METHODS),'checkpoint-contract')
    edition(c['edition']); slots=slots_table(c['slots'])
    methods=c['methodIdentities']
    need(all(type(ids) is list and 0<len(ids)<=256
             and all(type(x) is str and 0<len(x)<=128 for x in ids)
             and len(ids)==len(set(ids)) for ids in methods.values())
         and set(methods['aggregate-inventory'])==
             {x['member'] for x in slots.values() if x['requirement']=='required'},'checkpoint-method-identities')
    need(fields(s,'schema','edition','archiveBytes','archiveSha256','archiveEntries','members')
         and s['schema']=='usct.checkpoint-source/v1' and s['edition']==c['edition'],'checkpoint-source')
    need(fields(r,'schema','commit','tree','producerSha256','verifierSha256','runnerSha256')
         and r['schema']=='usct.checkpoint-recipe/v1'
         and all(type(r[k]) is str and re.fullmatch('[0-9a-f]{40}',r[k]) for k in ('commit','tree'))
         and all(hex64(r[k]) for k in ('producerSha256','verifierSha256','runnerSha256'))
         and len({r['producerSha256'],r['verifierSha256'],r['runnerSha256']})==3,'checkpoint-recipe')
    g=dict(schema=GEN,contractSha256=contract_pin,sourceSha256=source_pin,recipeSha256=recipe_pin,
           edition=s['edition'],archiveBytes=s['archiveBytes'],archiveSha256=s['archiveSha256'],
           archiveEntries=s['archiveEntries'],members=s['members'],plan=plan,holds=holds)
    result=wire(g);members=generation(result,digest(result))[1]
    regular={x for x,v in slots.items() if v['family']=='regular' and v['requirement']=='required'
             and v['interpretation']=='owner-bearing'}
    need(set(members)==regular and all(slots[x]['member']==v['member']
             for x,v in members.items()),'checkpoint-contract-members')
    return result


def generation(raw,pin):
    g=checked(raw,pin)
    if type(g) is dict and g.get('schema')=='usct.checkpoint-generation/v2':
        from release_checkpoint_held import generation_v2
        return generation_v2(g)
    need(fields(g,'schema','contractSha256','sourceSha256','recipeSha256','edition','archiveBytes',
                'archiveSha256','archiveEntries','members','plan','holds') and g['schema']==GEN
         and all(hex64(g[k]) for k in ('contractSha256','sourceSha256','recipeSha256','archiveSha256'))
         and type(g['archiveBytes']) is int and 0<g['archiveBytes']<=128*1024**2
         and type(g['archiveEntries']) is int and 0<g['archiveEntries']<=256
         and type(g['members']) is list and 0<len(g['members'])<=g['archiveEntries'],'checkpoint-generation')
    edition(g['edition']); members={}
    for row in g['members']:
        member_row(row)
        need(row['slot'] not in members and row['memberSha256'] not in {x['memberSha256'] for x in members.values()},
             'checkpoint-duplicate-member')
        members[row['slot']]=row
    scope(g['plan'],g['holds'],members)
    return g,members


def genesis(generation_bytes,generation_pin):
    generation(generation_bytes,generation_pin)
    return wire(dict(schema=INDEX,generationSha256=generation_pin,sequence=0,previousSha256=None,
                     entries=[],releaseAuthority=False))


def prior_index(raw,pin,g,gpin):
    p=checked(raw,pin)
    need(fields(p,'schema','generationSha256','sequence','previousSha256','entries','releaseAuthority')
         and p['schema']==INDEX and p['generationSha256']==gpin and p['releaseAuthority'] is False
         and type(p['sequence']) is int and type(p['entries']) is list
         and p['sequence']==len(p['entries'])<=len(g['plan'])
         and ((p['sequence']==0 and p['previousSha256'] is None) or
              (p['sequence']>0 and hex64(p['previousSha256']))),'checkpoint-prior')
    keys=('bundleSha256','candidateSha256','rosterSha256','independentSha256','reviewSha256')
    for i,e in enumerate(p['entries']):
        need(fields(e,'slot',*keys) and e['slot']==g['plan'][i] and all(hex64(e[k]) for k in keys),
             'checkpoint-prior-entry')
    need(all(len({e[k] for e in p['entries']})==p['sequence'] for k in keys),'checkpoint-duplicate-proof')
    return p


def candidate(raw,pin,gpin,m,roster,roster_pin):
    c=checked(raw,pin)
    need(fields(c,'schema','generationSha256','slot','memberSha256','rosterSha256','rosterBytes',
                'candidateOnly','releaseAuthority') and c['schema']=='usct.checkpoint-candidate/v1'
         and (c['generationSha256'],c['slot'],c['memberSha256'],c['rosterSha256'])==
         (gpin,m['slot'],m['memberSha256'],roster_pin) and type(c['rosterBytes']) is int
         and type(roster) is bytes and c['rosterBytes']==len(roster)<=MAX_ROSTER
         and c['candidateOnly'] is True and c['releaseAuthority'] is False,'checkpoint-candidate')
    rows=read_roster(roster,roster_pin)
    # A clean checkpoint is narrower than the independent occurrence comparator.
    need(all(len({r[k] for r in rows})==len(rows) for k in (4,6)),'checkpoint-clean-roster-collision')
    return rows


def independent(raw,pin,g,m,roster_pin,rows):
    i=checked(raw,pin)
    yes=('originalMemberEofVerified','independentMembershipStatusChecked','independentPhysicalOrderChecked')
    no=('roleAuthority','routeAuthority','searchAuthority','releaseEligible')
    need(fields(i,'schema','edition','member','memberSha256','memberBytes','memberCrc32','archiveSha256',
                'comparedRosterSha256','nativeOwners','publisherStatuses','orderedIdentitySha256',
                'nativeCoordinatesSha256',*yes,*no) and i['schema']=='usct.private-independent-native-ordered-census/v1'
         and i['edition']==edition(g['edition']) and i['archiveSha256']==g['archiveSha256']
         and i['comparedRosterSha256']==roster_pin and all(i[k]==m[k] for k in ('member','memberSha256','memberCrc32'))
         and type(i['memberBytes']) is int and i['memberBytes']==m['memberBytes']
         and all(i[k] is True for k in yes) and all(i[k] is False for k in no),'checkpoint-independent')
    statuses=dict(Counter(row[5] for row in rows))
    ident=sha256(b'usct-identity-census-v1\0');coords=sha256(b'usct-coordinates-v1\0')
    for row in rows:
        append(ident,row[:6]);append(coords,row[6])
    need(type(i['nativeOwners']) is int and i['nativeOwners']==len(rows)
         and 'unknown' not in statuses and type(i['publisherStatuses']) is dict
         and all(type(v) is int for v in i['publisherStatuses'].values())
         and i['publisherStatuses']==statuses and i['orderedIdentitySha256']==ident.hexdigest()
         and i['nativeCoordinatesSha256']==coords.hexdigest(),'checkpoint-independent-roster')


def verify_member_checkpoint(generation_bytes,generation_pin,prior_bytes,prior_pin,bundle_bytes,bundle_pin,
        candidate_bytes,roster_bytes,independent_bytes,review_bytes,review_pin,readback_pins):
    """Caller supplies trusted previous-head, independent review and actual storage readback pins.
    No storage IO here. A self-calculated pin is not evidence of remote readback or approval.
    The result remains metadata-only, not a census admission or publication receipt.
    """
    g,members=generation(generation_bytes,generation_pin);p=prior_index(prior_bytes,prior_pin,g,generation_pin)
    need(p['sequence']<len(g['plan']),'checkpoint-complete')
    slot=g['plan'][p['sequence']];m=members[slot];b=checked(bundle_bytes,bundle_pin)
    need(fields(b,'schema','generationSha256','priorSha256','slot','candidateSha256','rosterSha256','independentSha256')
         and b['schema']=='usct.checkpoint-bundle/v1' and (b['generationSha256'],b['priorSha256'],b['slot'])==
         (generation_pin,prior_pin,slot) and all(hex64(b[k]) for k in ('candidateSha256','rosterSha256','independentSha256'))
         and b['candidateSha256']!=b['independentSha256'],'checkpoint-bundle')
    w=checked(review_bytes,review_pin)
    need(fields(w,'schema','generationSha256','priorSha256','bundleSha256','candidateSha256','independentSha256','decision')
         and w['schema']=='usct.checkpoint-review/v1' and (w['generationSha256'],w['priorSha256'],w['bundleSha256'])==
         (generation_pin,prior_pin,bundle_pin) and w['candidateSha256']==b['candidateSha256']
         and w['independentSha256']==b['independentSha256'] and w['decision']=='verified-metadata-only','checkpoint-review')
    entry=dict(slot=slot,bundleSha256=bundle_pin,candidateSha256=b['candidateSha256'],rosterSha256=b['rosterSha256'],
               independentSha256=b['independentSha256'],reviewSha256=review_pin)
    need(type(readback_pins) is dict and readback_pins=={k:v for k,v in entry.items() if k!='slot'},
         'checkpoint-readback')
    rows=candidate(candidate_bytes,b['candidateSha256'],generation_pin,m,roster_bytes,b['rosterSha256'])
    independent(independent_bytes,b['independentSha256'],g,m,b['rosterSha256'],rows)
    need(all(all(e[k]!=v for e in p['entries']) for k,v in entry.items() if k!='slot'),'checkpoint-duplicate-proof')
    return wire(dict(schema=INDEX,generationSha256=generation_pin,sequence=p['sequence']+1,
                     previousSha256=prior_pin,entries=p['entries']+[entry],releaseAuthority=False))


def build_generation_v2(*args, **kwargs):
    """Explicit versioned held-source entrypoint; legacy builder unchanged."""
    from release_checkpoint_held import build_generation_v2 as build
    return build(*args, **kwargs)
