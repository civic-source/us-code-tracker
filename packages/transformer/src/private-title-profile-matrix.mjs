import { Buffer } from 'node:buffer';
/** Private source-profile matrix. No build, grants, or default import integration. */
import { createHash } from 'node:crypto';
import { decodeDetachedOwner } from './owned-owner-frame.js';
import { projectPrivateNeutralNotesAst } from './private-neutral-notes-ast.js';
import { projectOrderedNotesChildren,projectDatedEditorialNotes,projectActOnlyDerivationNotes,
  projectGroupedNotesWrapper } from './candidate-typed-notes.js';
const LANES=['operative','credit','notes','label'];
const CAPS={plan:1<<20, observed:8<<20, frame:96<<10, lane:32<<10, owners:4096};
const SHA=/^[0-9a-f]{64}$/;
const ID=/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const XML_S=/^[ \t\r\n]*$/;
const H=s=>createHash('sha256').update(s).digest('hex');
const valid=(x,re)=>typeof x==='string'&&re.exec(x)?.[0]===x;
const exact=(o,ks)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
function need(x){if(!x)throw new Error('private-title-profile-matrix-held');}
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function bounded(raw,sha,cap){
  need(typeof raw==='string'&&Buffer.byteLength(raw)>0&&Buffer.byteLength(raw)<=cap&&valid(sha,SHA)&&H(raw)===sha);
  const x=JSON.parse(raw); need(JSON.stringify(x)===raw);return x;
}
function node(name,raw){
  need(exact(raw,[name,':@'])&&Array.isArray(raw[name])&&object(raw[':@']));
  return [raw[name],raw[':@']];
}
const elements=items=>items.filter(x=>!(exact(x,['#text'])&&valid(x['#text'],XML_S)));
function neutralProvenance(e,s,protectedIds,protectedIdentifiers){
  const ids=new Set(protectedIds);
  let found=0;
  // Reject every other occurrence of reserved identity, even within ignored lanes.
  // Whole-title uniqueness still comes from the pre-pinned native roster/oracle.
  const visit=(items,depth)=>{
    for(const raw of items){
      if(exact(raw,['#text']))continue;
      need(object(raw));
      const tag=Object.keys(raw).find(k=>k!==':@');
      const [children,a]=node(tag,raw);
      const foldedTag=tag.toLowerCase();
      if(foldedTag==='notes'){need(tag==='notes'&&depth===0);found++;}
      need(foldedTag!=='section');
      for(const [k,v] of Object.entries(a)){
        const folded=k.toLowerCase();
        if(folded==='@_id'){
          need(k==='@_id'&&valid(v,ID)&&!ids.has(v));ids.add(v);
        }
        if(folded==='@_identifier')need(k==='@_identifier'&&!protectedIdentifiers.has(v));
      }
      visit(children,depth+1);
    }
  };
  need(e.attrs['@_id']===s.owner&&e.attrs['@_identifier']===s.identifier&&
     !Object.keys(e.attrs).some(k=>{
       const folded=k.toLowerCase();
       return folded==='@_status'||(folded==='@_id'||folded==='@_identifier')&&k!==folded;
     }));
  visit(e.children,0);
  return found;
}
function notes(e,s,protectedIds,protectedIdentifiers){
  const found=neutralProvenance(e,s,protectedIds,protectedIdentifiers);
  const children=elements(e.children);
  const wrappers=children.filter(x=>Object.hasOwn(x,'notes'));
  need(wrappers.length===found&&found<=1);
  if(!found){need(s.notesSlot===null);return null;}
  const raw=wrappers[0];
  need(children.indexOf(raw)===s.notesSlot);
  const [body]=node('notes',raw);
  const blocks=elements(body);
  const topics=blocks.map(x=>node('note',x)[1]['@_topic']).join(' ');
  const owner={section:e.children,':@':e.attrs};
  if(topics==='derivation'){
    const [parts]=node('note',blocks[0]);const p=elements(parts).find(x=>Object.hasOwn(x,'p'));
    need(p!==undefined);
    const [runs]=node('p',p);
    const refs=runs.filter(x=>Object.hasOwn(x,'ref')).map(x=>node('ref',x)[1]['@_href']);
    if(refs.length===1&&refs[0]?.startsWith('/us/act/'))
      return ['act-only',projectActOnlyDerivationNotes(owner)];
    if(refs.length===2&&refs[0]?.startsWith('/us/act/')&&refs[1]?.startsWith('/us/stat/'))
      return ['ordinary',projectOrderedNotesChildren([raw])];
  }
  if(topics==='statutoryNotes effectiveDate'){
    const [parts]=node('note',blocks[1]);
    const [runs,attrs]=node('p',elements(parts)[1]);
    if(exact(attrs,['@_class','@_style'])&&attrs['@_class']==='indent0'&&attrs['@_style']==='-uslm-lc:I21'||
       Object.keys(attrs).length===0&&elements(runs).some(x=>Object.hasOwn(x,'quotedContent')))
      return ['ordinary',projectOrderedNotesChildren([raw])];
  }
  if(topics==='derivation editorialNotes amendments'||topics==='derivation editorialNotes referencesInText amendments')
    return ['dated',projectDatedEditorialNotes(owner)];
  if(topics==='derivation statutoryNotes shortTitleOfAmendment')
    return ['derivation-statutory-short-title-v1',projectGroupedNotesWrapper(raw,'derivation-statutory-short-title-v1')];
  if(topics==='derivation editorialNotes amendments statutoryNotes effectiveDateOfAmendment')
    return ['derivation-mixed-effective-amendment-v1',projectGroupedNotesWrapper(raw,'derivation-mixed-effective-amendment-v1')];
  need(false);
}
const CENSUS_STATUS=new Map([['active','undeclared'],['omitted','omitted'],['repealed','repealed'],
  ['transferred','transferred'],['reserved','reserved']]);
