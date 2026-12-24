"""Explicit report-only publisher-current applicability. No default caller.

All input bytes and the separate applicability reviewer pin are supplied by
an independently reviewed caller. This module neither fetches nor publishes.
"""
import re
from datetime import date
from hashlib import sha256
from release_coverage import fields, hex64, load, need, reduce, slots_table, wire

POLICY='usct.release-method-applicability-policy/v1'
REVIEW='usct.release-method-applicability-reviewed-witness/v1'
EVIDENCE='usct.olrc-publisher-current-only/v1'
REPORT='usct.release-coverage-applicability-report/v1'
METHOD='release-point-listing'
STATE='publisher-current-only'
CURRENT='https://uscode.house.gov/download.html'
PRIOR='https://uscode.house.gov/priorreleasepoints.html'
FALSES=('corpusAuthority','censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseAuthority')
KEY=re.compile(r'([1-9][0-9]{1,2})-([1-9][0-9]{0,4})(?:not([1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4}){0,7}))?')


def h(raw):
    return sha256(raw).hexdigest()


def bounded(raw,pin,cap):
    need(type(raw) is bytes and 0<len(raw)<=cap,'applicability-width')
    return load(raw,pin)


def key_parts(key):
    match=KEY.fullmatch(key) if type(key) is str else None
    need(match is not None,'applicability-edition')
    congress,law,excluded=match.groups()
    nums=[int(x) for x in excluded.split('and')] if excluded else []
    need(nums==sorted(set(nums)) and all(n<int(law) for n in nums),'applicability-edition')
    return int(congress),int(law)


def canonical_edition(edition):
    """Two explicit existing contract spellings; raw edition stays bound."""
    need(fields(edition,'release','exclusions') and type(edition['release']) is str and
         type(edition['exclusions']) is list and len(edition['exclusions'])<=8,'applicability-edition')
    release=edition['release']
    prefixed=re.fullmatch(r'pl-([1-9][0-9]{1,2})-([1-9][0-9]{0,4})',release)
    qualified=re.fullmatch(r'([1-9][0-9]{1,2})-([1-9][0-9]{0,4})',release)
    need(prefixed is not None or qualified is not None,'applicability-edition')
    congress,law=(prefixed or qualified).groups()
    pattern=re.compile(r'[1-9][0-9]{0,4}' if prefixed else congress+r'-[1-9][0-9]{0,4}')
    numbers=[]
    for value in edition['exclusions']:
        need(type(value) is str and pattern.fullmatch(value) is not None,'applicability-edition')
        numbers.append(int(value.rsplit('-',1)[-1]))
    need(len(numbers)==len(set(numbers)) and all(n<int(law) for n in numbers),'applicability-edition')
    key=congress+'-'+law+('not'+'and'.join(str(n) for n in sorted(numbers)) if numbers else '')
    key_parts(key)
    return key


