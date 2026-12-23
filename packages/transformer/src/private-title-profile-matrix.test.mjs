import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { projectMixedOrderedNotesChildren } from './candidate-typed-notes.js';
import { decodeDetachedOwner } from './owned-owner-frame.js';
import {createHash} from 'node:crypto';
import {privateTitleProfileMatrix as matrix,privateTitleProfileSurvey as survey} from './private-title-profile-matrix.mjs';
const W=JSON.stringify,H=s=>createHash('sha256').update(s).digest('hex'),N='{http://xml.house.gov/schemas/uslm/1.0}';
const id=n=>'id00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const title=id(1),chapter=id(2),rootId=id(4),mainId=id(5),anchors=[['title','/us/usc/t9',title],['chapter','/us/usc/t9/ch1',chapter]];
const txt=v=>({kind:'text',text:v});
const ref=(l,t='same visible')=>({kind:'locator',locator:l,text:t});
const date=(d,t='same day')=>({kind:'date',iso:d,text:t});
const note=(id,topic,paragraph,role=null)=>({id,topic,publisherRole:role,
 heading:{level:topic==='derivation'||role!==null?3:4,text:'Opaque authored heading',strong:role!==null},paragraph});
const act='/us/act/2024-02-29/ch1/s2',stat='/us/stat/5/6',pl='/us/pl/119/4/s2',usc='/us/usc/t9/s1';
const A=(n,actOnly=false)=>note(id(n),'derivation',actOnly?[ref(act),txt(' tail.')]:[ref(act),txt(', '),ref(stat),txt('.')]);
const X=(n,t)=>note(id(n),t,null,'crossHeading');
const models=[
 [A(30)],
 [A(40),X(41,'editorialNotes'),note(id(42),'amendments',[txt(' before '),date('2024-02-29'),txt(' between '),date('2025-02-28'),txt('.')])],
 [A(50,true)],
 [A(60),X(61,'statutoryNotes'),note(id(62),'shortTitleOfAmendment',[ref(pl),txt(', '),date('2024-02-29'),txt(', '),ref(stat),txt(': '),{kind:'quote',origin:pl,children:[txt('“before '),ref(usc),txt(' after”')]},txt('\n')])],
 [A(70),X(71,'editorialNotes'),note(id(72),'amendments',[txt(' before '),ref('/us/pl/119/4'),txt('.')]),
  X(73,'statutoryNotes'),note(id(74),'effectiveDateOfAmendment',[txt(' before '),ref('/us/pl/119/4'),txt(' then '),
  date('2024-02-29'),txt(' again '),ref(pl),txt(' as in '),ref(usc),txt('.')])],
 [],[],[],
];
const open=(k,a={})=>['open',N+k,Object.entries(a).sort(([x],[y])=>x<y?-1:x===y?0:1)];
const close=k=>['close',N+k];
const node=(k,a,...content)=>[open(k,a),...content.flat(),close(k)];
const literal=s=>[['text',s]];
function runs(aa){
  const out=[];
  for(const a of aa){
    if(a.kind==='text')out.push([out.length?'tail':'text',a.text]);
    else if(a.kind==='locator')out.push(...node('ref',{href:a.locator},literal(a.text)));
    else if(a.kind==='date')out.push(...node('date',{date:a.iso},literal(a.text)));
    else out.push(...node('quotedContent',{origin:a.origin},runs(a.children)));
  }
  return out;
}
function part(x){
  const cross=x.publisherRole==='crossHeading';
  const a={id:x.id,topic:x.topic,style:x.topic==='referencesInText'?'-uslm-lc:I75':'-uslm-lc:I74',...(cross?{role:'crossHeading'}:{})};
  return node('note',a,
   node('heading',{class:cross?'centered':'centered smallCaps'},cross?node('b',{},literal(x.heading.text)):literal(x.heading.text)),
   x.paragraph?node('p',(x.topic==='shortTitleOfAmendment'||(x.topic==='effectiveDate'&&x.paragraph.some(a=>a.kind==='quote')))?{}:{class:'indent0',style:'-uslm-lc:I21'},runs(x.paragraph)):[]);
}
// Separate invented reference paragraph and amendment date wire; not derived from projection.
const datedFour=[
 A(40), X(41,'editorialNotes'),
 note(id(43),'referencesInText',[txt(' Authored reference prose. ')]),
 note(id(42),'amendments',[txt(' before '),date('2024-02-29'),txt(' after.')]),
];
const classless=[
 X(41,'statutoryNotes'),
 note(id(42),'effectiveDate',[ref(pl),txt(', '),date('2024-02-29'),txt(', '),ref(stat),txt(', provided that: '),
   {kind:'quote',origin:pl,children:[txt('“Before '),ref(usc),txt(' near '),date('2025-02-28'),txt(' after”')]},
   txt(' on '),date('2026-02-28'),txt('.')]),
];
// Independently literal eight-part profile: ref/date inside quote, no outside date.
const classlessInline=[
 X(41,'statutoryNotes'),
 note(id(42),'effectiveDate',[ref(pl),txt(', '),date('2024-02-29'),txt(', '),ref(stat),txt(', provided that: '),
   {kind:'quote',origin:pl,children:[txt('“Before '),ref(usc),txt(' near '),date('2025-02-28'),txt(' after”')]},
   txt(' ')]),
];
const make=(opts={})=>{
 const rows=[],obs=[];
 for(let i=0;i<models.length;i++){
  const owner=id(i+100),identifier='/us/usc/t9/s'+(i+1),wrapper=id(i+200);
  const styled=[X(41,'statutoryNotes'),note(id(42),'effectiveDate',[
   txt(' Lead '),date('2024-02-29'),txt('; '),
   ...(opts.styled===2?[date('2020-02-29'),txt(', ')]:[]),
   ref(pl),txt(' and '),ref(usc),txt('.')])];
  const want=globalThis.structuredClone(i===1&&opts.quoteProfile?(opts.quoteProfile==='inline-only'?classlessInline:classless):i===1&&opts.styled?styled:i===1&&opts.datedFour?datedFour:models[i]), incoming=globalThis.structuredClone(want);
  if(i===1&&opts.styled){
   const runs=incoming[1].paragraph;
   if(opts.styledFault==='date')runs[1].iso='2024-02-30';
   if(opts.styledFault==='locator')runs.at(-2).locator='/us/usc/t9/s2';
   if(opts.styledFault==='order') [runs[1],runs[runs.length-2]]=[runs[runs.length-2],runs[1]];
   if(opts.styledFault==='tail')runs.at(-1).text='!';
   if(opts.styledFault==='role')incoming[0].publisherRole=null;
  }
  if(i===1&&opts.datedFour&&opts.datedFault){
   const amend=incoming[3];
   switch(opts.datedFault){
   case 'order': [incoming[2],incoming[3]]=[incoming[3],incoming[2]];break;
   case 'count': amend.paragraph.push(date('2020-02-29'),txt(' tail.'));break;
   case 'date': amend.paragraph[1].iso='2024-02-30';break;
   case 'tail': amend.paragraph[2].text=' changed tail.';break;
   case 'identity': incoming[2].id=chapter;break;
   default: assert.fail('unknown invented dated mutation');
   }
  }
  if(i===1&&opts.quoteFault){
   const runs=incoming[1].paragraph, quote=runs[6];
   switch(opts.quoteFault){
   case 'origin': quote.origin='/us/pl/119/4/s3';break;
   case 'locator': quote.children[1].locator='/us/usc/t9/s2';break;
   case 'order': [quote.children[1],quote.children[3]]=[quote.children[3],quote.children[1]];break;
   case 'boundary': quote.children[0].text='Before ';break;
   case 'punctuation': runs[5].text=': ';break;
   case 'tail': runs.at(-1).text='!';break;
   case 'whitespace-tail': runs.at(-1).text=' \t';break;
   default: assert.fail('unknown invented quote mutation');
   }
  }
  if(i===3&&opts.locator)incoming[2].paragraph[6].children[1].locator='/us/usc/t9/s2';
  if(i===3&&opts.quote)incoming[2].paragraph[6].children[0].text='“altered ';
  if(i===0&&opts.shadow)incoming[0].id=chapter;
  if(i===0&&opts.otherOwner)incoming[0].id=id(101);
  const ws=want.length?node('notes',{id:wrapper,type:'uscNote'},incoming.flatMap(part)):[];
  if(i===1&&opts.styled&&['classless','extra-attribute'].includes(opts.styledFault)){
   const paragraph=ws.find(event=>event[0]==='open'&&event[1]===N+'p');
   paragraph[2]=opts.styledFault==='classless'?[]:[...paragraph[2],['unexpected','invented']];
  }
  const frame=W({context:anchors.map(([role,key,n])=>[N+role,key,n]),
    events:node('section',{id:owner,identifier,...(opts.explicitActive&&i===0?{status:'active'}:{}),...(opts.rootAlias&&i===0?{ID:title}:{}),...(opts.identAlias&&i===0?{Identifier:'/us/usc/t9/s1'}:{})},node('num',{value:String(i+1)},literal(String(i+1))),
      opts.nested&&i===5?node('content',{},node('notes',{type:'uscNote',id:wrapper},[])):
      opts.caseNotes&&i===5?node('Notes',{type:'uscNote',id:wrapper},[]):ws),
    outcome:'ordinary',ownerOrdinal:i});
  const input= i===6?null:W({text:'invented source role'});
  const coords=[
    [N.slice(1,-1)+' uscDoc',0,'/us/usc/t9',rootId],[N.slice(1,-1)+' main',1,null,mainId],
    [N.slice(1,-1)+' title',0,'/us/usc/t9',title],[N.slice(1,-1)+' chapter',3,'/us/usc/t9/ch1',chapter],
    [N.slice(1,-1)+' section',2+i,identifier,owner],
  ];
  const s={ordinal:i,owner,identifier,status:i===6?'repealed':'undeclared',physical:[3,i],sourceRoleClass:'unseen',coordinates:coords,frameSha256:H(frame),
     coordinateSha256:H('usct-large-coordinate-v1\0'+W(coords)),ancestors:anchors,notesSlot:want.length?1:null,
     expected:{operative:H(input??'different'),credit:'absent',notes:i===7?null:want.length?H(W({wrapper,notes:want})):'absent',label:null}};
  rows.push(s);obs.push({ordinal:i,owner,scopeSha256:H(W(s)),frame,lanes:{operative:input,credit:'absent',label:null}});
 }
 const nd=rows.map(s=>[...s.physical,'native',H('usct-native-owner-id-v1\0'+W(s.owner)),H('usct-native-locator-v1\0'+W(s.identifier)),
    s.status==='undeclared'?'active':s.status,s.coordinateSha256,s.sourceRoleClass]);
 const roster=nd.map(x=>W(x)+'\n').join('');
 const dg=(key,rows)=>{
   const sha=createHash('sha256').update(key+'\0');
   for(const v of rows){const raw=Buffer.from(W(v));const size=Buffer.alloc(4);size.writeUInt32BE(raw.length);sha.update(size).update(raw);}
   return sha.digest('hex');
 };
 const identity={memberSha256:'a'.repeat(64),rosterSha256:H(roster),edition:'Online@119-162not155'};
 const counts={active:7,repealed:1};
 const c={schema:'usct.private-independent-native-ordered-census/v1',edition:identity.edition,member:'usc09.xml',memberSha256:identity.memberSha256,
    memberBytes:1234,memberCrc32:'12345678',archiveSha256:'f'.repeat(64),comparedRosterSha256:H(roster),
    originalMemberEofVerified:true,independentMembershipStatusChecked:true,independentPhysicalOrderChecked:true,
    nativeOwners:nd.length,publisherStatuses:counts,orderedIdentitySha256:dg('usct-identity-census-v1',nd.map(r=>r.slice(0,6))),
    nativeCoordinatesSha256:dg('usct-coordinates-v1',nd.map(r=>r[6])),roleAuthority:false,routeAuthority:false,searchAuthority:false,releaseEligible:false};
 const receipt=W(Object.fromEntries(Object.keys(c).sort().map(k=>[k,c[k]])));
 return [{schema:'usct.private-title-profile-plan/v1',title:9,member:'usc09.xml',...identity,rows},
         {schema:'usct.private-title-profile-observation/v1',...identity,rows:obs},roster,receipt];
};
const run=(p,o,rr,cr)=>matrix(W(p),H(W(p)),W(o),H(W(o)),rr,cr,H(cr));
const [p,o,rr,cr]=make();
test('matches the five complete Notes profiles and rejects changed provenance',()=>{
const result=run(...make());
assert.deepEqual(result.rows.map(r=>r.lanes.notes),['matched','matched','matched','matched','matched','absent','held','not-examined']);
assert.deepEqual(result.rows.slice(0,5).map(r=>r.notesProfile),
 ['ordinary','dated','act-only','derivation-statutory-short-title-v1','derivation-mixed-effective-amendment-v1']);
assert.deepEqual(result.rows[0].lanes,{operative:'matched',credit:'absent',notes:'matched',label:'not-examined'});
for(const k of ['locator','quote','shadow','nested','otherOwner','explicitActive','rootAlias','identAlias','caseNotes']){
 const j=['shadow','otherOwner','explicitActive','rootAlias','identAlias'].includes(k)?0:['nested','caseNotes'].includes(k)?5:3;
 assert.equal(run(...make({[k]:true})).rows[j].lanes.notes,'held',k);
}
assert.throws(()=>run(p,{...o,rows:o.rows.slice(1)},rr,cr));
assert.throws(()=>run(p,{...o,rows:[o.rows[1],o.rows[0],...o.rows.slice(2)]},rr,cr));
assert.throws(()=>matrix(W(p),'0'.repeat(64),W(o),H(W(o)),rr,cr,H(cr)));
assert.throws(()=>run(p,o,rr.slice(0,rr.lastIndexOf('\n',rr.length-2)+1),cr));
// Both submitted manifests are coherently re-pinned; independent roster remains exact.
const shortened=p.rows.slice(1).map((s,i)=>({...s,ordinal:i}));
const shortenedObs=o.rows.slice(1).map((r,i)=>({...r,ordinal:i,scopeSha256:H(W(shortened[i]))}));
assert.throws(()=>run({...p,rows:shortened},{...o,rows:shortenedObs},rr,cr));
for(const bad of [{coordinateSha256:p.rows[1].coordinateSha256},{status:'repealed'},{status:'made-up'},{status:'unknown'},
    {physical:[3,1]},{sourceRoleClass:'made-up'},{sourceRoleClass:'ordinary-flat'}]){
 const s={...p.rows[0],...bad};
 assert.throws(()=>run({...p,rows:[s,...p.rows.slice(1)]},{...o,rows:[{...o.rows[0],scopeSha256:H(W(s))},...o.rows.slice(1)]},rr,cr));
}
assert.throws(()=>run({...p,edition:'Online@119-142'},{...o,edition:'Online@119-142'},rr,cr));
// Exact census/roster retained. Attempt to replace the ancestry in both caller manifests.
const q=globalThis.structuredClone(p.rows[5]), obs=globalThis.structuredClone(o.rows[5]);
const moved=JSON.parse(obs.frame);
q.ancestors[1]=['chapter','/us/usc/t9/ch2',id(999)];
q.coordinates[3][2]=q.ancestors[1][1];q.coordinates[3][3]=q.ancestors[1][2];
moved.context[1]=[N+'chapter',q.ancestors[1][1],q.ancestors[1][2]];
obs.frame=W(moved);q.frameSha256=H(obs.frame);obs.scopeSha256=H(W(q));
assert.throws(()=>run({...p,rows:p.rows.map((x,i)=>i===5?q:x)},{...o,rows:o.rows.map((x,i)=>i===5?obs:x)},rr,cr));
const checkCoordinatesMutation=f=>{
 const row=globalThis.structuredClone(p.rows[0]);f(row);
 assert.throws(()=>run({...p,rows:[row,...p.rows.slice(1)]},{...o,rows:[{...o.rows[0],scopeSha256:H(W(row))},...o.rows.slice(1)]},rr,cr));
};
checkCoordinatesMutation(r=>{r.coordinates.at(-1)[1]++;});
checkCoordinatesMutation(r=>{r.coordinates[3][1]++;});
checkCoordinatesMutation(r=>{r.coordinates=p.rows[1].coordinates;});
checkCoordinatesMutation(r=>{r.ancestors[1][2]=id(998);});
for(const flag of ['stageEligible','roleAuthority','releaseEligible','routeAuthority','searchAuthority'])assert.equal(result[flag],false);
});

