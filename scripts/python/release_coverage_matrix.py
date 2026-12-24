"""Report-only view of externally accepted release coverage metadata; never qualify or publish."""
from collections import Counter,defaultdict
from hashlib import sha256
import re,sys
from release_coverage import (load,wire,fields,need,hex64,slug,slots_table,PHASES,METHODS,STATES,
                              OWNER_KINDS,SCHEMA,DIGEST_REPORT,DIGEST_CENSUS,DIGEST_DOMAIN,
                              PROOF_FIELDS,PROOF_SHA_FIELDS,DIGEST_PROOF,_online_edition,_count_statuses,CAP,_read_cli_input)

REPORT='usct.release-coverage-report/v1'
VIEW='usct.release-coverage-exception-matrix/v1'
CONTEXT='usct.release-coverage-exception-review/v1'
ACQ=('unobserved','missing','held','verified','not-required')
BASE={'schema','edition','proofScope','displayedSlots','requiredMembers','reservedSlots',
      'methods','rosterReconciled','nationalOwnerDenominator','knownOwnerLowerBound',
      'unknownRequiredSlots','ownerDispositions','acquisition','phases','artifactDispositions',
      'members','nonOwnerCoverageProven','releaseAuthority'}
DIGEST_EXTRA={'rawOwnerRowsCount','digestOnlyNativeOwnerCount','verifiedDigestOnlyMemberCount'}

def counts(counter,names):
    return {k:counter[k] for k in names}

def load_terminal(raw,pin):
    # Actor terminal receipts use LF; earlier report-only consumers used no LF.
    # Bind the original exact reviewed bytes before parsing the canonical body.
    need(type(raw) is bytes and 0<len(raw)<=CAP and hex64(pin) and sha256(raw).hexdigest()==pin,
         'matrix-terminal-pin')
    body=raw[:-1] if raw.endswith(b'\n') else raw
    return load(body,sha256(body).hexdigest())

