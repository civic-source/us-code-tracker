import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { findElements, generateSectionBody, parseUslmXml } from '@civic-source/transformer';
import { withSubsectionAnchors } from '../../apps/web/src/lib/anchored-entry.js';
import { prepareSourceCorrection } from '../lib/source-correction-candidate.js';
import { auditStagingKey } from '../lib/source-audit-resume.js';
import { projectReviewedDeepItems, deepItemBatchPlan, type DeepItemPlan } from '../lib/source-audit-deep-items.js';

const H=(b:string)=>createHash('sha256').update(b).digest('hex');
const uid=(n:number)=>'id'+String(n).padStart(8,'0')+'-0000-0000-0000-000000000000';
const sub=(label:string,text:string)=>'<subitem><num>'+label+'</num><content>'+text+'</content></subitem>';
const item=(id:number,label:string,body:string,extra='')=>'<item id="'+uid(id)+'"><num>'+label+'</num>'+body+extra+'</item>';
const aa=item(2,'(aa)','<heading>Invented item heading.</heading><content>Invented item text.</content>',
  '<continuation>Invented continuation.</continuation>'+sub('(AA)','Invented lower text.')+sub('(BB)','Invented next text.'));
const bb=item(3,'(bb)','<content>Invented sibling text.</content>');
const aa2=item(4,'(aa)','<content>Invented different parent text.</content>',sub('(AA)','Invented repeated marker.'));
const xml='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0" xmlns:foreign="urn:invented"><section identifier="/us/usc/t23/s1" id="'+uid(1)+'">'
 +'<num>1.</num><heading>Invented section</heading><subsection><num>(a)</num><paragraph><num>(1)</num><subparagraph><num>(A)</num><clause><num>(i)</num>'
 +'<subclause><num>(I)</num>'+aa+bb+'</subclause><subclause><num>(II)</num>'+aa2+'</subclause>'
 +'</clause></subparagraph></paragraph></subsection></section></uscDoc>';