const so=(v)=>v&&typeof v==='object'&&!Array.isArray(v);
const sorted=v=>JSON.stringify(v,(_k,o)=>so(o)?Object.fromEntries(Object.entries(o).sort(([x],[y])=>x<y?-1:x===y?0:1)):o);
const witness={schema:'usct.private-regular-coordinate-preimages/v1',censusSha256:H(cr),rosterSha256:p.rosterSha256,
 member:p.member,memberSha256:p.memberSha256,edition:p.edition,censusAuthority:false,roleAuthority:false,
 routeAuthority:false,searchAuthority:false,releaseAuthority:false,rows:p.rows.map((x,i)=>({
 ordinal:i,owner:x.owner,identifier:x.identifier,publisherStatus:x.status==='undeclared'?'active':x.status,
 physical:x.physical,coordinateSha256:x.coordinateSha256,coordinates:x.coordinates}))};
const bindSurvey={censusSha256:H(cr),witnessSha256:H(sorted(witness)),rosterSha256:p.rosterSha256,
  memberSha256:p.memberSha256,edition:p.edition};
const er=p.rows.slice(0,3).map(x=>({ordinal:x.ordinal,owner:x.owner,coordinateSha256:x.coordinateSha256,frameSha256:x.frameSha256,
 notesSlot:x.notesSlot,lanes:{operative:x.ordinal===0?{sha256:H('independent-op'),value:x.expected.operative}:null,credit:null,
 notes:{sha256:H('independent-notes-'+x.ordinal),value:x.expected.notes},label:null}}));
