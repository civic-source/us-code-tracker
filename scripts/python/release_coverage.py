"""Pure, non-publishing release coverage reducer. Input metadata must be independently pinned."""
from collections import Counter
from hashlib import sha256
import copy,json,os,re,stat,sys

SCHEMA='usct.release-coverage/v2'
WITNESS='usct.release-coverage-reviewed-witness/v1'
CAP=32*1024*1024
PHASES=('identity','operative','credit','notes','route','dom','search','archive','live')
METHODS=('current-listing','release-point-listing','aggregate-inventory')
STATES=('not-run','held','verified','not-applicable')
OWNER_KINDS=('active','publisher-held','unsupported')
SEMANTIC={'operative','credit','notes'}
DEP={'operative':('identity',),'credit':('identity',),'notes':('identity',),'route':('identity',),
     'dom':('identity','operative','credit','notes','route'),'search':('dom',),
     'archive':('dom',),'live':('archive',)}

def need(ok,c):
    if not ok:raise ValueError(c)

def wire(x):
    return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False,ensure_ascii=False).encode('utf-8')

def hex64(s):
    return type(s) is str and re.fullmatch('[0-9a-f]{64}',s) is not None

def slug(s):
    return type(s) is str and re.fullmatch('[a-z0-9][a-z0-9-]{0,63}',s) is not None

def fields(x,*names):
    return type(x) is dict and x.keys()==set(names)

def load(raw,pin):
    need(type(raw) is bytes and 0<len(raw)<=CAP and hex64(pin) and sha256(raw).hexdigest()==pin,'metadata-pin')
    obj=json.loads(raw)
    need(wire(obj)==raw,'metadata-canonical')
    return obj

def slots_table(rows):
    need(type(rows) is list and 0<len(rows)<=256,'slots-width')
    ids={}; members=set()
    for r in rows:
        need(fields(r,'slot','family','requirement','member','interpretation'),'slot-schema')
        s,f,k,m,t=(r[x] for x in ('slot','family','requirement','member','interpretation'))
        # These are syntax rules. No release, title or provision IDs are hardcoded.
        need(type(s) is str and re.fullmatch(r'usc:[1-9][0-9]{0,3}[A-Z]?',s) and s not in ids,'slot-id')
        if f=='reserved':
            need(k=='reserved' and m is None and t=='reserved','reserve')
        else:
            need(f in ('regular','appendix') and k=='required' and t in ('owner-bearing','publisher-notice') and
                 type(m) is str and re.fullmatch(r'usc[0-9]{1,4}[A-Za-z]?\.xml',m) and m.casefold() not in members,'member-id')
            members.add(m.casefold())
        ids[s]=r
    return ids

def observation(expected,rows,keys,approved):
    need(type(rows) is dict and rows.keys()==set(keys),'method-schema')
    states={}
    for name in keys:
        a=expected[name];r=rows[name]
        need(type(a) is list and all(type(x) is str for x in a) and len(a)==len(set(a)) and len(a)<=256,'expected-method-identities')
        need(fields(r,'state','captureSha256','identities') and r['state'] in ('unobserved','held','verified'),'method-state')
        if r['state']!='verified':
            need(r['captureSha256'] is None and r['identities'] is None,'method-unverified-payload')
        else:
            ids=r['identities']
            need(hex64(r['captureSha256']) and approved.get(name)==r['captureSha256'] and type(ids) is list and len(ids)<=256 and all(type(x) is str for x in ids) and
                 len(ids)==len(set(ids)) and set(ids)==set(a),'method-identity-mismatch')
        states[name]=r['state']
    return states