def day(value):
    need(type(value) is str and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T00:00:00\.000Z',value) is not None,'applicability-date')
    need(date.fromisoformat(value[:10]).isoformat()==value[:10],'applicability-date')
    return value


def flags(record):
    return record.get('candidateOnly') is True and all(record.get(k) is False for k in FALSES)


def evidence_shape(e,key):
    need(fields(e,'schema','state','edition','dateET','currentSourceUrl','currentListingSha256',
                'priorSourceUrl','priorListingSha256','advertisedPrior','corpusAuthority','releaseAuthority') and
         e['schema']==EVIDENCE and e['state']==STATE and e['edition']==key and
         e['currentSourceUrl']==CURRENT and e['priorSourceUrl']==PRIOR and
         e['corpusAuthority'] is False and e['releaseAuthority'] is False and
         hex64(e['currentListingSha256']) and hex64(e['priorListingSha256']) and
         e['currentListingSha256']!=e['priorListingSha256'],'applicability-evidence')
    previous_day=day(e['dateET'])
    previous_key=key_parts(key)
    rows=e['advertisedPrior']
    need(type(rows) is list and 0<len(rows)<=256,'applicability-prior-roster')
    seen=set()
    for row in rows:
        need(fields(row,'edition','dateET','url'),'applicability-prior-row')
        prior_key=key_parts(row['edition']);prior_day=day(row['dateET'])
        need(row['edition'] not in seen and row['edition']!=key and prior_key<previous_key and
             prior_day<previous_day and row['url']==PRIOR.replace('priorreleasepoints.html','download/'+row['edition']+'.html'),
             'applicability-prior-order')
        seen.add(row['edition']);previous_day=prior_day;previous_key=prior_key


def citation(record,url,digest):
    need(fields(record,'sourceUrl','bytes','sha256') and record['sourceUrl']==url and
         type(record['bytes']) is int and 0<record['bytes']<=2*1024*1024 and
         record['sha256']==digest,'applicability-listing-citation')


def reduce_with_applicability(contract_bytes,contract_pin,metadata_bytes,metadata_pin,witness_bytes,witness_pin,
                              evidence_bytes,evidence_pin,policy_bytes,policy_pin,review_bytes,review_pin):
    """Explicit new envelope; old report, methods and default reducer unchanged.

    The independently supplied review pin approves the exact policy and both
    public HTML metadata citations, and binds the existing current capture to
    the current raw listing. This code does not infer that association or
    issue independent approval. A prior index is not a verified release roster.
    """
    base=reduce(contract_bytes,contract_pin,metadata_bytes,metadata_pin,witness_bytes,witness_pin)
    c=load(contract_bytes,contract_pin);m=load(metadata_bytes,metadata_pin);w=load(witness_bytes,witness_pin)
    e=bounded(evidence_bytes,evidence_pin,65536)
    p=bounded(policy_bytes,policy_pin,8192)
    r=bounded(review_bytes,review_pin,8192)
    key=canonical_edition(c['edition'])
    evidence_shape(e,key)
    required={n:s['member'] for n,s in slots_table(c['slots']).items() if s['requirement']=='required'}
    roster=sorted(required.values());roster_pin=h(wire(roster))
    need(base['methods']['current-listing']=='verified' and base['methods'][METHOD]=='held' and
         base['rosterReconciled'] is False and base['nationalOwnerDenominator'] is None and
         METHOD not in w['methods'],'applicability-method-state')
    # Applicable methods must describe the exact same complete physical roster
    # as the contract's required slots, including case-sensitive appendix names.
    need(all(sorted(c['methodIdentities'][name])==roster for name in ('current-listing','aggregate-inventory')) and
         sorted(m['methods']['current-listing']['identities'])==roster,'applicability-current-roster')
    current_capture=m['methods']['current-listing']['captureSha256']
    need(hex64(current_capture) and w['methods']['current-listing']==current_capture==e['currentListingSha256'],'applicability-current-capture')
    need(fields(p,'schema','contractSha256','generationSha256','edition','method','state','evidenceSha256',
                'currentCaptureSha256','rosterSha256','proofScope','candidateOnly',*FALSES) and
         p['schema']==POLICY and p['proofScope']=='candidate' and flags(p) and
         (p['contractSha256'],p['generationSha256'],wire(p['edition']))==(contract_pin,c['generationSha256'],wire(c['edition'])) and
         (p['method'],p['state'],p['evidenceSha256'],p['currentCaptureSha256'],p['rosterSha256'])==
         (METHOD,STATE,evidence_pin,current_capture,roster_pin),'applicability-policy')
    need(fields(r,'schema','policySha256','contractSha256','generationSha256','evidenceSha256',
                'currentCaptureSha256','rosterSha256','currentListing','priorListing','candidateOnly',*FALSES) and
         r['schema']==REVIEW and flags(r) and
         (r['policySha256'],r['contractSha256'],r['generationSha256'],r['evidenceSha256'],r['currentCaptureSha256'],r['rosterSha256'])==
         (policy_pin,contract_pin,c['generationSha256'],evidence_pin,current_capture,roster_pin),'applicability-review')
    citation(r['currentListing'],CURRENT,e['currentListingSha256'])
    citation(r['priorListing'],PRIOR,e['priorListingSha256'])
    reconciled=base['methods']['aggregate-inventory']=='verified'
    if reconciled:
        need(sorted(m['methods']['aggregate-inventory']['identities'])==roster,'applicability-aggregate-roster')
    denominator=None
    if reconciled and not base['unknownRequiredSlots']:
        qualified=[x for x in base['members'] if x['slot'] in required]
        need(len(qualified)==len(required) and all(x['acquisition']=='verified' and
             x['census'] in ('verified','verified-digest-only') and type(x['ownerCount']) is int and x['ownerCount']>=0 for x in qualified),
             'applicability-census')
        denominator=sum(x['ownerCount'] for x in qualified)
        need(denominator==base['knownOwnerLowerBound'],'applicability-census-count')
    # A distinctly named opt-in envelope: consumers cannot mistake the absent
    # third roster for a verified raw method or legacy reconciliation.
    return dict(schema=REPORT,proofScope='candidate',contractSha256=contract_pin,
                generationSha256=c['generationSha256'],edition=c['edition'],metadataSha256=metadata_pin,
                baseWitnessSha256=witness_pin,baseReportSha256=h(wire(base)),baseReport=base,
                methodApplicability={METHOD:STATE},applicabilityPolicySha256=policy_pin,
                applicabilityEvidenceSha256=evidence_pin,applicabilityReviewSha256=review_pin,
                applicableRosterReconciled=reconciled,applicableNationalOwnerDenominator=denominator,
                candidateOnly=True,**dict.fromkeys(FALSES,False))