const ar=er.slice(0,2).map(x=>({ordinal:x.ordinal,owner:x.owner,coordinateSha256:x.coordinateSha256,
 frameSha256:x.frameSha256,frame:o.rows[x.ordinal].frame,lanes:{operative:x.ordinal===0?{sha256:H('candidate-op'),value:o.rows[0].lanes.operative}:null,
 credit:null,notes:H('candidate-notes-'+x.ordinal),label:null}}));
const go=(want=er,got=ar,witnessOverride=witness)=>{
 const raw=sorted(witnessOverride),bind={...bindSurvey,witnessSha256:H(raw)};
 const e=W({schema:'usct.private-title-profile-survey-expectation/v1',...bind,rows:want});
 const o=W({schema:'usct.private-title-profile-survey-observation/v1',...bind,rows:got});
 return survey(raw,H(raw),rr,cr,H(cr),e,H(e),o,H(o));
};
test('keeps the exact whole native roster with sparse and untouched lanes',()=>{
const selected=go();
assert.equal(selected.rows.length,8);
assert.deepEqual(selected.rows.map(r=>r.lanes.notes),['matched','matched','held',...Array(5).fill('not-examined')]);
assert.deepEqual(selected.rows[0].lanes,{operative:'matched',credit:'not-examined',notes:'matched',label:'not-examined'});
assert.equal(selected.rows[2].laneScope.notes.observedEvidenceCommitmentSha256,null);
assert.equal(selected.rows[6].status,'repealed');
assert.deepEqual(selected.rows[6].laneScope,{operative:null,credit:null,notes:null,label:null});
for(const k of ['censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseEligible','stageEligible'])assert.equal(selected[k],false);
assert.throws(()=>go(er,[ar[1],ar[0]]));
assert.throws(()=>go(er,[ar[0],ar[0]]));
assert.throws(()=>go(er,[{...ar[0],coordinateSha256:ar[1].coordinateSha256},ar[1]]));
assert.throws(()=>go(er,[{...ar[0],frame:null},ar[1]]));
assert.throws(()=>go(er,[{...ar[0],lanes:{...ar[0].lanes,credit:{sha256:H('unplanned'),value:'absent'}}},ar[1]]));
assert.throws(()=>go(er,[{...ar[0],lanes:{...ar[0].lanes,notes:er[0].lanes.notes.sha256}},ar[1]]));
assert.throws(()=>go([],ar));
assert.throws(()=>go([],[],{...witness,rows:witness.rows.slice(0,-1)}));
assert.throws(()=>go([],[],{...witness,rows:[{...witness.rows[0],publisherStatus:'repealed'},...witness.rows.slice(1)]}));
});