def member_state(r,s,witness):
    need(fields(r,'slot','acquisition','memberBytes','memberCrc32','memberSha256','census','censusSha256','ownerCount','noticeSha256','owners'),'member-schema')
    k=r['acquisition'];c=r['census'];n=r['ownerCount'];rows=r['owners']
    need(type(rows) is list and k in ('unobserved','missing','held','verified','not-required') and
         c in ('unknown','held','verified','not-applicable'),'member-state')
    if s['requirement']=='reserved':
        need(k=='not-required' and c=='not-applicable','reserved-evidence')
    else:need(k!='not-required' and c!='not-applicable','required-evidence')
    if k=='verified':
        need(witness is not None and type(r['memberBytes']) is int and (s['member'],r['memberBytes'],r['memberCrc32'],r['memberSha256'])==
             (witness['member'],witness['memberBytes'],witness['memberCrc32'],witness['memberSha256']), 'unreviewed-or-crossed-member')
    else:
        need(all(r[x] is None for x in ('memberBytes','memberCrc32','memberSha256')) and
             c in ('unknown','held','not-applicable'),'unverified-member')
    if c=='verified':
        need(k=='verified' and hex64(r['censusSha256']) and type(n) is int and n==len(rows),'whole-census-count')
        need(all(fields(x,'owner','ordinal','disposition','phases') and type(x['ordinal']) is int for x in rows),'census-row-schema')
        need(witness['censusSha256']==r['censusSha256'] and type(witness['owners']) is list and
             [dict(owner=x['owner'],ordinal=x['ordinal'],disposition=x['disposition']) for x in sorted(rows,key=lambda y:y['ordinal'])]==witness['owners'] and
             r['noticeSha256']==witness['noticeSha256'],'unreviewed-or-crossed-census')
        if s['interpretation']=='publisher-notice':
            need(n==0 and hex64(r['noticeSha256']),'notice-proof')
        else:need(n>0 and r['noticeSha256'] is None,'owner-bearing-proof')
    else:
        need(n is None and not rows and r['censusSha256'] is None and r['noticeSha256'] is None,'partial-census')

def owner_matrix(row,member,run,evidence,approved,seen):
    need(fields(row,'owner','ordinal','disposition','phases') and type(row['owner']) is str and
         re.fullmatch('[A-Za-z0-9_:/.-]{1,128}',row['owner']) and type(row['ordinal']) is int and
         0<=row['ordinal']<member['ownerCount'] and row['disposition'] in OWNER_KINDS,'owner-schema')
    owner=row['owner'];ordinal=row['ordinal']
    phases=row['phases']
    need(type(phases) is dict and phases.keys()==set(PHASES),'owner-phases')
    for p in PHASES:
        c=phases[p]
        need(fields(c,'state','reason','evidence') and c['state'] in STATES and slug(c['reason']),'cell-schema')
        if c['state'] in ('not-run','held'):
            need(c['evidence'] is None,'unverified-cell-evidence')
            continue
        ref=c['evidence']
        need(hex64(ref) and ref in evidence and ref not in seen,'missing-or-reused-evidence')
        seen.add(ref); e=evidence[ref]
        need(fields(e,'generationSha256','memberSha256','censusSha256','slot','owner','ordinal','phase','kind','receiptSha256','dependsOn','artifact') and
             sha256(wire(e)).hexdigest()==ref and ref in approved and hex64(e['receiptSha256']) and type(e['ordinal']) is int and
             (e['generationSha256'],e['memberSha256'],e['censusSha256'],e['slot'],e['owner'],e['ordinal'],e['phase'])==
             (run,member['memberSha256'],member['censusSha256'],member['slot'],owner,ordinal,p),'crossed-evidence')
        dep_keys=('identity',) if c['state']=='not-applicable' else DEP.get(p,())
        if p=='archive' and e['kind']=='archive-native-complete':dep_keys=(*dep_keys,'search')
        artifact_format={('dom','phase-proof'):'html-route',('search','native-indexed'):'native-index',
                         ('search','native-excluded'):'native-index',('archive','archive-html-only'):'tar-html-only',
                         ('archive','archive-native-complete'):'tar-with-native-index'}.get((p,e['kind']))
        art=e['artifact']
        if artifact_format is None:need(art is None,'nonartifact-proof')
        else:need(fields(art,'format','scope','sha256') and art['scope']=='candidate' and art['format']==artifact_format and hex64(art['sha256']),'artifact-scope-format')
        need(e['dependsOn']==[phases[key]['evidence'] for key in dep_keys] and all(hex64(x) for x in e['dependsOn']),'proof-dependencies')
        if c['state']=='not-applicable':
            need(p in ('credit','notes') and row['disposition']=='active' and e['kind']=='source-proven-absent' and phases['identity']['state']=='verified','inapplicable-without-source')
            continue
        expected={'search':('native-indexed','native-excluded'),'archive':('archive-html-only','archive-native-complete'),'live':()}.get(p,('phase-proof',))
        need(e['kind'] in expected,'wrong-evidence-kind-or-scope')
        need(row['disposition']=='active' or p=='identity','unsupported-owner-advanced')
        for dep in dep_keys:
            need(phases[dep]['state']=='verified' or (dep in SEMANTIC and phases[dep]['state']=='not-applicable'),'phase-dependency')
    return dict((p,phases[p]['state']) for p in PHASES)