const ownerIdentifier='/us/usc/t23/s1';
const bridge=[
 'import sys,json,hashlib',
 'from pathlib import Path',
 'sys.path.insert(0,sys.argv[1])',
 'from uslm_fidelity import prepare_source,verify_prepared',
 'from uslm_fidelity_deep_items import observe_deep_items,qualify_reviewed_deep_items',
 'source=prepare_source(Path(sys.argv[2]),sys.argv[3])',
 'section=source.section(sys.argv[4])',
 'if len(sys.argv)==5:',
 ' try: print(json.dumps(observe_deep_items(source.document,section),ensure_ascii=False))',
 ' except ValueError: sys.exit(3)',
 'else:',
 ' page=Path(sys.argv[5]); base=verify_prepared(source,sys.argv[4],page,True)',
 ' reviewed=qualify_reviewed_deep_items(source,sys.argv[4],page.read_bytes(),True,base)',
 ' print(json.dumps({"base":base["accepted"],"reviewed":reviewed["accepted"],"issues":[i["reason"] for i in reviewed["issues"]],"same":reviewed==base}))',
].join('\n');
function owner(source:string){
 const r=parseUslmXml(source);if(!r.ok)throw r.error;
 return findElements(findElements(r.value.root,'uscDoc')[0]!.children,'section')[0]!;
}
async function render(body:string){
 const got=await withSubsectionAnchors({body,rendered:{html:''}});
 if(!got.ok)throw got.error;return got.value.rendered.html;
}
it('qualifies only native independent operative seven-level list placement, retaining old fallback behavior',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'civic-invented-deep-items-'));
 try{
  const py=(path:string,source:string,html?:string,mode='-ISB')=>spawnSync('python3',[mode,'-c',bridge,resolve('scripts/python'),path,H(source),ownerIdentifier,...(html?[html]:[])],{encoding:'utf8',timeout:10000,maxBuffer:128*1024});
  const input=join(dir,'input.xml');await writeFile(input,xml,{flag:'wx',mode:0o600});
  const observed=py(input,xml);expect(observed.status,observed.stderr).toBe(0);
  const plan=JSON.parse(observed.stdout) as DeepItemPlan;
  expect(JSON.parse(py(input,xml,undefined,'-ISBO').stdout)).toEqual(plan);
  expect(plan.items.map(x=>[x.role,x.markers])).toEqual([
   ['item',['(a)','(1)','(A)','(i)','(I)','(aa)']],
   ['subitem',['(a)','(1)','(A)','(i)','(I)','(aa)','(AA)']],
   ['subitem',['(a)','(1)','(A)','(i)','(I)','(aa)','(BB)']],
   ['item',['(a)','(1)','(A)','(i)','(I)','(bb)']],
   ['item',['(a)','(1)','(A)','(i)','(II)','(aa)']],
   ['subitem',['(a)','(1)','(A)','(i)','(II)','(aa)','(AA)']],
  ]);
  const parsed=owner(xml),old=generateSectionBody(parsed.children);
  const projected=projectReviewedDeepItems(parsed,plan);
  expect(generateSectionBody(parsed.children)).toBe(old);
  expect(projected.body).not.toBe(old);
  const oldHtml=await render(old),html=await render(projected.body);
  expect(html).toContain('id="subsec-a-1-A-i-I-aa-AA"');
  expect(html).toContain('id="subsec-a-1-A-i-II-aa-AA"');
  const witness=async(name:string,value:string,mode='-ISB')=>{
   const path=join(dir,name+'.html');await writeFile(path,value,{flag:'wx',mode:0o600});
   const run=py(input,xml,path,mode);expect(run.status,run.stderr).toBe(0);expect(run.stderr).toBe('');
   return JSON.parse(run.stdout);
  };
  expect(await witness('old',oldHtml)).toMatchObject({base:false,reviewed:false,same:true});
  for(const mode of ['-ISB','-ISBO'])expect(await witness(mode,html,mode)).toMatchObject({base:false,reviewed:true,issues:[]});
  // Same visible text with lost semantic marker; same marker under a moved
  // structural parent, and an extra hidden attribute all hold.
  const firstSubitem='<li id="subsec-a-1-A-i-I-aa-AA"><strong>(AA)</strong> Invented lower text.</li>';
  const sibling='<li id="subsec-a-1-A-i-I-bb">\n<p><strong>(bb)</strong> Invented sibling text.</p>\n</li>';
  expect(html).toContain(firstSubitem);expect(html).toContain(sibling);
  const moved=html.replace(firstSubitem,'').replace(sibling,sibling.slice(0,-5)+'<ul>'+firstSubitem+'</ul></li>');
  for(const [i,bad] of [
   moved,
   html.replace('<strong>(AA)</strong>','<span>(AA)</span>'),
   html.replace('<strong>(AA)</strong>','<strong hidden>(AA)</strong>'),
   html.replace('<strong>(I)</strong>','<strong>(II)</strong>'),
   html.replace('id="subsec-a-1-A-i-I-aa-AA"','hidden id="subsec-a-1-A-i-I-aa-AA"'),
  ].entries()){
    expect(bad).not.toBe(html);expect(await witness('bad'+i,bad)).toMatchObject({reviewed:false});
  }
  // Namespace-blind candidate parser cannot issue independent scope. Original
  // ET must reject foreign role, duplicate marker/identity, quoted Notes item.
  for(const [i,bad] of [
   xml.replace('<item id="'+uid(2)+'"','<foreign:item id="'+uid(2)+'"').replace('</item>','</foreign:item>'),
   xml.replace('(bb)','(aa)'),
   xml.replace(uid(3),uid(2)),
   xml.replace('</section>','<notes><note><p><quotedContent><item><num>(aa)</num><content>Invented quote.</content></item></quotedContent></p></note></notes></section>'),
   xml.replace('<num>(aa)</num>','<num>aa</num>'),
   xml.replace('<item id="'+uid(2)+'"','<item status="repealed" id="'+uid(2)+'"'),
   xml.replace('<subclause>','<subclause foreign:STATUS="omitted">'),
   xml.replace('<subitem>','<subitem STATUS="transferred">'),
   xml.replace('<content>Invented sibling text.','<content status="repealed">Invented sibling text.'),
   xml.replace('<item id="'+uid(2)+'"','<item foreign:IDENTIFIER="invented-other" id="'+uid(2)+'"'),
   xml.replace('<subclause>','<subclause ID="invented-other">'),
   xml.replace('<section identifier=','<section foreign:IDENTIFIER="invented-other" identifier='),
   xml.replace('</section>','<foreign:shadow foreign:identifier=" /US/USC/T23/S1 "/></section>'),
   xml.replace('</section>','<foreign:shadow IDENTIFIER="/US/USC/T23/S1"/></section>'),
   xml.replace('<item id="'+uid(2)+'"','<item identifier="/invented/native/item" id="'+uid(2)+'"').replace('</section>','<foreign:shadow foreign:IDENTIFIER=" /INVENTED/NATIVE/ITEM "/></section>'),
   xml.replace('<subclause>','<subclause identifier="/invented/native/ancestor">').replace('</section>','<foreign:shadow IDENTIFIER="/INVENTED/NATIVE/ANCESTOR"/></section>'),
  ].entries()){
   const path=join(dir,'source-bad'+i+'.xml');await writeFile(path,bad,{flag:'wx',mode:0o600});
   for(const mode of ['-ISB','-ISBO'])expect(py(path,bad,undefined,mode).status).toBe(3);
  }
  for(const badPlan of [{...plan,items:plan.items.slice(1)},
    {...plan,publisherId:uid(9)},
    {...plan,items:[{...plan.items[0]!,path:[2,1,1,1,1,2]},...plan.items.slice(1)]}])
    expect(()=>projectReviewedDeepItems(parsed,badPlan)).toThrow();
 }finally{await rm(dir,{recursive:true,force:true});}
},60000);