test('rejects coherently repinned operative-only UUID and structural identifier shadows',()=>{
const opWant={...er[0],notesSlot:null,lanes:{...er[0].lanes,notes:null}};
const opGot={...ar[0],lanes:{...ar[0].lanes,notes:null}};
assert.equal(go([opWant],[opGot]).rows[0].lanes.operative,'matched');
const changedAttachment=(controls)=>{
 const changed=JSON.parse(opGot.frame);changed.events.splice(changed.events.length-1,0,...controls);
 const frame=W(changed),frameSha256=H(frame);
 return [[{...opWant,frameSha256}],[{...opGot,frame,frameSha256}]];
};
for(const controls of [
 node('content',{},node('p',{ID:p.rows[1].owner},[])),
 node('content',{},node('p',{id:p.rows[1].owner},[])),
 node('content',{},node('Notes',{},[])),
 node('content',{},node('section',{},[])),
 node('content',{},node('p',{id:rootId},[])),
 node('content',{},node('p',{id:mainId},[])),
 node('content',{},node('p',{identifier:p.rows[1].identifier},[])),
 node('content',{},node('p',{identifier:p.rows[1].ancestors[1][1]},[])),
]){
 assert.throws(()=>go(...changedAttachment(controls)));
}
for(const attrs of [{identifier:p.rows[1].identifier+'/p1'},{href:p.rows[1].identifier}]){
 assert.equal(go(...changedAttachment(node('content',{},node('p',attrs,[])))).rows[0].lanes.operative,'matched');
}
assert.equal(go([opWant],[opGot]).rows[7].lanes.operative,'not-examined');
});