def _reduce_v2(contract_bytes,contract_pin,metadata_bytes,metadata_pin,witness_bytes,witness_pin):
    c=load(contract_bytes,contract_pin);m=load(metadata_bytes,metadata_pin);w=load(witness_bytes,witness_pin)
    need(fields(c,'schema','edition','generationSha256','slots','methodIdentities','proofScope') and c['schema']==SCHEMA and c['proofScope']=='candidate' and
         fields(c['edition'],'release','exclusions') and slug(c['edition']['release']) and
         type(c['edition']['exclusions']) is list and all(slug(x) for x in c['edition']['exclusions']) and
         c['edition']['exclusions']==sorted(set(c['edition']['exclusions'])) and hex64(c['generationSha256']),'contract-schema')
    need(fields(m,'schema','contractSha256','generationSha256','edition','methods','members','evidence') and m['schema']==SCHEMA and
         (m['contractSha256'],m['generationSha256'],m['edition'])==(contract_pin,c['generationSha256'],c['edition']),'metadata-generation')
    s=slots_table(c['slots']);expected=c['methodIdentities']
    required={k for k,v in s.items() if v['requirement']=='required'}
    need(type(expected) is dict and expected.keys()==set(METHODS) and
         type(expected['aggregate-inventory']) is list and all(type(x) is str for x in expected['aggregate-inventory']) and
         set(expected['aggregate-inventory'])=={s[k]['member'] for k in required},'aggregate-contract')
    need(fields(w,'schema','contractSha256','generationSha256','methods','members','approvedEvidence') and w['schema']==WITNESS and
         (w['contractSha256'],w['generationSha256'])==(contract_pin,c['generationSha256']) and
         type(w['methods']) is dict and w['methods'].keys()<=set(METHODS) and all(hex64(x) for x in w['methods'].values()) and
         type(w['members']) is dict and w['members'].keys()<=required and type(w['approvedEvidence']) is list and
         all(hex64(x) for x in w['approvedEvidence']) and w['approvedEvidence']==sorted(set(w['approvedEvidence'])),'witness-scope')
    for key,v in w['members'].items():
        need(fields(v,'member','memberBytes','memberCrc32','memberSha256','censusSha256','noticeSha256','owners') and
             v['member']==s[key]['member'] and type(v['memberBytes']) is int and 0<v['memberBytes']<=512*1024*1024 and
             type(v['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',v['memberCrc32']) and hex64(v['memberSha256']),'witness-member')
        need((v['censusSha256'] is None and v['noticeSha256'] is None and v['owners'] is None) or
             (hex64(v['censusSha256']) and type(v['owners']) is list and all(fields(o,'owner','ordinal','disposition') and
              type(o['owner']) is str and type(o['ordinal']) is int and o['ordinal']==i and o['disposition'] in OWNER_KINDS
              for i,o in enumerate(v['owners'])) and len({o['owner'] for o in v['owners']})==len(v['owners']) and
              (v['noticeSha256'] is None or hex64(v['noticeSha256']))),'witness-census')
    methods=observation(expected,m['methods'],METHODS,w['methods'])
    approved=set(w['approvedEvidence'])
    need(type(m['members']) is dict and m['members'].keys()==s.keys() and type(m['evidence']) is dict,'slot-roster')
    a=Counter();kinds=Counter();cell={p:Counter() for p in PHASES};seen=set();unknown=[];summary=[]
    known=0;artifacts=Counter()
    for key,r in sorted(m['members'].items()):
        member_state(r,s[key],w['members'].get(key));need(r['slot']==key,'member-slot')
        a[r['acquisition']]+=1
        if key in required and r['census']!='verified':unknown.append(key)
        if r['census']=='verified':known+=r['ownerCount']
        ids=set();ords=set()
        for row in r['owners']:
            result=owner_matrix(row,r,c['generationSha256'],m['evidence'],approved,seen)
            need(row['owner'] not in ids and row['ordinal'] not in ords,'duplicate-owner-occurrence')
            ids.add(row['owner']);ords.add(row['ordinal']);kinds[row['disposition']]+=1
            for p,state in result.items():
                cell[p][state]+=1
                if p in ('search','archive') and state=='verified':artifacts[m['evidence'][row['phases'][p]['evidence']]['kind']]+=1
        summary.append(dict(slot=key,acquisition=r['acquisition'],census=r['census'],ownerCount=r['ownerCount'],
                            ownerRows=sorted(r['owners'],key=lambda row:row['ordinal']),
                            interpretation=s[key]['interpretation'] if r['census']=='verified' or key not in required else 'unknown'))
    need(seen==m['evidence'].keys(),'unused-evidence')
    complete=not unknown and all(x=='verified' for x in methods.values())
    return dict(schema='usct.release-coverage-report/v1',edition=c['edition'],
                proofScope=c['proofScope'],displayedSlots=len(s),requiredMembers=len(required),reservedSlots=len(s)-len(required),methods=methods,
                rosterReconciled=all(x=='verified' for x in methods.values()),
                nationalOwnerDenominator=known if complete else None,knownOwnerLowerBound=known,unknownRequiredSlots=unknown,
                ownerDispositions={k:kinds[k] for k in OWNER_KINDS},
                acquisition={k:a[k] for k in ('unobserved','missing','held','verified','not-required')},
                phases={p:{k:cell[p][k] for k in STATES} for p in PHASES},
                artifactDispositions={k:artifacts[k] for k in ('native-indexed','native-excluded','archive-html-only','archive-native-complete')},members=summary,nonOwnerCoverageProven=False,releaseAuthority=False)


DIGEST_SCHEMA='usct.release-coverage/v3'
DIGEST_WITNESS='usct.release-coverage-reviewed-witness/v2'
DIGEST_REPORT='usct.release-coverage-report/v2'
DIGEST_CENSUS='verified-digest-only'
DIGEST_DOMAIN='usct-native-owner-id-v1'
DIGEST_PROOF='usct.private-digest-census-association/v1'
DIGEST_STATUSES={'active','omitted','repealed','transferred','reserved'}
RAW_UUID=re.compile(r'id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')
PROOF_SHA_FIELDS=('archiveSha256','memberSha256','orderedIdentitySha256','nativeCoordinatesSha256',
                  'rosterSha256','manifestSha256','attemptSha256','diagnosticSha256',
                  'expectedReceiptSha256','reviewSha256')
UNIQUE_PROOF_FIELDS=('manifestSha256','attemptSha256','diagnosticSha256','expectedReceiptSha256',
                     'reviewSha256','rosterSha256','memberSha256','orderedIdentitySha256','nativeCoordinatesSha256')
PROOF_FIELDS=(*PROOF_SHA_FIELDS,'schema','slot','edition','member','memberBytes','memberCrc32',
              'ownerIdentityDomain','ownerCount','publisherStatuses','rosterBytes','maintainedCommit',
              'maintainedTree','candidateOnly','releaseAuthority','roleAuthority','routeAuthority','searchAuthority')


def _count_statuses(statuses,count):
    return (type(count) is int and 0<count<=4096 and type(statuses) is dict and statuses and
            set(statuses)<=DIGEST_STATUSES and all(type(v) is int and v>0 for v in statuses.values())
            and sum(statuses.values())==count)


def _online_edition(edition):
    need(fields(edition,'release','exclusions'),'digest-edition')
    release=edition['release'];exclusions=edition['exclusions']
    need(type(release) is str and re.fullmatch(r'[1-9][0-9]{0,2}-[1-9][0-9]{0,4}',release),'digest-edition')
    congress=release.split('-')[0]
    need(type(exclusions) is list and all(type(s) is str and re.fullmatch(congress+r'-[1-9][0-9]{0,4}',s)
         for s in exclusions),'digest-edition')
    return 'Online@'+release+('not'+'and'.join(s.split('-')[1] for s in exclusions) if exclusions else '')


def _check_digest_proof(proof,slot,contract,member,witness):
    title=re.fullmatch(r'usc:([1-9][0-9]?)',slot['slot'])
    need(title is not None and slot['member']==f'usc{int(title[1]):02}.xml','digest-slot-member')
    need(fields(proof,*PROOF_FIELDS) and proof['schema']==DIGEST_PROOF and proof['slot']==slot['slot']
         and slot['family']=='regular' and slot['interpretation']=='owner-bearing'
         and proof['edition']==_online_edition(contract['edition']) and proof['ownerIdentityDomain']==DIGEST_DOMAIN
         and proof['candidateOnly'] is True and proof['releaseAuthority'] is proof['roleAuthority']
         is proof['routeAuthority'] is proof['searchAuthority'] is False,'digest-proof-scope')
    need((proof['member'],proof['memberBytes'],proof['memberCrc32'],proof['memberSha256'])==
         (slot['member'],member['memberBytes'],member['memberCrc32'],member['memberSha256'])==
         (witness['member'],witness['memberBytes'],witness['memberCrc32'],witness['memberSha256']),'digest-proof-source')
    need(type(proof['memberBytes']) is int and 0<proof['memberBytes']<=8*1024**2 and
         type(proof['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',proof['memberCrc32']) and
         all(hex64(proof[k]) for k in PROOF_SHA_FIELDS) and
         all(type(proof[k]) is str and re.fullmatch('[0-9a-f]{40}',proof[k]) for k in ('maintainedCommit','maintainedTree')) and
         _count_statuses(proof['publisherStatuses'],proof['ownerCount']) and
         type(proof['rosterBytes']) is int and
         proof['ownerCount']*192<proof['rosterBytes']<=min(1024**2,proof['ownerCount']*384),'digest-proof-shape')


def _digest_census_proof(slot,contract,row,witness):
    need(fields(row,'slot','acquisition','memberBytes','memberCrc32','memberSha256','census',
                'censusSha256','ownerCount','noticeSha256','owners') and row['slot']==slot['slot'] and
         row['acquisition']=='verified' and row['owners']==[] and row['noticeSha256'] is None,'digest-member-rows')
    need(fields(witness,'member','memberBytes','memberCrc32','memberSha256','censusSha256','noticeSha256','owners','digestCensus')
         and witness['owners'] is None and witness['noticeSha256'] is None,'digest-witness-rows')
    proof=witness['digestCensus']
    _check_digest_proof(proof,slot,contract,row,witness)
    need(type(row['ownerCount']) is int and row['ownerCount']==proof['ownerCount'] and
         row['censusSha256']==witness['censusSha256']==sha256(wire(proof)).hexdigest(),'digest-witness-binding')
    return proof


def _normalize_digest_inputs(contract,metadata,witness):
    # The legacy reducer retains sole authority for raw owner rows and phase evidence.
    need(fields(metadata,'schema','contractSha256','generationSha256','edition','methods','members','evidence')
         and fields(witness,'schema','contractSha256','generationSha256','methods','members','approvedEvidence'),
         'digest-envelope')
    slots=slots_table(contract.get('slots'))
    need(type(metadata['members']) is dict and metadata['members'].keys()==slots.keys() and
         type(witness['members']) is dict,'digest-slot-roster')
    norm_m,norm_w=copy.deepcopy(metadata),copy.deepcopy(witness)
    norm_m['schema']=SCHEMA;norm_w['schema']=WITNESS
    proofs={};used={k:set() for k in UNIQUE_PROOF_FIELDS}
    for key,row in metadata['members'].items():
        need(type(row) is dict and type(row.get('owners')) is list,'digest-member-rows')
        if row.get('census')!=DIGEST_CENSUS:
            need(all(type(o) is dict and type(o.get('owner')) is str and RAW_UUID.fullmatch(o['owner'])
                     for o in row['owners']),'digest-raw-uuid-required')
            continue
        proof=_digest_census_proof(slots[key],contract,row,witness['members'].get(key))
        for field,seen in used.items():
            need(proof[field] not in seen,'digest-proof-reused')
            seen.add(proof[field])
        proofs[key]=proof
        norm_m['members'][key].update(census='unknown',censusSha256=None,ownerCount=None)
        norm_w['members'][key].update(censusSha256=None)
        del norm_w['members'][key]['digestCensus']
    need(bool(proofs),'digest-no-member')
    return wire(norm_m),wire(norm_w),proofs


def _digest_report(report,proofs):
    raw_count=report['knownOwnerLowerBound']
    digest_count=sum(p['ownerCount'] for p in proofs.values())
    need(set(proofs)<=set(report['unknownRequiredSlots']),'digest-not-unknown')
    report['unknownRequiredSlots']=[key for key in report['unknownRequiredSlots'] if key not in proofs]
    for row in report['members']:
        if row['slot'] in proofs:
            proof=proofs[row['slot']]
            need(row['census']=='unknown' and row['ownerRows']==[] and row['ownerCount'] is None,'digest-report-rows')
            row.update(census=DIGEST_CENSUS,ownerCount=proof['ownerCount'],interpretation='owner-bearing',
                       ownerIdentityDomain=DIGEST_DOMAIN,digestCensus=copy.deepcopy(proof))
    report.update(schema=DIGEST_REPORT,rawOwnerRowsCount=raw_count,digestOnlyNativeOwnerCount=digest_count,
                  verifiedDigestOnlyMemberCount=len(proofs),knownOwnerLowerBound=raw_count+digest_count)
    report['nationalOwnerDenominator']=report['knownOwnerLowerBound'] if (
        not report['unknownRequiredSlots'] and report['rosterReconciled']) else None
    return report


def reduce(contract_bytes,contract_pin,metadata_bytes,metadata_pin,witness_bytes,witness_pin):
    """Reduce independently pinned candidate metadata; no reads or publication authority.

    The witness pin is external review evidence, not a self-generated approval.
    Digest-only census facts are member counts, never owner rows or phase proof.
    """
    c,m,w=load(contract_bytes,contract_pin),load(metadata_bytes,metadata_pin),load(witness_bytes,witness_pin)
    need(type(c) is dict and type(m) is dict and type(w) is dict,'metadata-envelope')
    if m.get('schema')==SCHEMA and w.get('schema')==WITNESS:
        return _reduce_v2(contract_bytes,contract_pin,metadata_bytes,metadata_pin,witness_bytes,witness_pin)
    need(m.get('schema')==DIGEST_SCHEMA and w.get('schema')==DIGEST_WITNESS,'digest-version')
    need(c.get('schema')==SCHEMA and fields(c.get('edition'),'release','exclusions'),'contract-schema')
    norm_m,norm_w,proofs=_normalize_digest_inputs(c,m,w)
    report=_reduce_v2(contract_bytes,contract_pin,norm_m,sha256(norm_m).hexdigest(),norm_w,sha256(norm_w).hexdigest())
    return _digest_report(report,proofs)


def _read_cli_input(path):
    # Read only regular metadata, without following symlinks or blocking on a FIFO.
    flags=os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC
    with os.fdopen(os.open(path,flags),'rb') as stream:
        before=os.fstat(stream.fileno())
        need(stat.S_ISREG(before.st_mode) and 0<before.st_size<=CAP,'metadata-file')
        raw=stream.read(before.st_size+1)
        after=os.fstat(stream.fileno())
        need(len(raw)==before.st_size and
             (before.st_size,before.st_mtime_ns,before.st_ctime_ns)==
             (after.st_size,after.st_mtime_ns,after.st_ctime_ns),'metadata-file-change')
    return raw


def main(argv):
    """Emit canonical reducer bytes for one detached batch; never publish or advance a head."""
    usage=('Usage: release_coverage.py CONTRACT.json CONTRACT_SHA256 METADATA.json '
           'METADATA_SHA256 WITNESS.json WITNESS_SHA256\n')
    if argv==['--help']:
        sys.stdout.write(usage)
        return 0
    if len(argv)!=6 or not all(hex64(pin) for pin in argv[1::2]):
        sys.stderr.write(usage)
        return 2
    try:
        args=[]
        for path,pin in zip(argv[::2],argv[1::2]):
            args.extend((_read_cli_input(path),pin))
        report=wire(reduce(*args))
    except (OSError,ValueError,TypeError,KeyError,RecursionError,OverflowError):
        sys.stderr.write('release-coverage-held\n')
        return 1
    sys.stdout.buffer.write(report)
    return 0


if __name__=='__main__':
    raise SystemExit(main(sys.argv[1:]))