it('binds independent deep item scopes in both full cold aggregate CLI plans and invalidates altered resume scopes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'civic-invented-deep-title-'));
  try{
    const generatedAt='2026-12-24T00:00:00.000Z';
    const sec=(n:number)=>'<section id="ordinary'+n+'" identifier="/us/usc/t23/s'+n+'"><num value="'+n+'">'+n+'.</num><heading>Ordinary heading</heading><content>Invented body.</content></section>';
    const deep=(n:number)=>xml.slice(xml.indexOf('<section '),xml.lastIndexOf('</uscDoc>')).replace('/us/usc/t23/s1"','/us/usc/t23/s'+n+'"').replace('<num>1.</num>','<num>'+n+'.</num>').replace(/id0000000([1-4])/g,(_,d)=>'id'+String(n*10+Number(d)).padStart(8,'0'));
    const mixed=deep(201).replace('</section>','<notes><note><p><signature><name>Invented name</name></signature></p></note></notes></section>');
    const full='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t23"><num value="23">23.</num><heading>Invented title</heading><chapter identifier="/us/usc/t23/ch1"><num value="1">1.</num><heading>Invented chapter</heading>'+Array.from({length:201},(_,i)=>i===0||i===100?deep(i+1):i===200?mixed:sec(i+1)).join('')+'</chapter></title></main></uscDoc>';
    const input=join(root,'input.xml'),archive=join(root,'archive.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,full,{flag:'wx',mode:0o600});
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc23.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'23',releaseLabel:'PL 119-162not155',archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:createHash('sha256').update(zip).digest('hex'),byteLength:zip.length},member:{name:'usc23.xml',sha256:H(full),byteLength:Buffer.byteLength(full)},listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','--quiet','-m','invented empty fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const cli=(name:string,optimized:boolean)=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),'--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at',generatedAt,'--output',join(root,name),'--all',...(optimized?['--title-producer']:[])],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const a=cli('bounded',false),b=cli('optimized',true);
    expect(a.status,a.stderr).toBe(1);expect(b.status,b.stderr).toBe(1);expect(a.stderr).toBe('');expect(b.stderr).toBe('');
    const before=await readFile(join(root,'bounded/audit-manifest.json'),'utf8'),after=await readFile(join(root,'optimized/audit-manifest.json'),'utf8');
    expect(before).toBe(after);expect(JSON.parse(a.stdout)).toEqual(JSON.parse(b.stdout));
    const report=JSON.parse(after);expect(report.operationalFailures).toBe(false);
    expect(report.batches.map((v:{sections:string[]})=>v.sections.length)).toEqual([100,100,1]);
    const rows=report.records.filter((r:{deepItems?:DeepItemPlan})=>r.deepItems);
    expect(rows.map((r:{section:string})=>r.section)).toEqual(['1','101']);
    expect(rows.every((r:{candidatePass:boolean})=>r.candidatePass)).toBe(true);
    expect(report.records.find((r:{section:string})=>r.section==='201')?.candidatePass).toBe(false);
    const plan=JSON.parse(await readFile(join(root,'optimized/title-producer-plan.json'),'utf8'));
    expect(plan.windows.map((w:{deepItemsSha256?:string})=>!!w.deepItemsSha256)).toEqual([true,true,false]);
    for(let i=0;i<2;i++){
      const name='batch-'+String(i).padStart(4,'0')+'-deep-items.json';
      const one=await readFile(join(root,'bounded',name)),two=await readFile(join(root,'optimized',name));
      expect(one.equals(two)).toBe(true);expect(H(two.toString('utf8'))).toBe(plan.windows[i].deepItemsSha256);
    }
    const raw=await readFile(join(root,'bounded/batch-0000-deep-items.json'));
    const pin=H(raw.toString('utf8')),scope={sourceSha:H(full),edition:'PL 119-162not155',owners:['/us/usc/t23/s1']};
    expect([...deepItemBatchPlan(raw,pin,scope).keys()]).toEqual(scope.owners);
    const original=JSON.parse(raw.toString('utf8'));
    for(const bad of [{...original,sourceSha:'0'.repeat(64)},{...original,edition:'PL 119-142'},{...original,rows:[original.rows[0],original.rows[0]]},{...original,rows:[{...original.rows[0],items:[...original.rows[0].items].reverse()}],extra:true}]){
      const bytes=Buffer.from(JSON.stringify(bad,null,2)+'\n');expect(()=>deepItemBatchPlan(bytes,H(bytes.toString()),scope)).toThrow();
    }
    expect(()=>deepItemBatchPlan(raw,'0'.repeat(64),scope)).toThrow();
    const opts={sourceXml:input,expectedSha256:H(full),title:'23',sections:['1'],releaseLabel:scope.edition,generatedAt,purpose:'bounded-audit' as const,outputDirectory:join(root,'bad'),deepItemPlan:{path:join(root,'bounded/batch-0000-deep-items.json'),sha256:pin}};
    expect((await prepareSourceCorrection(opts)).ok).toBe(false);
    const {deepItems,...stripped}=rows[0];
    const args={source:report.source,recipe:report.recipe,generatedAt,record:rows[0],acceptedBytes:null};
    expect(auditStagingKey(args)).not.toBe(auditStagingKey({...args,record:stripped}));
  }finally{await rm(root,{recursive:true,force:true});}
},260000);