const fullInventory={schema:'usct.publisher-owner-inventory/v1',sourceSha256:p.memberSha256,title:'9',release:'PL 119-162not155',
 records:p.rows.map(row=>({publisherId:row.owner,identifier:row.identifier,label:'invented',chapterIdentifier:'/us/usc/t9/ch1',
   sourceStatus:row.status==='undeclared'?null:row.status,disposition:'chapter',path:'invented',members:null}))};
const externalScopes={report:{phase:'neutral-chapter-frame-pins-observed',custody:'retained-member-bytes-verified',censusAuthority:false,
 releaseAuthority:false,roleAuthority:false},scopes:p.rows.slice(0,3).map(row=>{
  const scope={schema:'usct.private-owner-notes-frame-scope/v1',member:p.member,edition:p.edition,memberSha256:p.memberSha256,
   ownerOrdinal:row.ordinal,owner:row.owner,identifier:row.identifier,ownerQName:N+'section',publisherStatus:null,
   physicalOrdinals:row.coordinates.map(c=>c[1]),frameSha256:row.frameSha256};
  return [scope,H(sorted(scope))];
 })};
const exactHistorical=p.rows.slice(0,3).map((r,i)=>({
 owner:r.owner,identifier:r.identifier,edition:'PL 119-162not155',memberSha256:p.memberSha256,
 chapterIdentifier:'/us/usc/t9/ch1',chapterId:chapter,wrapper:id(i+200),notes:models[i],titleId:title,wrapperSlot:1,
}));
function scopedGo(custom={}){
 const inv=custom.inv??fullInventory,x=custom.scopes??externalScopes;
 const inventoryRaw=sorted(inv)+'\n',scopesRaw=sorted(x)+'\n';
 const anchor={inventoryRaw,inventoryPin:H(inventoryRaw),scopesRaw,scopesPin:H(scopesRaw)};
 const wRaw=sorted(witness);
 const prob=er.map((r,i)=>({...r,readerNotes:{abi:'scoped-reader-notes-v1',scopeSha256:x.scopes[i][1],
   scopeFileSha256:anchor.scopesPin,inventorySha256:anchor.inventoryPin},
   lanes:{...r.lanes,notes:{...r.lanes.notes,value:H(W(exactHistorical[i]))}}}));
 if(custom.change)custom.change(prob,anchor);
 const issued=[...ar,{ordinal:2,owner:p.rows[2].owner,coordinateSha256:p.rows[2].coordinateSha256,
   frameSha256:p.rows[2].frameSha256,frame:o.rows[2].frame,lanes:{operative:null,credit:null,notes:H('ACT observed'),label:null}}];
 const e=W({schema:'usct.private-title-profile-survey-expectation/v1',...bindSurvey,rows:prob});
 const obs=W({schema:'usct.private-title-profile-survey-observation/v1',...bindSurvey,rows:issued});
 return survey(wRaw,H(wRaw),rr,cr,H(cr),e,H(e),obs,H(obs),anchor);
}
test('compares the exact historical scoped-reader ABI for ordinary, dated, and ACT-only Notes',()=>{
const scoped=scopedGo();
assert.deepEqual(scoped.rows.slice(0,3).map(x=>[x.notesProfile,x.lanes.notes]),[['ordinary','matched'],['dated','matched'],['act-only','matched']]);
assert.equal(scoped.rows[7].lanes.notes,'not-examined');
assert.equal(scopedGo({change:rows=>{rows[0].lanes.notes.value=H(sorted(exactHistorical[0]));}}).rows[0].lanes.notes,'held');
assert.equal(scopedGo({change:rows=>{rows[0].lanes.notes.value=H(W({wrapper:id(200),notes:models[0]}));}}).rows[0].lanes.notes,'held');
assert.throws(()=>scopedGo({inv:{...fullInventory,release:'PL 119-142'}}));
assert.throws(()=>scopedGo({scopes:{...externalScopes,scopes:[...externalScopes.scopes].reverse()}}));
assert.throws(()=>scopedGo({change:rows=>{rows[0].readerNotes.scopeSha256=rows[1].readerNotes.scopeSha256;}}));
assert.throws(()=>scopedGo({change:rows=>{rows[0].readerNotes.inventorySha256='1'.repeat(64);}}));
assert.throws(()=>scopedGo({change:rows=>{rows[0].notesSlot=null;}}));
assert.equal(scopedGo({change:rows=>{rows[0].notesSlot=0;}}).rows[0].lanes.notes,'held');
for(const mut of [
 x=>{x.physicalOrdinals[4]++;},
 x=>{x.owner=p.rows[1].owner;},
 x=>{x.edition='Online@119-142';},
 x=>{x.frameSha256=p.rows[1].frameSha256;},
]){
 const altered=globalThis.structuredClone(externalScopes);mut(altered.scopes[0][0]);
 altered.scopes[0][1]=H(sorted(altered.scopes[0][0]));
 assert.throws(()=>scopedGo({scopes:altered}));
}
});