const CENSUS_ROLE=new Set(['ordinary-flat','ordinary-numbered','ordinary-nested','notice-only',
  'status-notice-with-notes','unsupported','ambiguous','unseen']);
const strictSorted=v=>JSON.stringify(v,(_k,o)=>object(o)?
  Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
// Python's maintained census uses ensure_ascii=True; preserve its exact hash wire.
const asciiWire=v=>JSON.stringify(v).replace(/[\x7f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const domain=(name,v)=>H(name+'\0'+asciiWire(v));
function censusRows(raw,receiptRaw,receiptPin,p){
  const r=bounded(receiptRaw,receiptPin,4096);
  need(exact(r,['schema','edition','member','memberSha256','memberBytes','memberCrc32','archiveSha256',
    'comparedRosterSha256','originalMemberEofVerified','independentMembershipStatusChecked',
    'independentPhysicalOrderChecked','nativeOwners','publisherStatuses','orderedIdentitySha256',
    'nativeCoordinatesSha256','roleAuthority','routeAuthority','searchAuthority','releaseEligible'])&&
    r.schema==='usct.private-independent-native-ordered-census/v1'&&strictSorted(r)===receiptRaw&&
    r.edition===p.edition&&r.member===p.member&&r.memberSha256===p.memberSha256&&
    r.comparedRosterSha256===p.rosterSha256&&valid(r.archiveSha256,SHA)&&
    valid(r.memberCrc32,/^[0-9a-f]{8}$/)&&Number.isInteger(r.memberBytes)&&r.memberBytes>0&&r.memberBytes<=16*(1<<20)&&
    ['originalMemberEofVerified','independentMembershipStatusChecked','independentPhysicalOrderChecked'].every(k=>r[k]===true)&&
    ['roleAuthority','routeAuthority','searchAuthority','releaseEligible'].every(k=>r[k]===false)&&
    Number.isInteger(r.nativeOwners)&&r.nativeOwners===p.rows.length&&
    typeof raw==='string'&&Buffer.byteLength(raw)>0&&Buffer.byteLength(raw)<=CAPS.plan&&raw.endsWith('\n')&&
    H(raw)===r.comparedRosterSha256);
  const lines=raw.slice(0,-1).split('\n');
  need(lines.length===r.nativeOwners);
  let previous=[-1,-1];
  const counts=new Map(),owners=new Set(),coordinates=new Set();
  const ih=createHash('sha256').update('usct-identity-census-v1\0');
  const ch=createHash('sha256').update('usct-coordinates-v1\0');
  function append(d,value){
    const raw=Buffer.from(JSON.stringify(value));const n=Buffer.alloc(4);n.writeUInt32BE(raw.length);
    d.update(n).update(raw);
  }
  const rows=lines.map(line=>{
    need(Buffer.byteLength(line)+1<=384);
    const x=JSON.parse(line);
    need(Array.isArray(x)&&x.length===8&&JSON.stringify(x)===line&&
      [x[0],x[1]].every(v=>Number.isInteger(v)&&v>=0&&v<=CAPS.owners)&&
      (x[0]>previous[0]||x[0]===previous[0]&&x[1]>previous[1])&&x[2]==='native'&&
      [x[3],x[4],x[6]].every(v=>valid(v,SHA))&&CENSUS_STATUS.has(x[5])&&CENSUS_ROLE.has(x[7])&&
      !owners.has(x[3])&&!coordinates.has(x[6]));
    previous=x.slice(0,2);owners.add(x[3]);coordinates.add(x[6]);counts.set(x[5],(counts.get(x[5])??0)+1);
    append(ih,x.slice(0,6));append(ch,x[6]);
    return x;
  });
  need(ih.digest('hex')===r.orderedIdentitySha256&&ch.digest('hex')===r.nativeCoordinatesSha256&&
       strictSorted(Object.fromEntries(counts))===strictSorted(r.publisherStatuses));
  return rows;
}

const NS='http://xml.house.gov/schemas/uslm/1.0 ';
function exactCoordinates(s,rr,prefix){
  const c=s.coordinates;
  need(Array.isArray(c)&&c.length===s.ancestors.length+3&&
    c.every(v=>Array.isArray(v)&&v.length===4&&typeof v[0]==='string'&&v[0].length<=96&&
      Number.isInteger(v[1])&&v[1]>=0&&v[1]<=300000&&
      v.slice(2).every(x=>x===null||typeof x==='string'&&x.length<=160)));
  const [root,main,title]=c, last=c[c.length-1];
  need(root[0]===NS+'uscDoc'&&root[1]===0&&root[2]===prefix&&main[0]===NS+'main'&&main[1]<=1&&
       title[0]===NS+'title'&&title[1]===0&&title[2]===prefix&&c[3][1]===rr[0]&&
       last[0]===NS+'section'&&last[2]===s.identifier&&last[3]===s.owner&&
       s.ancestors.every(([role,identifier,id],i)=>c[i+2][0]===NS+role&&c[i+2][2]===identifier&&c[i+2][3]===id)&&
       domain('usct-large-coordinate-v1',c)===rr[6]);
}

function shape(s,i,title){
  need(exact(s,['ordinal','owner','identifier','status','physical','sourceRoleClass','coordinates','frameSha256','coordinateSha256','ancestors','notesSlot','expected'])&&
    s.ordinal===i&&valid(s.owner,ID)&&(s.identifier===null||typeof s.identifier==='string'&&s.identifier.length>0&&
       s.identifier.length<=160&&!s.identifier.includes('\0'))&&
    [...CENSUS_STATUS.values()].includes(s.status)&&CENSUS_ROLE.has(s.sourceRoleClass)&&
    Array.isArray(s.physical)&&s.physical.length===2&&s.physical.every(v=>Number.isInteger(v)&&v>=0&&v<=CAPS.owners)&&
    valid(s.coordinateSha256,SHA)&&(s.frameSha256===null||valid(s.frameSha256,SHA))&&
    (s.notesSlot===null||Number.isInteger(s.notesSlot)&&s.notesSlot>=0&&s.notesSlot<=63)&&
    Array.isArray(s.ancestors)&&s.ancestors.length>=1&&s.ancestors.length<=(s.frameSha256===null&&object(s.expected)&&LANES.every(k=>s.expected[k]===null)?37:8)&&
    s.ancestors.every(x=>Array.isArray(x)&&x.length===3&&['title','chapter','subtitle','division','subdivision','part','subpart','subchapter','article'].includes(x[0])&&
       (x[1]===null||typeof x[1]==='string'&&x[1].length<=160)&&
       (x[2]===null||typeof x[2]==='string'&&x[2].length<=160))&&
    s.ancestors[0][0]==='title'&&s.ancestors[0][1]==='/us/usc/t'+title&&
    new Set([s.owner,...s.ancestors.map(x=>x[2]).filter(x=>valid(x,ID))]).size===
       1+s.ancestors.filter(x=>valid(x[2],ID)).length&&exact(s.expected,LANES)&&
    LANES.every(k=>s.expected[k]===null||s.expected[k]==='absent'||valid(s.expected[k],SHA)));
}
/** All inputs are exact detached independently pinned bytes, never built from each other.
 * Other roles are already normalized by independent per-lane reviewed paths; this is
 * their equality join only. It cannot qualify roles or assert whole-source completeness.
 */
export function privateTitleProfileMatrix(planRaw,planPin,observedRaw,observedPin,rosterRaw,censusRaw,censusPin){
  return reduceMatrix(planRaw,planPin,observedRaw,observedPin,rosterRaw,censusRaw,censusPin);
}
function reduceMatrix(planRaw,planPin,observedRaw,observedPin,rosterRaw,censusRaw,censusPin,readerBindings=new Map()){
  const p=bounded(planRaw,planPin,CAPS.plan), a=bounded(observedRaw,observedPin,CAPS.observed);
  need(exact(p,['schema','title','member','memberSha256','edition','rosterSha256','rows'])&&
    p.schema==='usct.private-title-profile-plan/v1'&&Number.isInteger(p.title)&&p.title>=1&&p.title<=99&&
    p.member==='usc'+String(p.title).padStart(2,'0')+'.xml'&&valid(p.memberSha256,SHA)&&valid(p.rosterSha256,SHA)&&
    valid(p.edition,/^Online@[1-9][0-9]{1,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4}){0,7})?$/)&&
    exact(a,['schema','memberSha256','rosterSha256','edition','rows'])&&a.schema==='usct.private-title-profile-observation/v1'&&
    p.memberSha256===a.memberSha256&&p.rosterSha256===a.rosterSha256&&p.edition===a.edition&&
    Array.isArray(p.rows)&&p.rows.length>0&&p.rows.length<=CAPS.owners&&Array.isArray(a.rows)&&a.rows.length===p.rows.length);
  const roster=censusRows(rosterRaw,censusRaw,censusPin,p);
  const u=new Set(), coordinates=new Set(), identifiers=new Map();
  p.rows.forEach((s,i)=>{
    shape(s,i,p.title);
    const rr=roster[i];
    exactCoordinates(s,rr,'/us/usc/t'+p.title);
    need(s.physical[0]===rr[0]&&s.physical[1]===rr[1]&&
         domain('usct-native-owner-id-v1',s.owner)===rr[3]&&
         domain('usct-native-locator-v1',s.identifier)===rr[4]&&s.status===CENSUS_STATUS.get(rr[5])&&
         s.coordinateSha256===rr[6]&&s.sourceRoleClass===rr[7]&&
         !u.has(s.owner)&&!coordinates.has(s.coordinateSha256));
    u.add(s.owner);coordinates.add(s.coordinateSha256);
    identifiers.set(s.identifier,(identifiers.get(s.identifier)??0)+1);
  });
  const protectedIds=new Set(u),protectedIdentifiers=new Set();
  for(const s of p.rows){
    if(typeof s.identifier==='string')protectedIdentifiers.add(s.identifier);
    for(const part of s.coordinates.slice(0,-1)){
      if(valid(part[3],ID))protectedIds.add(part[3]);
      if(typeof part[2]==='string')protectedIdentifiers.add(part[2]);
    }
  }
  const rows=p.rows.map((s,i)=>{
    const supported=s.status==='undeclared'&&identifiers.get(s.identifier)===1&&
      s.ancestors.every(x=>valid(x[2],ID))&&
      valid(s.identifier,new RegExp('^/us/usc/t'+p.title+'/s[1-9][0-9]*[a-z]?$'))&&s.ancestors.length===2&&
      s.ancestors[1][0]==='chapter'&&valid(s.ancestors[1][1],new RegExp('^/us/usc/t'+p.title+'/ch[1-9][0-9]*[a-z]?$'));
    const x=a.rows[i];
    need(exact(x,['ordinal','owner','scopeSha256','frame','lanes'])&&x.ordinal===i&&x.owner===s.owner&&
         x.scopeSha256===H(JSON.stringify(s))&&exact(x.lanes,['operative','credit','label']));
    let profile=null;
    const checkLane=k=>{
      const expected=s.expected[k];
      if(expected===null)return 'not-examined';
      if(!supported)return 'held';
      try{
        if(k==='notes'){
          need(typeof x.frame==='string'&&Buffer.byteLength(x.frame)<=CAPS.frame&&H(x.frame)===s.frameSha256);
          const reader=readerBindings.get(i);
          if(reader?.abi===GENERIC_NOTES){
            // Explicit opt-in ABI; never fall back to a legacy topic projector after a generic hold.
            const projection=projectPrivateNeutralNotesAst(x.frame,{scopeRaw:reader.scopeRaw,scopeSha256:reader.scopeSha256,
              ancestors:s.ancestors,wrapperSlot:s.notesSlot});
            profile=GENERIC_NOTES;
            return Buffer.byteLength(projection)===reader.modelBytes&&H(projection)===expected?'matched':'held';
          }
          const selected=notes(decodeDetachedOwner(x.frame,{batchOrdinal:i,ancestors:s.ancestors}),s,protectedIds,protectedIdentifiers);
          if(selected===null)return expected==='absent'?'absent':'held';
          profile=selected[0];
          const projection=reader?scopedReaderNotes(selected,s,reader):selected[1];
          return H(JSON.stringify(projection))===expected?'matched':'held';
        }
        const y=x.lanes[k];
        if(expected==='absent')return y==='absent'?'absent':'held';
        if(typeof y!=='string'||y==='absent'||Buffer.byteLength(y)>CAPS.lane)return 'held';
        return H(y)===expected?'matched':'held';
      }catch{return 'held';}
    };
    const lanes=Object.fromEntries(LANES.map(k=>[k,checkLane(k)]));
    return {ordinal:i,owner:s.owner,identifier:s.identifier,coordinateSha256:s.coordinateSha256,status:s.status,sourceRoleClass:s.sourceRoleClass,physical:s.physical,notesProfile:profile,lanes};
  });
  return {schema:'usct.private-title-profile-matrix/v3',member:p.member,edition:p.edition,memberSha256:p.memberSha256,
    rosterSha256:p.rosterSha256,censusSha256:censusPin,candidateOnly:true,stageEligible:false,roleAuthority:false,routeAuthority:false,
    searchAuthority:false,releaseEligible:false,rows};
}

const DEEP_WITNESS_CAP=2<<20;
const SURVEY_FLAGS=['censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseAuthority'];
const EMPTY_LANES=()=>Object.fromEntries(LANES.map(k=>[k,null]));
const EVIDENCE=(e,expected)=>exact(e,['sha256','value'])&&valid(e.sha256,SHA)&&
  (expected?e.value==='absent'||valid(e.value,SHA):typeof e.value==='string'&&Buffer.byteLength(e.value)<=CAPS.lane);
function compareAttachment(x,w,prior){
  need(x.ordinal===w.ordinal&&x.owner===w.owner&&x.coordinateSha256===w.coordinateSha256&&
       valid(x.frameSha256,SHA)&&(prior===undefined||prior.frameSha256===x.frameSha256));
}
function sparse(xs,all){
  need(Array.isArray(xs)&&xs.length<=all.length);
  let previous=-1;
  return new Map(xs.map(x=>{
    need(object(x)&&Number.isInteger(x.ordinal)&&x.ordinal>previous&&x.ordinal<all.length);
    previous=x.ordinal;return [previous,x];
  }));
}

const SCOPED_NOTES="scoped-reader-notes-v1";
const GENERIC_NOTES="generic-neutral-notes-ast-v1";
const SCOPED_PROFILES=new Set(['ordinary','dated','act-only']);
function detachedReaderControl(raw,pin,cap,requireLf){
  need(typeof raw==='string'&&Buffer.byteLength(raw)>0&&Buffer.byteLength(raw)<=cap&&valid(pin,SHA)&&H(raw)===pin);
  const lf=raw.endsWith('\n');
  const value=JSON.parse(raw);
  need((!requireLf||lf)&&strictSorted(value)+(lf?'\n':'')===raw);
  return value;
}
function scopedControls(control,w,title){
  if(control===undefined)return null;
  need(exact(control,['scopesRaw','scopesPin','inventoryRaw','inventoryPin']));
  const bundle=detachedReaderControl(control.scopesRaw,control.scopesPin,64<<10,true);
  const inv=detachedReaderControl(control.inventoryRaw,control.inventoryPin,CAPS.plan,false);
  need(exact(bundle,['report','scopes'])&&exact(bundle.report,['censusAuthority','custody','phase','releaseAuthority','roleAuthority'])&&
    bundle.report.custody==='retained-member-bytes-verified'&&bundle.report.phase==='neutral-chapter-frame-pins-observed'&&
    ['censusAuthority','releaseAuthority','roleAuthority'].every(k=>bundle.report[k]===false)&&
    Array.isArray(bundle.scopes)&&bundle.scopes.length>0&&bundle.scopes.length<=CAPS.owners&&
    exact(inv,['schema','sourceSha256','title','release','records'])&&inv.schema==='usct.publisher-owner-inventory/v1'&&
    inv.sourceSha256===w.memberSha256&&inv.title===String(title)&&inv.release==='PL '+w.edition.slice(7)&&
    Array.isArray(inv.records)&&inv.records.length===w.rows.length);
  const occurrences=new Map(w.rows.map(v=>[v?.owner,v])),records=new Map(),scopes=new Map();
  for(const r of inv.records){
    need(exact(r,['publisherId','identifier','label','chapterIdentifier','sourceStatus','disposition','path','members'])&&
      valid(r.publisherId,ID)&&!records.has(r.publisherId)&&occurrences.has(r.publisherId));
    const occ=occurrences.get(r.publisherId);
    // Across the full retained catalogue verify native owner/locator and status set;
    // the selected rows below additionally bind chapter and exact frame coordinates.
    need(r.identifier===occ.identifier&&r.sourceStatus===(occ.publisherStatus==='active'?null:occ.publisherStatus));
    records.set(r.publisherId,r);
  }
  let previousOrdinal=-1;
  for(const pair of bundle.scopes){
    need(Array.isArray(pair)&&pair.length===2);
    const [s,pin]=pair;
    need(exact(s,['schema','member','edition','memberSha256','frameSha256','owner','identifier','ownerOrdinal','physicalOrdinals','ownerQName','publisherStatus'])&&
      s.schema==='usct.private-owner-notes-frame-scope/v1'&&valid(pin,SHA)&&
      H(strictSorted(s))===pin&&s.member===w.member&&s.edition===w.edition&&s.memberSha256===w.memberSha256&&
      Number.isInteger(s.ownerOrdinal)&&s.ownerOrdinal>previousOrdinal&&s.ownerOrdinal<w.rows.length&&!scopes.has(s.ownerOrdinal)&&
      s.ownerQName==='{'+NS.trimEnd()+'}section'&&s.publisherStatus===null&&valid(s.frameSha256,SHA));
    const row=w.rows[s.ownerOrdinal];
    need(row?.owner===s.owner&&row.identifier===s.identifier&&row.publisherStatus==='active'&&Array.isArray(row.coordinates)&&
      Array.isArray(s.physicalOrdinals)&&s.physicalOrdinals.length===row.coordinates.length&&
      s.physicalOrdinals.every((pos,j)=>Number.isInteger(pos)&&pos===row.coordinates[j]?.[1]));
    previousOrdinal=s.ownerOrdinal;
    scopes.set(s.ownerOrdinal,[s,pin]);
  }
  return {edition:inv.release,scopes,records,inventoryPin:control.inventoryPin,scopesPin:control.scopesPin};
}
function readerBinding(meta,control,s){
  const generic=meta?.abi===GENERIC_NOTES;
  need(control!==null&&exact(meta,['abi','scopeSha256','scopeFileSha256','inventorySha256',...(generic?['modelBytes']:[])])&&
    (generic?Number.isInteger(meta.modelBytes)&&meta.modelBytes>0&&meta.modelBytes<=CAPS.lane:meta.abi===SCOPED_NOTES)&&
    meta.scopeFileSha256===control.scopesPin&&meta.inventorySha256===control.inventoryPin&&
    s.expected.notes!==null&&s.expected.notes!=='absent'&&s.notesSlot!==null&&s.status==='undeclared'&&s.ancestors.length===2);
  const scope=control.scopes.get(s.ordinal), inv=control.records.get(s.owner);
  const [title,ch]=s.ancestors;
  need(scope!==undefined&&scope[1]===meta.scopeSha256&&scope[0].frameSha256===s.frameSha256&&
    title[0]==='title'&&ch[0]==='chapter'&&valid(title[2],ID)&&valid(ch[2],ID)&&
    inv!==undefined&&inv.disposition==='chapter'&&inv.members===null&&inv.chapterIdentifier===ch[1]);
  if(generic)return {abi:GENERIC_NOTES,scopeRaw:strictSorted(scope[0]),scopeSha256:scope[1],modelBytes:meta.modelBytes};
  return {edition:control.edition,titleId:title[2],chapterId:ch[2],chapterIdentifier:ch[1]};
}
function scopedReaderNotes([profile,notes],s,reader){
  need(SCOPED_PROFILES.has(profile));
  // Do not sort these fields: the independent historical producer pinned this exact order.
  return {owner:s.owner,identifier:s.identifier,edition:reader.edition,memberSha256:reader.memberSha256,
    chapterIdentifier:reader.chapterIdentifier,chapterId:reader.chapterId,wrapper:notes.wrapper,notes:notes.notes,
    titleId:reader.titleId,wrapperSlot:s.notesSlot};
}

/** Report-only full native roster with independently pinned sparse role control and observation.
 * Missing pairs convey no role evidence. Evidence pins describe upstream authenticated controls;
 * this join verifies exact envelopes, not provenance of arbitrary upstream attachments.
 */
export function privateTitleProfileSurvey(witnessRaw,witnessPin,rosterRaw,censusRaw,censusPin,
  expectationRaw,expectationPin,observedRaw,observedPin,scopedControl){
  need(expectationPin!==observedPin);
  const w=bounded(witnessRaw,witnessPin,DEEP_WITNESS_CAP);
  need(exact(w,['schema','censusSha256','rosterSha256','member','memberSha256','edition','rows',...SURVEY_FLAGS])&&
    w.schema==='usct.private-regular-coordinate-preimages/v1'&&strictSorted(w)===witnessRaw&&
    w.censusSha256===censusPin&&SURVEY_FLAGS.every(k=>w[k]===false)&&
    Array.isArray(w.rows)&&w.rows.length>0&&w.rows.length<=CAPS.owners);
  const member=/^usc(0[1-9]|[1-9][0-9])\.xml$/.exec(w.member);
  need(member!==null&&member[0]===w.member);
  const title=Number(member[1]);
  const identity={memberSha256:w.memberSha256,rosterSha256:w.rosterSha256,edition:w.edition};
  const bind=x=>x.censusSha256===censusPin&&x.witnessSha256===witnessPin&&
    Object.keys(identity).every(k=>x[k]===identity[k]);
  const e=bounded(expectationRaw,expectationPin,CAPS.plan),a=bounded(observedRaw,observedPin,CAPS.observed);
  for(const [x,kind] of [[e,'expectation'],[a,'observation']]){
    need(exact(x,['schema','censusSha256','witnessSha256','rows',...Object.keys(identity)])&&
         x.schema==='usct.private-title-profile-survey-'+kind+'/v1'&&bind(x));
  }
  const roster=censusRows(rosterRaw,censusRaw,censusPin,w);
  const es=sparse(e.rows,w.rows),as=sparse(a.rows,w.rows);
  const external=[],readerBindings=new Map();
  const control=scopedControls(scopedControl,w,title);
  // Invalid coordinate rows still fail the full census comparison below. Only
  // syntactically valid IDs are reserved from the detached input.
  const reservedIds=new Set(),reservedIdentifiers=new Set();
  for(const row of w.rows){
    if(valid(row?.owner,ID))reservedIds.add(row.owner);
    if(typeof row?.identifier==='string')reservedIdentifiers.add(row.identifier);
    if(Array.isArray(row?.coordinates))for(const part of row.coordinates.slice(0,-1)){
      if(!Array.isArray(part))continue;
      if(valid(part[3],ID))reservedIds.add(part[3]);
      if(typeof part[2]==='string')reservedIdentifiers.add(part[2]);
    }
  }
  const rows=w.rows.map((row,i)=>{
    need(exact(row,['ordinal','owner','identifier','publisherStatus','physical','coordinateSha256','coordinates'])&&row.ordinal===i&&
         row.publisherStatus===roster[i][5]&&Array.isArray(row.coordinates)&&row.coordinates.length>=4&&
         row.coordinates.every(part=>Array.isArray(part)&&part.length===4&&typeof part[0]==='string'));
    const s={ordinal:i,owner:row.owner,identifier:row.identifier,status:CENSUS_STATUS.get(row.publisherStatus),
      physical:row.physical,sourceRoleClass:roster[i][7],coordinates:row.coordinates,frameSha256:null,
      coordinateSha256:row.coordinateSha256,ancestors:row.coordinates.slice(2,-1).map(([q,,loc,id])=>[q.slice(NS.length),loc,id]),
      notesSlot:null,expected:EMPTY_LANES()};
    const want=es.get(i),got=as.get(i),metadata=EMPTY_LANES();
    const x={ordinal:i,owner:row.owner,scopeSha256:null,frame:null,lanes:{operative:null,credit:null,label:null}};
    if(want!==undefined){
      need(exact(want,['ordinal','owner','coordinateSha256','frameSha256','notesSlot','lanes',...(Object.hasOwn(want,'readerNotes')?['readerNotes']:[])])&&exact(want.lanes,LANES)&&
           LANES.some(k=>want.lanes[k]!==null));
      compareAttachment(want,row);
      s.frameSha256=want.frameSha256;s.notesSlot=want.notesSlot;
      for(const k of LANES){
        const ex=want.lanes[k];
        if(ex!==null){
          need(EVIDENCE(ex,true));s.expected[k]=ex.value;
          metadata[k]={expectedEvidenceSha256:ex.sha256,observedEvidenceCommitmentSha256:null,frameSha256:want.frameSha256};
        }
      }
      need(s.expected.notes!==null||s.notesSlot===null);
      if(Object.hasOwn(want,'readerNotes')){
        readerBindings.set(i,{...readerBinding(want.readerNotes,control,s),memberSha256:w.memberSha256});
        metadata.notes={...metadata.notes,readerNotes:want.readerNotes};
      }
    }
    if(got!==undefined){
      need(want!==undefined&&exact(got,['ordinal','owner','coordinateSha256','frameSha256','frame','lanes'])&&
           exact(got.lanes,LANES)&&LANES.some(k=>got.lanes[k]!==null)&&typeof got.frame==='string'&&
           Buffer.byteLength(got.frame)<=CAPS.frame&&H(got.frame)===got.frameSha256);
      compareAttachment(got,row,want);
      // Notes uses the neutral frame as candidate evidence, not caller-supplied typed JSON.
      need(got.lanes.notes===null||valid(got.lanes.notes,SHA)&&s.expected.notes!==null);
      const decoded=decodeDetachedOwner(got.frame,{batchOrdinal:i,ancestors:s.ancestors});
      neutralProvenance(decoded,s,reservedIds,reservedIdentifiers);
      x.frame=got.lanes.notes===null?null:got.frame;
      for(const k of LANES){
        const candidate=got.lanes[k],ex=want.lanes[k];
        if(candidate===null)continue;
        need(ex!==null&&(k==='notes'||EVIDENCE(candidate,false)));
        const pin=k==='notes'?candidate:candidate.sha256;
        need(pin!==ex.sha256);
        if(k!=='notes')x.lanes[k]=candidate.value;
        metadata[k]={...metadata[k],observedEvidenceCommitmentSha256:pin};
      }
    }
    x.scopeSha256=H(JSON.stringify(s));external.push({x,metadata});
    return s;
  });
  const plan={schema:'usct.private-title-profile-plan/v1',title,member:w.member,...identity,rows};
  const obs={schema:'usct.private-title-profile-observation/v1',...identity,rows:external.map(r=>r.x)};
  const pRaw=JSON.stringify(plan),oRaw=JSON.stringify(obs);
  need(control===null||readerBindings.size>0);
  const result=reduceMatrix(pRaw,H(pRaw),oRaw,H(oRaw),rosterRaw,censusRaw,censusPin,readerBindings);
  return {...result,schema:'usct.private-title-profile-survey/v1',coordinateWitnessSha256:witnessPin,censusAuthority:false,
    expectationSha256:expectationPin,observationSha256:observedPin,
    rows:result.rows.map((r,i)=>({...r,laneScope:external[i].metadata}))};
}