def summarize(contract_raw,contract_pin,report_raw,report_pin,terminal_raw,terminal_pin,context_raw,context_pin):
    c,r,x=(load(raw,pin) for raw,pin in ((contract_raw,contract_pin),(report_raw,report_pin),
                                        (context_raw,context_pin)))
    t=load_terminal(terminal_raw,terminal_pin)
    need(fields(c,'schema','edition','generationSha256','slots','methodIdentities','proofScope') and
         c['schema']==SCHEMA and c['proofScope']=='candidate' and hex64(c['generationSha256']),'matrix-contract')
    need(fields(x,'schema','contractSha256','generationSha256','reportSha256','terminalSha256','historyGateSha256') and
         x['schema']==CONTEXT and (x['contractSha256'],x['generationSha256'],x['reportSha256'],x['terminalSha256'])==
         (contract_pin,c['generationSha256'],report_pin,terminal_pin) and
         (x['historyGateSha256'] is None or hex64(x['historyGateSha256'])),'matrix-review')
    need(fields(t,'schema','phase','stdoutAccepted','stdoutSha256','stderrSha256','exitSha256','priorReportSha256',
                'releaseAuthority','nationalOwnerDenominator','rosterReconciled') and hex64(t['exitSha256']) and
         hex64(t['priorReportSha256']) and t.get('schema') in ('usct.private-release-coverage-member-report-terminal/v1',
         'usct.private-release-coverage-method-report-terminal/v1') and t.get('phase')=='exact-report-only' and
         t.get('stdoutAccepted') is True and t.get('stdoutSha256')==report_pin and
         t.get('stderrSha256')=='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' and
         t.get('releaseAuthority') is False,'matrix-terminal')
    need(type(r) is dict and r.get('schema') in (REPORT,DIGEST_REPORT) and
         set(r)==BASE|(DIGEST_EXTRA if r['schema']==DIGEST_REPORT else set()) and
         r['edition']==c['edition'] and r['proofScope']=='candidate' and
         r['releaseAuthority'] is False and r['nonOwnerCoverageProven'] is False and
         wire(t['nationalOwnerDenominator'])==wire(r['nationalOwnerDenominator']) and
         t.get('rosterReconciled') is r['rosterReconciled'],'matrix-report')
    slots=slots_table(c['slots']);required={k for k,v in slots.items() if v['requirement']=='required'}
    need(type(r['members']) is list and len(r['members'])==len(slots) and
         wire([r['displayedSlots'],r['requiredMembers'],r['reservedSlots']])==wire([len(slots),len(required),len(slots)-len(required)]),
         'matrix-slot-count')
    need(type(r['methods']) is dict and set(r['methods'])==set(METHODS) and
         all(s in ('unobserved','held','verified') for s in r['methods'].values()) and
         r['rosterReconciled'] is all(s=='verified' for s in r['methods'].values()),'matrix-methods')
    grouped=defaultdict(lambda:{'slots':set(),'owners':0,'unknown':False})
    def exception(gate,state,reason,slot=None,owners=None):
        g=grouped[gate,state,reason]
        if slot is not None:g['slots'].add(slot)
        if owners is None:g['unknown']=True
        else:g['owners']+=owners
    for k in METHODS:
        if r['methods'][k]!='verified':exception('method-'+k,r['methods'][k],'reason-unspecified')
    rows=[];seen=set();unknown=[];acq=Counter();kinds=Counter()
    allph={p:Counter() for p in PHASES};raw_count=digest_count=digest_members=0
    for item in r['members']:
        need(type(item) is dict and item.get('slot') in slots and item['slot'] not in seen,'matrix-member')
        key=item['slot'];s=slots[key];seen.add(key)
        st=item.get('census');a=item.get('acquisition');n=item.get('ownerCount');owners=item.get('ownerRows')
        base={'slot','acquisition','census','ownerCount','ownerRows','interpretation'}
        is_digest=st==DIGEST_CENSUS
        need(set(item)==base|({'ownerIdentityDomain','digestCensus'} if is_digest else set()) and
             a in ACQ and st in ('unknown','held','verified','not-applicable',DIGEST_CENSUS) and
             type(owners) is list,'matrix-member-schema')
        acq[a]+=1
        phase_counts=None
        if key not in required:
            need(a=='not-required' and st=='not-applicable' and n is None and not owners and
                 item['interpretation']=='reserved','matrix-reserved')
            coverage='not-applicable'
        else:
            need(a!='not-required' and st!='not-applicable','matrix-required')
            if a!='verified':exception('acquisition',a,'reason-unspecified',key)
            if st in ('unknown','held'):
                need(n is None and not owners and item['interpretation']=='unknown','matrix-unknown')
                unknown.append(key);coverage='unknown'
                exception('census',st,'reason-unspecified',key)
                exception('owner-phases','unknown','census-not-verified',key)
            elif is_digest:
                proof=item['digestCensus'];title=re.fullmatch(r'usc:([1-9][0-9]?)',key)
                need(r['schema']==DIGEST_REPORT and a=='verified' and type(n) is int and n>0 and not owners and
                     item['ownerIdentityDomain']==DIGEST_DOMAIN and item['interpretation']=='owner-bearing' and
                     s['family']=='regular' and s['interpretation']=='owner-bearing' and title is not None and
                     s['member']==f'usc{int(title[1]):02}.xml' and fields(proof,*PROOF_FIELDS) and
                     proof['schema']==DIGEST_PROOF and proof['ownerIdentityDomain']==DIGEST_DOMAIN and
                     proof['edition']==_online_edition(c['edition']) and type(proof['ownerCount']) is int and
                     (proof['slot'],proof['member'],proof['ownerCount'])==(key,s['member'],n) and
                     all(proof[k] is False for k in ('releaseAuthority','roleAuthority','routeAuthority','searchAuthority')) and
                     proof['candidateOnly'] is True,'matrix-digest-only')
                need(type(proof['memberBytes']) is int and 0<proof['memberBytes']<=8*1024**2 and
                     type(proof['memberCrc32']) is str and re.fullmatch('[0-9a-f]{8}',proof['memberCrc32']) and
                     all(hex64(proof[k]) for k in PROOF_SHA_FIELDS) and
                     all(type(proof[k]) is str and re.fullmatch('[0-9a-f]{40}',proof[k]) for k in ('maintainedCommit','maintainedTree')) and
                     _count_statuses(proof['publisherStatuses'],n) and type(proof['rosterBytes']) is int and
                     n*192<proof['rosterBytes']<=min(1024**2,n*384),'matrix-digest-shape')
                digest_count+=n;digest_members+=1;coverage='digest-count-only'
                exception('owner-phases','unknown','digest-only-census',key)
            else:
                need(st=='verified' and a=='verified' and type(n) is int and n==len(owners) and
                     item['interpretation']==s['interpretation'] and
                     (n==0 if s['interpretation']=='publisher-notice' else n>0),'matrix-raw-census')
                raw_count+=n;coverage='raw-owner-rows'
                per={p:Counter() for p in PHASES};ids=set()
                for i,owner in enumerate(owners):
                    need(fields(owner,'owner','ordinal','disposition','phases') and type(owner['ordinal']) is int and
                         owner['ordinal']==i and type(owner['owner']) is str and owner['owner'] not in ids and
                         owner['disposition'] in OWNER_KINDS and type(owner['phases']) is dict and
                         set(owner['phases'])==set(PHASES),'matrix-owner')
                    ids.add(owner['owner']);kinds[owner['disposition']]+=1
                    for phase,cell in owner['phases'].items():
                        need(fields(cell,'state','reason','evidence') and cell['state'] in STATES and slug(cell['reason']),
                             'matrix-cell')
                        state=cell['state'];reason=cell['reason']
                        need((cell['evidence'] is None) if state in ('held','not-run') else hex64(cell['evidence']),
                             'matrix-cell-evidence')
                        per[phase][state]+=1;allph[phase][state]+=1
                        if state in ('held','not-run'):exception(phase,state,reason,key,1)
                phase_counts={p:counts(per[p],STATES) for p in PHASES}
        rows.append(dict(slot=key,member=s['member'],family=s['family'],requirement=s['requirement'],
                         interpretation=item['interpretation'],acquisition=a,census=st,ownerCount=n,
                         phaseCoverage=coverage,phaseCounts=phase_counts))
    need(seen==set(slots) and r['unknownRequiredSlots']==sorted(unknown) and
         wire(r['acquisition'])==wire(counts(acq,ACQ)) and wire(r['ownerDispositions'])==wire(counts(kinds,OWNER_KINDS)) and
         wire(r['phases'])==wire({p:counts(allph[p],STATES) for p in PHASES}),'matrix-report-counts')
    known=raw_count+digest_count
    need(type(r['knownOwnerLowerBound']) is int and r['knownOwnerLowerBound']==known and
         wire(r['nationalOwnerDenominator'])==wire(known if not unknown and r['rosterReconciled'] else None),
         'matrix-denominator')
    if r['schema']==DIGEST_REPORT:
        need(wire([r[k] for k in ('rawOwnerRowsCount','digestOnlyNativeOwnerCount','verifiedDigestOnlyMemberCount')])==
             wire([raw_count,digest_count,digest_members]) and digest_members>0,'matrix-digest-counts')
    else:need(not digest_members,'matrix-digest-unexpected')
    exception('non-owner-coverage','held','not-proven')
    groups=[dict(gate=k[0],state=k[1],reason=k[2],slots=sorted(v['slots']),memberCount=len(v['slots']) if v['slots'] else None,
                 knownAffectedOwners=None if v['unknown'] else v['owners']) for k,v in sorted(grouped.items())]
    result=dict(schema=VIEW,edition=c['edition'],generationSha256=c['generationSha256'],
                contractSha256=contract_pin,reportSha256=report_pin,terminalSha256=terminal_pin,reviewSha256=context_pin,
                historyGateSha256=x['historyGateSha256'],historyReconciliation='not-evaluated',
                methods=r['methods'],rosterReconciled=r['rosterReconciled'],unknownRequiredSlots=sorted(unknown),
                nationalOwnerDenominator=r['nationalOwnerDenominator'],knownOwnerLowerBound=known,
                rawOwnerRowsCount=raw_count,digestOnlyNativeOwnerCount=digest_count,
                members=sorted(rows,key=lambda v:v['slot']),exceptions=groups,benchmark='not-measured',
                reportOnly=True,proofScope='candidate',nonOwnerCoverageProven=False,publicationAuthority=False,
                releaseAuthority=False,censusAuthority=False,roleAuthority=False,
                routeAuthority=False,searchAuthority=False)
    raw=wire(result);need(len(raw)<=2*1024*1024,'matrix-output-cap');return raw

def main(argv):
    if len(argv)!=9:return 2
    try:
        args=[]
        for i in range(1,9,2):args.extend((_read_cli_input(argv[i]),argv[i+1]))
        sys.stdout.buffer.write(summarize(*args));return 0
    except (ValueError,TypeError,KeyError,IndexError,OSError,UnicodeError):
        sys.stderr.write('release-coverage-matrix-held\n');return 31

if __name__=='__main__':raise SystemExit(main(sys.argv))