test('matches four-block dated Notes and holds changed order, date count, tail and identity',()=>{
 const r=run(...make({datedFour:true}));
 assert.equal(r.rows[1].notesProfile,'dated');
 assert.equal(r.rows[1].lanes.notes,'matched');
 assert.equal(r.rows[7].lanes.notes,'not-examined');
 for(const datedFault of ['order','count','date','tail','identity']){
  assert.equal(run(...make({datedFour:true,datedFault})).rows[1].lanes.notes,'held',datedFault);
 }
});

test('keeps the existing legacy mixed projector separate from grouped survey admission',()=>{
 const want=[...models[4].slice(1),
  note(id(75),'effectiveDate',[date('2024-02-29'),txt(', '),ref(pl),txt(' and '),ref(usc),txt('.')])];
 const wrapper=id(200),owner=id(100),identifier='/us/usc/t9/s1';
 const frame=W({context:anchors.map(([role,key,n])=>[N+role,key,n]),
  events:node('section',{id:owner,identifier},node('notes',{id:wrapper,type:'uscNote'},want.flatMap(part))),
  outcome:'ordinary',ownerOrdinal:0});
 const decoded=decodeDetachedOwner(frame,{batchOrdinal:0,ancestors:anchors});
 assert.deepEqual(projectMixedOrderedNotesChildren(decoded.children),{wrapper,notes:want});
});

