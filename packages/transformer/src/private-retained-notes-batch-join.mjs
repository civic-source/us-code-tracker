/** Derived-only private join for independently reviewed V2 ET + candidate receipts.
 * Pins are external integrity/provenance inputs, not issued by this function.
 * No file/source reads, process/build, routes, or publication. A no-supported
 * ET receipt remains report-only and is not a candidate join.
 */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { decodeDetachedOwner } from './owned-owner-frame.js';
import { projectPrivateNeutralNotesAst } from './private-neutral-notes-ast.js';
import { privateNeutralNotesContent } from './private-neutral-notes-content.js';
import { privateTitleProfileSurvey } from './private-title-profile-matrix.mjs';

const H=x=>createHash('sha256').update(x,'utf8').digest('hex'), W=JSON.stringify;
const SHA=/^[0-9a-f]{64}$/u, N='http://xml.house.gov/schemas/uslm/1.0';
const FLAGS=['censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseAuthority'];
const PHASES=['neutral-ast-plan-row','neutral-ast-notes-absent','neutral-ast-source-shape-held'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=x=>typeof x==='string'&&SHA.exec(x)?.[0]===x;
function need(ok){if(!ok)throw new Error('private-retained-notes-batch-join-held');}
const width=x=>Buffer.byteLength(x,'utf8');
const falseFlags=x=>FLAGS.every(k=>x[k]===false);
const same=(a,b)=>W(a)===W(b);
function sorted(x){
  if(Array.isArray(x))return x.every(sorted);
  if(!object(x))return true;
  const keys=Object.keys(x);
  return same(keys,keys.slice().sort())&&keys.every(k=>sorted(x[k]));
}
function rawPin(record,cap){
  need(exact(record,['raw','sha256'])&&typeof record.raw==='string'&&width(record.raw)>0&&
       width(record.raw)<=cap&&hex(record.sha256)&&H(record.raw)===record.sha256);
  return record.raw;
}
function canonical(record,cap,lf=false){
  const raw=rawPin(record,cap),body=lf?raw.slice(0,-1):raw;
  need(!lf||raw.endsWith('\n'));
  const value=JSON.parse(body);
  // Reject duplicate keys, extra whitespace, ordering changes, and noncanonical
  // representations without reserializing a new independent proof.
  need(object(value)&&sorted(value)&&W(value)===body);
  return value;
}
function receipt(record,mode){
  const r=canonical(record,16<<10,true);
  const extra=mode==='candidate-frame'?['reviewedEtReceiptSha256','expectedSha256','independentReport','observedScopes']:[];
  need(exact(r,['schema','mode','controlSha256','attemptSha256','memberSha256','edition','report',
       'orderedScopes','outputs','candidateOnly',...FLAGS,...extra])&&r.schema==='usct.private-neutral-notes-batch-receipt/v2'&&
       r.mode===mode&&hex(r.controlSha256)&&hex(r.attemptSha256)&&r.candidateOnly===true&&falseFlags(r));
  return r;
}
function phaseReport(report,scopes){
  need(exact(report,['phase','rows',...FLAGS])&&report.phase==='neutral-ast-plan-ready'&&falseFlags(report)&&
       Array.isArray(report.rows)&&report.rows.length===scopes.length);
  return report.rows.map((r,i)=>{
    need(exact(r,['ownerOrdinal','phase'])&&Number.isSafeInteger(r.ownerOrdinal)&&
         r.ownerOrdinal===scopes[i][0].ownerOrdinal&&PHASES.includes(r.phase));
    return r;
  });
}
function bindingFrom(scope,pin,witnessRow,model,selection){
  need(witnessRow&&witnessRow.ordinal===scope.ownerOrdinal&&witnessRow.owner===scope.owner&&
       witnessRow.identifier===scope.identifier&&witnessRow.publisherStatus==='active'&&
       Array.isArray(witnessRow.coordinates)&&witnessRow.coordinates.length===5&&
       same(witnessRow.coordinates.map(r=>r[1]),scope.physicalOrdinals));
  const ancestors=witnessRow.coordinates.slice(2,-1).map(([q,,locator,id])=>{
    need(typeof q==='string'&&q.startsWith(N+' '));
    return [q.slice(N.length+1),locator,id];
  });
  need(ancestors[0]?.[2]===selection.titleId&&ancestors[1]?.[2]===selection.chapterId&&
       ancestors[1]?.[1]===selection.chapterIdentifier);
  return {ancestors,scopeRaw:W(scope),scopeSha256:pin,model};
}
function modelPreimage(frame,scope,context,detail){
  // The slot is a candidate preimage of the independent ET model digest,
  // not separately issued geometry. The maintained projector checks it again.
  detail(scope.ownerOrdinal,"decoder-held");
  const owner=decodeDetachedOwner(frame,{batchOrdinal:scope.ownerOrdinal,ancestors:context.ancestors});
  detail(scope.ownerOrdinal,"direct-slot-held");
  const direct=owner.children.filter(x=>!Object.hasOwn(x,'#text'));
  const slots=direct.map((x,i)=>Object.hasOwn(x,'notes')?i:-1).filter(i=>i>=0);
  need(slots.length===1);
  const wrapperSlot=slots[0];
  detail(scope.ownerOrdinal,"projector-held");
  const modelRaw=projectPrivateNeutralNotesAst(frame,{scopeRaw:context.scopeRaw,scopeSha256:context.scopeSha256,
    ancestors:context.ancestors,wrapperSlot});
  detail(scope.ownerOrdinal,"model-width-held");
  need(width(modelRaw)===context.model.modelBytes);
  detail(scope.ownerOrdinal,"model-digest-held");
  need(H(modelRaw)===context.model.modelSha256);
  const binding={member:scope.member,edition:scope.edition,memberSha256:scope.memberSha256,owner:scope.owner,
    identifier:scope.identifier,ownerOrdinal:scope.ownerOrdinal,frameSha256:scope.frameSha256,scopeSha256:context.scopeSha256,
    wrapperSlot,modelBytes:context.model.modelBytes,modelSha256:context.model.modelSha256};
  return {binding,modelRaw};
}

function join(input,progress=()=>{},detail=()=>{}){
  need(exact(input,['selection','roster','census','witness','scopes','inventory','expected','etReceipt','candidateReceipt','frames']));
  const selection=canonical(input.selection,8192),witness=canonical(input.witness,2<<20);
  const roster=rawPin(input.roster,1<<20),census=rawPin(input.census,4096),censusMeta=JSON.parse(census);
  const inv=rawPin(input.inventory,1<<20);
  progress("derived-envelope-held");
  const scopeBundle=canonical(input.scopes,64<<10,true),expected=canonical(input.expected,16<<10);
  const et=receipt(input.etReceipt,'independent-et'),candidate=receipt(input.candidateReceipt,'candidate-frame');
  const scopes=scopeBundle.scopes;
  need(exact(selection,['schema','member','edition','memberBytes','memberSha256','memberCrc32','rosterSha256',
       'titleId','chapterId','chapterIdentifier','start','count'])&&
       Number.isSafeInteger(selection.start)&&selection.start>=0&&selection.start+selection.count<=250000&&
       Number.isSafeInteger(selection.count)&&Number.isSafeInteger(selection.memberBytes)&&selection.memberBytes>0&&
       selection.memberBytes<=2<<20&&selection.memberBytes===censusMeta.memberBytes&&
       selection.memberCrc32===censusMeta.memberCrc32&&Array.isArray(scopes)&&scopes.length>=1&&scopes.length<=8&&selection.count===scopes.length&&
       selection.schema==='usct.private-regular-chapter-frame-selection/v1'&&selection.rosterSha256===input.roster.sha256&&
       selection.member===witness.member&&selection.edition===witness.edition&&selection.memberSha256===witness.memberSha256&&
       Array.isArray(witness.rows)&&witness.rows.length>0&&witness.rows.length<=4096);
  need(scopes.every(pair=>Array.isArray(pair)&&pair.length===2&&object(pair[0])&&hex(pair[1])&&
       H(W(pair[0]))===pair[1]&&Number.isSafeInteger(pair[0].ownerOrdinal)&&hex(pair[0].frameSha256)));
  const ordered=scopes.map(([s,pin])=>({ownerOrdinal:s.ownerOrdinal,scopeSha256:pin}));
  need(ordered.every((r,i)=>r.ownerOrdinal>=0&&r.ownerOrdinal<witness.rows.length&&
       (i===0||r.ownerOrdinal>ordered[i-1].ownerOrdinal))&&
       same(et.orderedScopes,ordered)&&same(candidate.orderedScopes,ordered)&&
       [et,candidate].every(r=>r.memberSha256===witness.memberSha256&&r.edition===witness.edition));
  const independentRows=phaseReport(et.report,scopes);
  need(exact(expected,['schema','selectionSha256','scopeFileSha256','inventorySha256','memberSha256','edition','owners'])&&
       expected.schema==='usct.private-neutral-notes-ast-plan/v1'&&expected.selectionSha256===input.selection.sha256&&
       expected.scopeFileSha256===input.scopes.sha256&&expected.inventorySha256===input.inventory.sha256&&
       expected.memberSha256===witness.memberSha256&&expected.edition===witness.edition&&
       Array.isArray(expected.owners)&&expected.owners.length>0&&
       exact(et.outputs,['expected.json'])&&same(et.outputs['expected.json'],[width(input.expected.raw),input.expected.sha256])&&
       candidate.reviewedEtReceiptSha256===input.etReceipt.sha256&&candidate.expectedSha256===input.expected.sha256&&
       same(candidate.independentReport,et.report)&&input.etReceipt.sha256!==input.candidateReceipt.sha256);
  const supported=scopes.filter((_s,i)=>independentRows[i].phase===PHASES[0]);
  need(supported.length===expected.owners.length&&Array.isArray(input.frames)&&input.frames.length===supported.length&&
       same(candidate.observedScopes,supported.map(([s,pin])=>({ownerOrdinal:s.ownerOrdinal,scopeSha256:pin})))&&
       exact(candidate.report,['phase','custody','memberEofVerified','roleAuthority','releaseAuthority'])&&
       candidate.report.phase==='neutral-owner-notes-observed'&&candidate.report.custody==='retained-member-bytes-verified'&&
       candidate.report.memberEofVerified===true&&candidate.report.roleAuthority===false&&candidate.report.releaseAuthority===false);
  const frameNames=supported.map((_s,i)=>'frame-'+String(i).padStart(4,'0')+'.json');
  need(exact(candidate.outputs,frameNames));
  const expectation=[],observation=[],preimages=[];
  let total=0;
  for(const [i,[scope,pin]] of supported.entries()){
    progress("derived-frame-held");
    const model=expected.owners[i],f=input.frames[i],name=frameNames[i];
    need(exact(model,['owner','ownerOrdinal','scopeSha256','modelBytes','modelSha256'])&&
         model.owner===scope.owner&&model.ownerOrdinal===scope.ownerOrdinal&&model.scopeSha256===pin&&
         Number.isSafeInteger(model.modelBytes)&&model.modelBytes>0&&model.modelBytes<=32<<10&&hex(model.modelSha256)&&
         exact(f,['name','raw','sha256'])&&f.name===name);
    total+=model.modelBytes;need(total<=64<<10);
    const raw=rawPin({raw:f.raw,sha256:f.sha256},64<<10);
    need(f.sha256===scope.frameSha256&&same(candidate.outputs[name],[width(raw),f.sha256]));
    const row=witness.rows[scope.ownerOrdinal],context=bindingFrom(scope,pin,row,model,selection);
    progress("derived-ast-preimage-held");
    const preimage=modelPreimage(raw,scope,context,detail);
    detail(null,null);
    preimages.push(preimage);
    const shared={ordinal:scope.ownerOrdinal,owner:scope.owner,coordinateSha256:row.coordinateSha256,frameSha256:f.sha256};
    expectation.push({...shared,notesSlot:preimage.binding.wrapperSlot,lanes:{operative:null,credit:null,
      notes:{sha256:input.etReceipt.sha256,value:model.modelSha256},label:null},
      readerNotes:{abi:'generic-neutral-notes-ast-v1',scopeSha256:pin,scopeFileSha256:input.scopes.sha256,
        inventorySha256:input.inventory.sha256,modelBytes:model.modelBytes}});
    observation.push({...shared,frame:raw,lanes:{operative:null,credit:null,notes:input.candidateReceipt.sha256,label:null}});
  }
  progress("derived-survey-held");
  const identity={censusSha256:input.census.sha256,witnessSha256:input.witness.sha256,rosterSha256:input.roster.sha256,
    memberSha256:witness.memberSha256,edition:witness.edition};
  const e=W({schema:'usct.private-title-profile-survey-expectation/v1',...identity,rows:expectation});
  const o=W({schema:'usct.private-title-profile-survey-observation/v1',...identity,rows:observation});
  const survey=privateTitleProfileSurvey(input.witness.raw,input.witness.sha256,roster,census,input.census.sha256,
    e,H(e),o,H(o),{scopesRaw:input.scopes.raw,scopesPin:input.scopes.sha256,inventoryRaw:inv,inventoryPin:input.inventory.sha256});
  need(preimages.every(p=>survey.rows[p.binding.ownerOrdinal]?.lanes.notes==='matched')&&
       survey.censusAuthority===false&&survey.roleAuthority===false&&survey.routeAuthority===false&&
       survey.searchAuthority===false&&survey.releaseEligible===false&&survey.stageEligible===false);
  progress("derived-dto-held");
  return {schema:'usct.private-retained-notes-batch-join/v1',independentRows,survey,
    matched:preimages.map(p=>({...p,content:privateNeutralNotesContent(p.modelRaw,p.binding)})),
    candidateOnly:true,censusAuthority:false,roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseAuthority:false};
}

export function joinPrivateRetainedNotesBatch(input){
  try {return join(input);} catch {throw new Error('private-retained-notes-batch-join-held');}
}

/** Opt-in private diagnostic boundary only. Failure never returns partial data or exception text. */
export function diagnosePrivateRetainedNotesBatch(input){
  let phase="derived-input-held";
  try {return {ok:true,result:join(input,value=>{phase=value;})};}
  catch {return {ok:false,phase};}
}

/** Future diagnostic-only interface; existing phase-only and success ABI unchanged. */
export function diagnosePrivateRetainedNotesBatchDetailed(input){
  let phase="derived-input-held",ownerOrdinal=null,category=null;
  try {
    return {ok:true,result:join(input,value=>{phase=value;},(ordinal,code)=>{
      ownerOrdinal=ordinal;category=code;
    })};
  } catch {
    return phase==="derived-ast-preimage-held"&&ownerOrdinal!==null&&category!==null
      ? {ok:false,phase,ownerOrdinal,category}
      : {ok:false,phase};
  }
}
