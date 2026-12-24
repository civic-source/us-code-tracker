import {expect,it} from 'vitest';
import {mkdtemp,mkdir,writeFile,rm,symlink,link,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {auditJson,auditSha} from '../lib/source-audit-io.js';
import type {AuditSourceRecord} from '../lib/source-audit-oracle.js';
import {canonicalReportShard,identityReportShard,transportReportShards,composeShardedIndex,verifyShardedIndex,composeCompactShardedIndex,verifyCompactShardedIndex,verifyShardedReportDirectory,shardedOperationalRoster,validateShardedGitWindowMetric,type ShardedHeader,type CompactShardedHeader,type Shard} from '../lib/source-audit-sharded-report.js';

const H=(s:string)=>auditSha(s);
const pin=(s:string)=>({sha256:H(s),byteLength:Buffer.byteLength(s)});
const source=pin('invented exact independent member bytes');
const row=(index:number):AuditSourceRecord=>({index,identifier:'/us/usc/t18/s'+(index+1),section:String(index+1),chapter:'1',identityState:'canonical_single',path:'statutes/title-18/chapter-1/section-'+(index+1)+'.md',locator:'title/chapter/section['+(index+1)+']'});
const held={...row(100),identityState:'noncanonical_group_or_range',path:null};
const roster=[...Array.from({length:100},(_,i)=>row(i)),held,row(101),row(102)];
const canonical=roster.filter(r=>r.identityState==='canonical_single');
const inventoryRaw=auditJson({schemaVersion:'usct.source-fidelity-inventory/v1',source_xml_sha256:source.sha256,title:'18',releaseLabel:'PL 120-1',topLevelSourceRecords:roster.length,rawSectionNodes:roster.length+2,excludedNestedSections:2,normalizationUnicodeVersion:'15.0.0',pythonRuntimeVersion:'3.12.16',records:roster});
const inventory=pin(inventoryRaw);
const dependencyLockSha256=H('lock'),candidateProducerSha256=H('producer'),compilerDistributions={'@civic-source/transformer':H('transformer'),'@civic-source/shared':H('shared'),'@civic-source/types':H('types')};
const recipe=(stream=false,git=false)=>{
  const body={schemaVersion:'usct.source-audit-recipe/v1',nodeVersion:'v24.0.0',pythonVersion:'3.12.16',unicodeVersion:'15.0.0',
    ...(git?{acceptedGitReadProfile:'git-object-batch/v1'}:{}),...(stream?{sourceTransportProfile:'selected-stream-file/v1',titleWitnessProfile:'prepared-source-title/v1'}:{}),reportProfile:'sharded-title-report/v2',
    files:{'pnpm-lock.yaml':dependencyLockSha256,...(git?{'scripts/lib/source-audit-accepted-batch.ts':H('git-helper')} : {}),'scripts/lib/source-audit-sharded-parent.ts':H('parent'),'scripts/lib/source-audit-sharded-report.ts':H('codec'),'scripts/lib/source-audit-stream-member.ts':H('stream'),'scripts/lib/source-audit-title-witness.ts':H('witness'),'scripts/lib/source-correction-candidate.ts':candidateProducerSha256,...(stream?{'scripts/python/private_audit_member_materialize.py':H('materializer'),'scripts/python/private_audit_title_witness.py':H('worker')}: {})},compilerDistributions};
  return {...body,sha256:H(JSON.stringify(body))};
};
const sourceMeta={schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:'PL 120-1',archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:H('invented archive'),byteLength:100},member:{name:'usc18.xml',sha256:source.sha256,byteLength:source.byteLength},listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:'12345678'}};
const extraPath='statutes/title-18/chapter-99/section-1.md';
const acceptedPaths=[canonical[1]!.path!,extraPath].sort(),accepted={paths:acceptedPaths,extraPaths:[extraPath],missingPaths:canonical.map(r=>r.path!).filter(p=>!acceptedPaths.includes(p)).sort()};
const sourceMetaRaw=auditJson(sourceMeta),recipeRaw=auditJson(recipe()),acceptedRaw=auditJson(accepted);
const header:ShardedHeader={sourceSha256:source.sha256,memberBytes:source.byteLength,title:'18',edition:'PL 120-1',inventory,recipeSha256:recipe().sha256,acceptedRef:'a'.repeat(40),generatedAt:'2026-12-24T00:00:00.000Z',acceptedInventorySha256:H(acceptedRaw),sourceInventorySha256:H(sourceMetaRaw),recipeFileSha256:H(recipeRaw),extraAcceptedPaths:1,reportProfile:'sharded-title-report/v2',dependencyLockSha256,candidateProducerSha256,compilerDistributions};
const payload=new Map<string,Buffer>();
const addPayload=(path:string,raw:string|Buffer)=>{const b=Buffer.from(raw);payload.set(path,b);return {path,byteLength:b.length,sha256:auditSha(b)};};
const resultPackets=new Map<string,Record<string,unknown>>();
const witness=(r:AuditSourceRecord,pass:boolean,lane='candidate')=>{
  const id=r.section+'-'+lane,html=addPayload('records/'+id+'.html','invented HTML '+r.index);
  const lanes={editorial_notes:{source:H('e'),rendered:H('e')},operative:{source:H('o'),rendered:H(pass?'o':'x')},source_credit:{source:H('c'),rendered:H('c')}};
  const counts={editorial_notes:0,operative:1,source_credit:0};
  const report={accepted:pass,section:r.identifier,source_xml_sha256:header.sourceSha256,html_sha256:html.sha256,html_kind:'renderer_fragment',scope:'text-lanes-and-list-placement-v1',normalization:'NFC-whitespace-v1',normalization_unicode_version:'invented-version',issues:pass?[]:[{reason:'text_mismatch',lane:'operative',first_difference:0,expected:'invented expected',actual:'invented actual'}],unknown_elements:[],word_counts:counts,canonical_text_sha256:lanes};
  const exitCode=pass?0:1;resultPackets.set(id,{id,exitCode,result:report});
  const raw=addPayload('records/'+id+'-witness.json',auditJson({pass,exitCode,report}));
  return {pass,exitCode,sha256:raw.sha256,canonicalTextSha256:lanes,wordCounts:counts,issues:report.issues,unknownElements:[]};
};
const pass=(r:AuditSourceRecord,b:number)=>({...r,stagingKey:H('key'+r.index),difference:'missing_accepted_path',acceptedReleaseMatches:true,acceptedPathMatches:true,storedSha256:null,candidateSha256:H('candidate'+r.index),candidatePath:'batch-'+String(b).padStart(4,'0')+'-candidate/'+r.path,bodySha256:H('body'+r.index),operationallyComplete:true,storedPass:false,candidatePass:true,classification:'new_source_record_fragment_pass',candidateWitness:witness(r,true),storedWitness:null});
const bad=(r:AuditSourceRecord,b:number)=>({...pass(r,b),candidatePass:false,classification:'current_candidate_blocked',candidateWitness:witness(r,false)});
const producer=(r:AuditSourceRecord)=>({...r,stagingKey:H('key'+r.index),classification:'producer_held',producerHoldReason:'owner-not-emitted',operationallyComplete:true,candidatePass:false,storedPass:false,candidatePath:null,candidateSha256:null,candidateWitness:null,storedWitness:null,storedSha256:null,storedComparison:'not-examined-producer-held'});
const candidates=(rows:AuditSourceRecord[],ordinal:number,h:AuditSourceRecord[]=[] )=>({name:'batch-'+String(ordinal).padStart(4,'0'),sections:rows.map(r=>r.section),candidate:{schemaVersion:'usct.source-correction-candidate/v1',state:'candidate',source:{sha256:header.sourceSha256,byteLength:header.memberBytes},title:header.title,sections:rows.map(r=>r.section).sort(),releaseLabel:header.edition,generatedAt:header.generatedAt,compilerDistributions:header.compilerDistributions,dependencyLockSha256:header.dependencyLockSha256,candidateProducerSha256:header.candidateProducerSha256,files:rows.filter(r=>!h.includes(r)).map(r=>({section:r.section,path:r.path,sha256:H('candidate'+r.index)})),heldSections:h.map(r=>({section:r.section,reason:'owner-not-emitted'}))}});
const initial=candidates(canonical.slice(0,100),0),second=candidates(canonical.slice(100),1,[canonical[101]!]);
const a=canonicalReportShard(0,canonical.slice(0,100),initial,canonical.slice(0,100).map(r=>r.index===0?{...pass(r,0),acceptedPathMatches:false,candidatePass:false,classification:'accepted_path_conflict'}:r.index===1?{...pass(r,0),storedSha256:H('invented accepted bytes'),storedPass:true,storedWitness:witness(r,true,'stored'),classification:'both_fragment_pass'}:pass(r,0)).reverse());
const b=canonicalReportShard(1,canonical.slice(100),second,[bad(canonical[100]!,1),producer(canonical[101]!)]);
const c=identityReportShard(0,[held],[{...held,candidatePass:false,storedPass:false,classification:'identity_unresolved'}]);
addPayload('input.xml','invented exact independent member bytes');
addPayload('inventory.stdout.json',inventoryRaw);
addPayload('audit-source-inventory.json',sourceMetaRaw);addPayload('audit-recipe.json',recipeRaw);addPayload('accepted-audit-inventory.json',acceptedRaw);
for(const batch of [initial,second]){
  addPayload(batch.name+'-candidate-manifest.json',auditJson(batch.candidate));
  const checks=batch.candidate.files.flatMap(f=>['candidate',...(f.section==='2'?['stored']:[])].map(lane=>({id:f.section+'-'+lane,section:'/us/usc/t18/s'+f.section,html:'records/'+f.section+'-'+lane+'.html',fragment:true})));
  for(const f of batch.candidate.files){const r=canonical.find(r=>r.section===f.section)!;addPayload(batch.name+'-candidate/'+f.path,'candidate'+r.index);}
  if(checks.length){
    addPayload(batch.name+'-checks.json',auditJson({schemaVersion:'usct.fidelity-batch/v1',checks}));
    addPayload(batch.name+'.stdout.json',auditJson({schemaVersion:'usct.fidelity-batch-result/v1',source_xml_sha256:header.sourceSha256,checks:checks.map(c=>resultPackets.get(c.id))}));
  }
}
const transport=[...payload].map(([path,raw])=>({path,byteLength:raw.length,sha256:auditSha(raw)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const shards=[a,b,c,...transportReportShards(transport)];
const read=(all:Shard[])=>async(d:Shard['descriptor'])=>all.find(s=>s.descriptor.path===d.path)!.raw;
const ds=(all:Shard[])=>all.map(s=>s.descriptor);
const readStdout=async(p:{path:string})=>payload.get(p.path)!;
const budget=(all:Shard[],tr:typeof transport)=>({bytes:all.reduce((n,s)=>n+s.raw.length,0)+tr.reduce((n,r)=>n+r.byteLength,0)+99,files:all.length+tr.length+1});
const compose=(all=shards,ro=roster,tr=transport,h=header)=>composeShardedIndex(h,ro,ds(all),tr,read(all),readStdout,budget(all,tr));
const modify=(s:Shard,fn:(v:Record<string,unknown>)=>void)=>{const o=JSON.parse(s.raw.toString());fn(o);const raw=Buffer.from(auditJson(o));return {raw,descriptor:{...s.descriptor,byteLength:raw.length,sha256:auditSha(raw)}};};

it('shards exact ordered physical inventory, batch closures and transport without losing held rows',async()=>{
  const raw=await compose(),index=JSON.parse(raw.toString());
  expect(index).toMatchObject({schema:'usct.private-sharded-source-audit/v2',counts:{canonical:102,identityHeld:1,producerHeld:1,witnessPass:100,witnessHeld:1,qualified:99,qualificationHeld:1},transportLeaves:transport.length,selectedFragmentQualified:false,operationalFailures:false,candidateOnly:true,publisherAcquisitionVerified:false,dataAccepted:false,releaseAuthority:false});
  await verifyShardedIndex(raw,auditSha(raw),header,roster,transport,read(shards),readStdout,budget(shards,transport));
  expect((await compose()).equals(raw)).toBe(true);
});
it('refuses reordered/duplicate/missing windows, coherent repins, operationally incomplete and transport aliases',async()=>{
  for(const all of [[b,a,c,...shards.slice(3)],[a,a,c,...shards.slice(3)],[a,c,...shards.slice(3)],shards.slice(0,-1)]){
    await expect(compose(all)).rejects.toThrow();
  }
  const mutation=[modify(a,v=>{(v.records as Record<string,unknown>[])[0]!.operationallyComplete=false;}),
    modify(a,v=>{(v.records as Record<string,unknown>[])[0]!.index=1;}),
    modify(a,v=>{(v.records as Record<string,unknown>[])[1]!.candidatePass=false;}),
    modify(a,v=>{(v.records as Record<string,unknown>[])[0]!.releaseAuthority=true;}),
    modify(a,v=>{(v.records as Record<string,unknown>[])[0]!.candidateOrdinaryTypography='publisher-literal-punctuation/v1';}),
    modify(a,v=>{(v.counts as Record<string,unknown>).qualified=98;}),
    modify(a,v=>{(v.records as unknown[]).pop();})];
  for(const changed of mutation)await expect(compose([changed,...shards.slice(1)])).rejects.toThrow();
  await expect(compose(shards,roster,[...transport,{path:'records/../input.xml',...source}])).rejects.toThrow();
  await expect(compose(shards,roster,[...transport].reverse())).rejects.toThrow();
  const retransport=(tr:typeof transport)=>[a,b,c,...transportReportShards(tr)];
  for(const path of ['records/1-candidate.html','records/1-candidate-witness.json','batch-0000-checks.json','batch-0000.stdout.json','batch-0000-candidate-manifest.json','batch-0000-candidate/'+canonical[0]!.path]){
    const tr=transport.filter(r=>r.path!==path);await expect(compose(retransport(tr),roster,tr)).rejects.toThrow();
  }
  for(const path of ['batch-0000-candidate/'+canonical[0]!.path,'records/1-candidate.html','records/1-candidate-witness.json','batch-0000.stdout.json']){
    const tr=transport.map(r=>r.path===path?{...r,sha256:H('coherently crossed')}:r);
    await expect(compose(retransport(tr),roster,tr)).rejects.toThrow();
  }
  const extra=[...transport,{path:'zzz-extra.xml',...source}].sort((a,b)=>a.path<b.path?-1:1);await expect(compose(retransport(extra),roster,extra)).rejects.toThrow();
  const contradicted=modify(a,v=>{const rows=v.records as Record<string,unknown>[];const w=rows[0]!.candidateWitness as Record<string,unknown>;w.issues=[{reason:'contradictory'}];});
  await expect(compose([contradicted,...shards.slice(1)])).rejects.toThrow();
  await expect(composeShardedIndex(header,roster,ds(shards),transport,read(shards),readStdout,{bytes:16*1024**3,files:200000})).rejects.toThrow();
  await expect(composeShardedIndex(header,roster,ds(shards),transport,read(shards),readStdout,{bytes:1,files:1})).rejects.toThrow();
  await expect(compose(shards,roster,transport,{...header,inventory:source})).rejects.toThrow();
  async function crossed(path:string,value:unknown,field:'sourceInventorySha256'|'recipeFileSha256'|'acceptedInventorySha256',extra:Partial<ShardedHeader>={}){
    const raw=Buffer.from(auditJson(value)),p={path,byteLength:raw.length,sha256:auditSha(raw)};
    const tr=transport.map(r=>r.path===path?p:r),all=[a,b,c,...transportReportShards(tr)];
    await expect(composeShardedIndex({...header,[field]:p.sha256,...extra},roster,ds(all),tr,read(all),async(q)=>q.path===path?raw:readStdout(q),budget(all,tr))).rejects.toThrow();
  }
  await crossed('audit-source-inventory.json',{...sourceMeta,archive:{...sourceMeta.archive,url:'https://example.invalid/invented.zip'}},'sourceInventorySha256');
  await crossed('audit-source-inventory.json',{...sourceMeta,member:{...sourceMeta.member,sha256:H('different member')}},'sourceInventorySha256');
  await crossed('accepted-audit-inventory.json',{paths:[extraPath],extraPaths:[extraPath],missingPaths:canonical.map(r=>r.path!).sort()},'acceptedInventorySha256');
  await crossed('accepted-audit-inventory.json',{...accepted,extraPaths:[]},'acceptedInventorySha256');
  const {sha256:oldRecipe,...badRecipeBody}=recipe();void oldRecipe;
  const badRecipe={...badRecipeBody,files:{...badRecipeBody.files,'pnpm-lock.yaml':H('different lock')}};
  const badRecipeSha=H(JSON.stringify(badRecipe));
  await crossed('audit-recipe.json',{...badRecipe,sha256:badRecipeSha},'recipeFileSha256',{recipeSha256:badRecipeSha});

  await expect(compose(shards,roster,transport,{...header,candidateOrdinaryTypography:'publisher-literal-punctuation/v1'})).rejects.toThrow();
  await expect(compose(shards,[...roster.slice(0,1),roster[0]!,...roster.slice(2)])).rejects.toThrow();
  const aliases=roster.map((r,i)=>i===101?{...r,section:roster[0]!.section,identifier:roster[0]!.identifier,path:roster[0]!.path}:r);await expect(compose(shards,aliases)).rejects.toThrow();
  const raw=await compose(),index=JSON.parse(raw.toString());index.releaseAuthority=true;const mutated=Buffer.from(auditJson(index));
  await expect(verifyShardedIndex(mutated,auditSha(mutated),header,roster,transport,read(shards),readStdout,budget(shards,transport))).rejects.toThrow();
});

it('reads exact held report leaves and inventory, refusing extra, hardlinked or symlinked report output',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-sharded-report-'));
  try{
    const invraw=inventoryRaw;
    const h={...header,inventory:pin(invraw)},tr=transport.map(r=>r.path==='inventory.stdout.json'?{path:r.path,...h.inventory}:r);
    const all=[a,b,c,...transportReportShards(tr)];
    const raw=await compose(all,roster,tr,h),indexPin={byteLength:raw.length,sha256:auditSha(raw)};
    for(const p of tr){
      const target=join(root,p.path);await mkdir(dirname(target),{recursive:true,mode:0o700});
      await writeFile(target,p.path==='inventory.stdout.json'?invraw:payload.get(p.path)!,{mode:0o400,flag:'wx'});
    }
    for(const s of all)await writeFile(join(root,s.descriptor.path),s.raw,{mode:0o400,flag:'wx'});
    await writeFile(join(root,'audit-report-v2-index.json'),raw,{mode:0o400,flag:'wx'});
    await verifyShardedReportDirectory(root,indexPin,h,roster,tr);
    for(const name of ['audit-report-v2-extra.json','batch-9999-phase-metrics.json','audit-manifest.json','title-producer.stdout.txt']){
      const extra=join(root,name);await writeFile(extra,'invented extra',{mode:0o400,flag:'wx'});
      await expect(verifyShardedReportDirectory(root,indexPin,h,roster,tr)).rejects.toThrow();await unlink(extra);
    }
    const emptyDir=join(root,'batch-9999-candidate');await mkdir(emptyDir,{mode:0o700});
    await expect(verifyShardedReportDirectory(root,indexPin,h,roster,tr)).rejects.toThrow();await rm(emptyDir,{recursive:true});
    const first=join(root,all[0]!.descriptor.path),alias=join(root,'invented-alias');
    await link(first,alias);await expect(verifyShardedReportDirectory(root,indexPin,h,roster,tr)).rejects.toThrow();await unlink(alias);
    await unlink(first);await writeFile(alias,all[0]!.raw,{mode:0o400,flag:'wx'});await symlink(alias,first);
    await expect(verifyShardedReportDirectory(root,indexPin,h,roster,tr)).rejects.toThrow();
  }finally{await rm(root,{recursive:true,force:true});}
});


it('joins explicit streaming and parse-once canonical companions and pinned operational receipts without widening v1',async()=>{
  const stamp=['1','2','33024','1000','1000','1',String(header.memberBytes),'1','1'],dir=['1','3','16832','1000','1000'];
  const archiveStamp=['1','4','33188','1000','1000','1','100','1','1'];
  const materialization={archive:{bytes:100,entries:2,sha256:H('invented archive')},archiveStamp,candidateOnly:true,member:{bytes:header.memberBytes,crc32:'12345678',name:'usc18.xml',sha256:header.sourceSha256},originalMemberEofVerified:true,outerCustodyVerified:true,outputIdentity:dir,publisherAcquisitionVerified:false,releaseAuthority:false,retained:{name:'input.xml',stamp},retainedReadbackVerified:true,schema:'usct.private-audit-selected-materialization-transport/v1'};
  const materializationPin=addPayload('input-materialization.json',JSON.stringify(materialization)+'\n');
  const extras:typeof transport=[],windows=[],resultRows=[];
  const oldPin=(p:{byteLength:number;sha256:string})=>({bytes:p.byteLength,sha256:p.sha256});
  for(const b of [initial,second]){
    const cand=transport.find(r=>r.path===b.name+'-candidate-manifest.json')!,ck=transport.find(r=>r.path===b.name+'-checks.json')!,std=transport.find(r=>r.path===b.name+'.stdout.json')!;
    const checks=JSON.parse(payload.get(ck.path)!.toString()).checks as {id:string;html:string}[];
    const hp=addPayload(b.name+'-witness-pins.json',auditJson({schema:'usct.private-title-witness-html-pins/v1',rows:checks.map(c=>{const p=transport.find(r=>r.path===c.html)!;return {id:c.id,html:c.html,bytes:p.byteLength,sha256:p.sha256};})}));
    const copy=addPayload('title-witness-result/'+std.path,payload.get(std.path)!);extras.push(hp,copy);
    windows.push({name:b.name,candidateManifest:oldPin(cand),checks:oldPin(ck),htmlPins:oldPin(hp)});
    resultRows.push({name:b.name,checks:checks.length,exitCode:b===initial?0:1,bytes:std.byteLength,sha256:std.sha256});
  }
  const plan=addPayload('title-witness-plan.json',auditJson({schema:'usct.private-audit-title-witness-plan/v2',source:{bytes:header.memberBytes,sha256:header.sourceSha256,stamp,title:header.title,edition:header.edition},rootIdentity:dir,inventory:oldPin(header.inventory),windows,maxOutputBytes:4*1024**2}));
  const receipt=addPayload('title-witness-result/receipt.json',JSON.stringify({schema:'usct.private-audit-title-witness-result/v1',planSha256:plan.sha256,sourceSha256:header.sourceSha256,windows:resultRows,exitCode:1,candidateOnly:true,releaseAuthority:false})+'\n');
  const op=addPayload('title-witness-operation.json',auditJson({schema:'usct.private-title-witness-operation/v1',planSha256:plan.sha256,elapsedMs:1,exitCode:1,stdout:{bytes:0,sha256:H('')},stderr:{bytes:0,sha256:H('')},releaseAuthority:false}));
  extras.push(plan,receipt);
  const streamRecipe=recipe(true),streamRecipePayload=addPayload('invented-stream-recipe',auditJson(streamRecipe));
  const tr=[...transport.map(p=>p.path==='audit-recipe.json'?{...streamRecipePayload,path:p.path}:p),...extras].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const bare=(p:{byteLength:number;sha256:string})=>({byteLength:p.byteLength,sha256:p.sha256});
  const h:ShardedHeader={...header,recipeSha256:streamRecipe.sha256,recipeFileSha256:streamRecipePayload.sha256,sourceTransportProfile:'selected-stream-file/v1',inputMaterializationReceipt:bare(materializationPin),titleWitnessProfile:'prepared-source-title/v1',titleWitnessOperation:bare(op),titleWitnessReceipt:bare(receipt)};
  const all=[a,b,c,...transportReportShards(tr)];
  const operational=shardedOperationalRoster(roster,[0,1]);
  const physical={bytes:budget(all,tr).bytes+op.byteLength+materializationPin.byteLength,files:budget(all,tr).files+operational.length};
  const streamRead=async(p:{path:string})=>p.path==='audit-recipe.json'?payload.get(streamRecipePayload.path)!:readStdout(p);
  await expect(composeShardedIndex(h,roster,ds(all),tr,read(all),streamRead,budget(all,tr))).rejects.toThrow();
  const raw=await composeShardedIndex(h,roster,ds(all),tr,read(all),streamRead,physical);
  await verifyShardedIndex(raw,auditSha(raw),h,roster,tr,read(all),streamRead,physical);
  expect(JSON.parse(raw.toString()).operationalPaths).toMatchObject(operational);
  for(const path of [plan.path,receipt.path,extras[0]!.path,extras[1]!.path]){
    const missing=tr.filter(p=>p.path!==path),sh=[a,b,c,...transportReportShards(missing)];
    await expect(composeShardedIndex(h,roster,ds(sh),missing,read(sh),streamRead,physical)).rejects.toThrow();
  }
  const gitRecipe=recipe(true,true),gitPayload=addPayload('invented-git-recipe',auditJson(gitRecipe));
  const gitTransport=tr.map(p=>p.path==='audit-recipe.json'?{...gitPayload,path:p.path}:p),gitShards=[a,b,c,...transportReportShards(gitTransport)];
  const gitHeader:ShardedHeader={...h,acceptedGitReadProfile:'git-object-batch/v1',recipeSha256:gitRecipe.sha256,recipeFileSha256:gitPayload.sha256};
  const gitRead=async(p:{path:string})=>p.path==='audit-recipe.json'?payload.get(gitPayload.path)!:streamRead(p);
  const gitBudget={bytes:budget(gitShards,gitTransport).bytes+op.byteLength+materializationPin.byteLength,files:budget(gitShards,gitTransport).files+operational.length};
  const gitRaw=await composeShardedIndex(gitHeader,roster,ds(gitShards),gitTransport,read(gitShards),gitRead,gitBudget);
  await verifyShardedIndex(gitRaw,auditSha(gitRaw),gitHeader,roster,gitTransport,read(gitShards),gitRead,gitBudget);
  expect(JSON.parse(gitRaw.toString()).header.acceptedGitReadProfile).toBe('git-object-batch/v1');
  // Explicit compact semantic profile uses the exact same invented logical
  // owner/witness packets, not V2's physical directory assertion.
  const compactFiles=['scripts/lib/source-audit-compact-evidence.mjs','scripts/lib/source-audit-compact-window.mjs','scripts/lib/source-audit-compact-verify.ts','scripts/lib/source-audit-compact-logical-transport.mjs','scripts/python/private_audit_compact_evidence.py','scripts/python/private_audit_compact_window_reader.py','scripts/python/private_audit_compact_witness_window.py','scripts/python/private_audit_compact_title_windows.py','scripts/python/private_audit_compact_verify_window.py'];
  const {sha256:_oldDigest,...gitBody}=gitRecipe;
  const compactBody={...gitBody,titleWitnessProfile:'prepared-source-compact-title/v1',reportProfile:'sharded-title-compact-html/v3',files:Object.fromEntries(Object.entries({...gitBody.files,...Object.fromEntries(compactFiles.map(p=>[p,H('invented '+p)]))}).sort(([a],[b])=>a<b?-1:a>b?1:0))};
  const compactRecipe={...compactBody,sha256:H(JSON.stringify(compactBody))};
  const recipePin=addPayload('invented-compact-recipe',auditJson(compactRecipe));
  for(const laneWidth of [undefined,16*1024**2,16*1024**2+1]){
    const widerPath=JSON.parse(payload.get(windows[0]!.name+'-checks.json')!.toString()).checks[0].html as string;
    const compactTransport=gitTransport.map(p=>laneWidth!==undefined&&p.path===widerPath?{...p,byteLength:laneWidth}:p);
    const compactWindows=[],packs=[],companions:typeof transport=[],compactWitnessWindows=[];
    for(const w of windows){
      const name=w.name,packedRelative='compact-evidence/packed-'+name.slice(6);
      const checks=JSON.parse(payload.get(name+'-checks.json')!.toString()).checks as {id:string;html:string}[];
      const expected=checks.map(c=>{const p=compactTransport.find(r=>r.path===c.html)!;return {path:p.path,byteLength:p.byteLength,sha256:p.sha256};});
      const hp=pin(auditJson({schema:'usct.private-title-witness-html-pins/v1',rows:checks.map((c,i)=>({id:c.id,html:c.html,bytes:expected[i]!.byteLength,sha256:expected[i]!.sha256}))}));
      const hpIdx=compactTransport.findIndex(p=>p.path===name+'-witness-pins.json');
      compactTransport[hpIdx]={...compactTransport[hpIdx]!,...hp};
      compactWitnessWindows.push({...w,htmlPins:oldPin(hp)});
      const index={path:packedRelative+'/evidence-index.json',byteLength:200,sha256:H('invented index '+name)};
      const archive={path:packedRelative+'/evidence.gzframes',byteLength:300,sha256:H('invented archive '+name)};
      const rawBytes=expected.reduce((n,r)=>n+r.byteLength,0);
      const vp=addPayload(name+'-compact-html-verify-plan.json',auditJson({schema:'usct.private-compact-html-verify-plan/v1',batch:name,packedRelative,indexSha256:index.sha256,expected,archiveBytes:archive.byteLength,rawBytes,candidateOnly:true,releaseAuthority:false}));
      const vr=addPayload(name+'-compact-html-verify-receipt.json',JSON.stringify({entries:expected.length,rawBytes,archiveBytes:archive.byteLength,indexSha256:index.sha256,releaseAuthority:false})+'\n');
      const rt=addPayload(name+'-compact-html-retirement.json',auditJson({schema:'usct.private-compact-html-retirement/v1',batch:name,planSha256:vp.sha256,verificationSha256:vr.sha256,indexSha256:index.sha256,retiredScratchLeaves:expected.length,candidateOnly:true,releaseAuthority:false}));
      companions.push(vp,vr,rt);
      compactWindows.push({batch:name,packedRelative,indexSha256:index.sha256,indexBytes:index.byteLength,archiveBytes:archive.byteLength,rawBytes,planSha256:vp.sha256,verificationSha256:vr.sha256,retirementSha256:rt.sha256});
      packs.push({batch:name,packedRelative,index,archive,expected,planSha256:vp.sha256,verificationSha256:vr.sha256,retirementSha256:rt.sha256});
    }
    const cp=addPayload('invented-compact-plan',auditJson({...JSON.parse(payload.get(plan.path)!.toString()),schema:'usct.private-audit-title-witness-plan/v3',compactProfile:'compact-html-window/v1',compactWindows,windows:compactWitnessWindows,maxOutputBytes:32*1024**2,compactScratchRelative:'compact-witness-scratch'}));
    const cr=addPayload('invented-compact-receipt',JSON.stringify({schema:'usct.private-audit-title-witness-result/v2',planSha256:cp.sha256,sourceSha256:header.sourceSha256,windows:resultRows,exitCode:1,candidateOnly:true,releaseAuthority:false,compactProfile:'compact-html-window/v1',compactWindowsSha256:H(auditJson(compactWindows)),compactTransportOnly:true})+'\n');
    const co=addPayload('invented-compact-op',auditJson({schema:'usct.private-title-witness-operation/v2',planSha256:cp.sha256,elapsedMs:1,exitCode:1,stdout:{bytes:0,sha256:H('')},stderr:{bytes:0,sha256:H('')},releaseAuthority:false,compactProfile:'compact-html-window/v1'}));
    const ctr=compactTransport.map(p=>p.path==='audit-recipe.json'?{...recipePin,path:p.path}:p.path===plan.path?{...cp,path:p.path}:p.path===receipt.path?{...cr,path:p.path}:p);
    const cm=addPayload('audit-compact-transport.json',auditJson({schema:'usct.private-compact-transport-manifest/v1',profile:'sharded-title-compact-html/v3',logicalTransportSha256:H(JSON.stringify(ctr)),packs,candidateOnly:true,releaseAuthority:false}));
    const ch:CompactShardedHeader={...gitHeader,reportProfile:'sharded-title-compact-html/v3',titleWitnessProfile:'prepared-source-compact-title/v1',compactProfile:'compact-html-window/v1',compactTransportManifest:bare(cm),
      recipeSha256:compactRecipe.sha256,recipeFileSha256:recipePin.sha256,titleWitnessOperation:bare(co),titleWitnessReceipt:bare(cr)};
    const ca=[a,b,c,...transportReportShards(ctr)];
    const cb={bytes:budget(ca,ctr).bytes+co.byteLength+materializationPin.byteLength+cm.byteLength+companions.reduce((n,p)=>n+p.byteLength,0)+packs.reduce((n,p)=>n+p.index.byteLength,0),
      files:budget(ca,ctr).files+operational.length+companions.length+packs.length+1};
    const compactRead=async(p:{path:string})=>p.path==='audit-recipe.json'?payload.get(recipePin.path)!:p.path===plan.path?payload.get(cp.path)!:p.path===receipt.path?payload.get(cr.path)!:p.path===op.path?payload.get(co.path)!:readStdout(p);
    if(laneWidth!==undefined&&laneWidth>16*1024**2){
      await expect(composeCompactShardedIndex(ch,roster,ds(ca),ctr,read(ca),compactRead,cb)).rejects.toThrow();
      continue;
    }
    const compactIndex=await composeCompactShardedIndex(ch,roster,ds(ca),ctr,read(ca),compactRead,cb);
    expect(JSON.parse(compactIndex.toString())).toMatchObject({schema:'usct.private-sharded-source-audit/v3',counts:JSON.parse(gitRaw.toString()).counts,releaseAuthority:false});
    await verifyCompactShardedIndex(compactIndex,auditSha(compactIndex),ch,roster,ctr,read(ca),compactRead,cb);
    await expect(composeShardedIndex(ch as unknown as ShardedHeader,roster,ds(ca),ctr,read(ca),compactRead,cb)).rejects.toThrow();
    await expect(composeCompactShardedIndex({...ch,compactTransportManifest:{...ch.compactTransportManifest,sha256:H('wrong detached manifest')}},roster,ds(ca),ctr,read(ca),compactRead,cb)).rejects.toThrow();
    await expect(composeCompactShardedIndex(ch,roster,ds(ca),ctr,read(ca),compactRead,{...cb,bytes:1})).rejects.toThrow();

    const wrongManifest=JSON.parse(payload.get(cm.path)!.toString());
    wrongManifest.packs[0].planSha256=wrongManifest.packs[1].planSha256;
    const wrong=addPayload(cm.path,auditJson(wrongManifest));
    await expect(composeCompactShardedIndex({...ch,compactTransportManifest:bare(wrong)},roster,ds(ca),ctr,read(ca),compactRead,cb)).rejects.toThrow();
  }
  const crossedGit={...gitHeader};delete crossedGit.acceptedGitReadProfile;
  await expect(composeShardedIndex(crossedGit,roster,ds(gitShards),gitTransport,read(gitShards),gitRead,gitBudget)).rejects.toThrow();
  const withoutProfile={...h};delete withoutProfile.titleWitnessProfile;delete withoutProfile.titleWitnessOperation;delete withoutProfile.titleWitnessReceipt;
  await expect(composeShardedIndex(withoutProfile,roster,ds(all),tr,read(all),streamRead,physical)).rejects.toThrow();
  const changed=addPayload('invented-bad-op',auditJson({schema:'usct.private-title-witness-operation/v1',planSha256:plan.sha256,elapsedMs:1,exitCode:0,stdout:{bytes:0,sha256:H('')},stderr:{bytes:0,sha256:H('')},releaseAuthority:false}));
  const badHeader={...h,titleWitnessOperation:bare(changed)};
  const badRead=async(p:{path:string})=>p.path==='title-witness-operation.json'?payload.get(changed.path)!:streamRead(p);
  await expect(composeShardedIndex(badHeader,roster,ds(all),tr,read(all),badRead,physical)).rejects.toThrow();
  for(const badMaterialization of [{...materialization,archiveStamp:archiveStamp.map((v,i)=>i===6?'99':v)},{...materialization,member:{...materialization.member,crc32:'87654321'}}]){
    const changed=addPayload('invented-bad-materialization',JSON.stringify(badMaterialization)+'\n');
    const badHeader={...h,inputMaterializationReceipt:bare(changed)};
    const badRead=async(p:{path:string})=>p.path==='input-materialization.json'?payload.get(changed.path)!:streamRead(p);
    await expect(composeShardedIndex(badHeader,roster,ds(all),tr,read(all),badRead,physical)).rejects.toThrow();
  }
});


it('derives only exact per-window operational names, including held owner plans and emitted-only stderr',()=>{
  const scopes=roster.map((r,i)=>i===0?{...r,footnote:{invented:true}}:i===99?{...r,notesTables:{invented:true}}:i===101?{...r,operativeBlank:{invented:true}}:i===102?{...r,deepItems:{invented:true}}:r) as AuditSourceRecord[];
  // Both physical canonical windows exist; last is entirely producer-held.
  const names=shardedOperationalRoster(scopes,[0]);
  expect(names).toMatchObject([
    'audit-operation.json','batch-0000-candidate/candidate-manifest.json','batch-0000-footnotes.json','batch-0000-phase-metrics.json','batch-0000-tables.json','batch-0000.stderr.txt',
    'batch-0001-candidate/candidate-manifest.json','batch-0001-deep-items.json','batch-0001-operative-blanks.json','batch-0001-phase-metrics.json',
    'input-materialization.json','inventory.stderr.txt','title-producer-plan.json','title-producer-result/receipt.json','title-producer.stderr.txt','title-producer.stdout.txt','title-witness-operation.json',
  ].sort());
  for(const bad of [[1,0],[0,0],[2],[-1],[0,2]]){
    let held=false;try{shardedOperationalRoster(scopes,bad);}catch{held=true;}expect(held).toBe(true);
  }
  expect(names.includes('batch-9999-phase-metrics.json')).toBe(false);
  expect(names.includes('audit-manifest.json')).toBe(false);
  expect(names.includes('batch-0001.stderr.txt')).toBe(false);
});


it('checks exact #698 aggregate Git-window telemetry versus legacy per-owner grammar',()=>{
  const owners=canonical.slice(0,100),acceptedSet=new Set(acceptedPaths);
  const first={phase:'accepted-git-window',section:null,lane:null,elapsedMs:3,inputBytes:null,outputBytes:12,records:100,presentRecords:1,gitInvocations:3};
  const tail={phase:'stage',section:null,lane:null,elapsedMs:2,inputBytes:null,outputBytes:null};
  const metric={schema:'usct.private-source-audit-phase-metrics/v2',batch:'batch-0000',completed:true,acceptedGitReadProfile:'git-object-batch/v1',rows:[first,tail],releaseAuthority:false};
  const raw=(x:unknown)=>Buffer.from(auditJson(x));
  validateShardedGitWindowMetric(raw(metric),'batch-0000',owners,acceptedSet,'git-object-batch/v1');
  const legacy={schema:'usct.private-source-audit-phase-metrics/v1',batch:'batch-0000',completed:true,rows:[...owners.map(r=>({phase:'accepted-git',section:r.section,lane:'stored',elapsedMs:0,inputBytes:null,outputBytes:acceptedSet.has(r.path!)?12:null})),tail],releaseAuthority:false};
  validateShardedGitWindowMetric(raw(legacy),'batch-0000',owners,acceptedSet);
  for(const bad of [
    {...metric,rows:[{...first,presentRecords:2},tail]},
    {...metric,rows:[{...first,records:99},tail]},
    {...metric,rows:[{...first,gitInvocations:2},tail]},
    {...metric,rows:[{...first,outputBytes:3*1024**2},tail]},
    {...metric,rows:[tail,first]},
    {...metric,rows:[first,first,tail]},
    {...metric,rows:[first,legacy.rows[0],tail]},
    {...metric,completed:false},
    {...metric,releaseAuthority:true},
    legacy,
  ]){
    let held=false;try{validateShardedGitWindowMetric(raw(bad),'batch-0000',owners,acceptedSet,'git-object-batch/v1');}catch{held=true;}expect(held).toBe(true);
  }
  let held=false;try{validateShardedGitWindowMetric(raw(metric),'batch-0000',owners,acceptedSet);}catch{held=true;}expect(held).toBe(true);
});