test('matches exact styled Effective Date Notes with one or two dates',()=>{
 for(const styled of [1,2]){
  const result=run(...make({styled}));
  assert.equal(result.rows[1].notesProfile,'ordinary');
  assert.equal(result.rows[1].lanes.notes,'matched');
  for(const styledFault of ['date','locator','order','tail','role','classless','extra-attribute'])
   assert.equal(run(...make({styled,styledFault})).rows[1].lanes.notes,'held',styledFault);
 }
});

test('matches only the exact classless quoted Effective Date profile',()=>{
 const r=run(...make({quoteProfile:true}));
 assert.equal(r.rows[1].notesProfile,'ordinary');
 assert.equal(r.rows[1].lanes.notes,'matched');
 assert.equal(r.rows[7].lanes.notes,'not-examined');
 for(const quoteFault of ['origin','locator','order','boundary','punctuation','tail']){
  assert.equal(run(...make({quoteProfile:true,quoteFault})).rows[1].lanes.notes,'held',quoteFault);
 }
});

test('matches the inline reference and date classless quote without an outside date',()=>{
 const r=run(...make({quoteProfile:'inline-only'}));
 assert.equal(r.rows[1].notesProfile,'ordinary');
 assert.equal(r.rows[1].lanes.notes,'matched');
 assert.equal(r.rows[7].lanes.notes,'not-examined');
 for(const quoteFault of ['locator','whitespace-tail','tail'])
  assert.equal(run(...make({quoteProfile:'inline-only',quoteFault})).rows[1].lanes.notes,'held',quoteFault);
});

test('explicit generic neutral Notes ABI compares independently literal canonical AST and leaves legacy lanes unchanged',()=>{
 const inventoryRaw=sorted(fullInventory)+'\n',scopesRaw=sorted(externalScopes)+'\n';
 const control={inventoryRaw,inventoryPin:H(inventoryRaw),scopesRaw,scopesPin:H(scopesRaw)};
 const [scope,scopeSha256]=externalScopes.scopes[0];
 const wRaw=sorted(witness);
 // Independent literal generic AST for the invented row 0. No candidate projector used to issue the pin.
 const model={schema:'usct.private-neutral-notes-ast/v1',member:p.member,edition:p.edition,memberSha256:p.memberSha256,
   owner:p.rows[0].owner,identifier:p.rows[0].identifier,ownerOrdinal:0,frameSha256:p.rows[0].frameSha256,
   scopeSha256,wrapperSlot:1,wrapper:{id:id(200),type:'uscNote',leadingWhitespace:'',followingWhitespace:'',notes:[
    {id:id(30),topic:'derivation',style:'-uslm-lc:I74',role:null,leadingWhitespace:'',followingWhitespace:'',
     heading:{class:'centered smallCaps',body:{kind:'text',text:'Opaque authored heading'},leadingWhitespace:'',innerTrailingWhitespace:'',followingWhitespace:''},
     paragraphs:[{class:'indent0',style:'-uslm-lc:I21',atoms:[
      {kind:'ref',locator:'/us/act/2024-02-29/ch1/s2',text:'same visible'},
      {kind:'text',text:', '},{kind:'ref',locator:'/us/stat/5/6',text:'same visible'},{kind:'text',text:'.'}
     ],followingWhitespace:''}]}
   ]}};
 const raw=sorted(model),modelBytes=Buffer.byteLength(raw);
 assert.equal(scope.frameSha256,model.frameSha256);
 const runGeneric=(opts={})=>{
  const want={...er[0],readerNotes:{abi:'generic-neutral-notes-ast-v1',scopeSha256,scopeFileSha256:control.scopesPin,
       inventorySha256:control.inventoryPin,modelBytes,...opts.meta},
       lanes:{...er[0].lanes,notes:{...er[0].lanes.notes,value:opts.value??H(raw)}}};
  const e=W({schema:'usct.private-title-profile-survey-expectation/v1',...bindSurvey,rows:[want]});
  const o=W({schema:'usct.private-title-profile-survey-observation/v1',...bindSurvey,rows:opts.noObservation?[]:[ar[0]]});
  return survey(wRaw,H(wRaw),rr,cr,H(cr),e,H(e),o,H(o),control);
 };
 const good=runGeneric();
 assert.equal(good.rows[0].notesProfile,'generic-neutral-notes-ast-v1');
 assert.equal(good.rows[0].lanes.notes,'matched');
 assert.equal(good.rows[0].lanes.operative,'matched');
 assert.equal(good.rows[1].lanes.notes,'not-examined');
 assert.equal(good.rows.length,p.rows.length);
 for(const k of ['censusAuthority','roleAuthority','routeAuthority','searchAuthority','releaseEligible','stageEligible'])assert.equal(good[k],false);
 assert.equal(runGeneric({meta:{modelBytes:modelBytes+1}}).rows[0].lanes.notes,'held');
 assert.equal(runGeneric({value:'1'.repeat(64)}).rows[0].lanes.notes,'held');
 // A legacy model digest cannot become a successful fallback for an explicit generic ABI.
 assert.equal(runGeneric({value:H(W(exactHistorical[0]))}).rows[0].lanes.notes,'held');
 assert.equal(runGeneric({noObservation:true}).rows[0].lanes.notes,'held');
 assert.throws(()=>runGeneric({meta:{scopeSha256:externalScopes.scopes[1][1]}}));
 assert.throws(()=>runGeneric({meta:{scopeFileSha256:'1'.repeat(64)}}));
 assert.throws(()=>runGeneric({meta:{inventorySha256:'1'.repeat(64)}}));
 assert.throws(()=>runGeneric({meta:{modelBytes:0}}));
 assert.throws(()=>runGeneric({meta:{abi:'unknown-generic'}}));
 // Existing legacy scoped reader remains independently literal and matched.
 assert.equal(scopedGo().rows[0].lanes.notes,'matched');
});
