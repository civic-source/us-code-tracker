import { spawnSync, execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { findElements, generateSectionBody, parseUslmXml } from '@civic-source/transformer';
import { generateReviewedNotesTableBody, type NotesTablePlan } from '../lib/source-audit-notes-tables.js';
import { renderReviewedNotesTables, LITERAL_CANDIDATE_TABLE_PROFILE } from '../../apps/web/src/lib/audit-notes-table-renderer.js';

// Authored invented source only: native two/three header rows, three columns,
// multiple p, empty td, inert locator, small caps, duplicate-looking titles,
// and an unrelated editorial note between two distinct source-owned tables.
const xml="<uscDoc xmlns=\"http://xml.house.gov/schemas/uslm/1.0\"><section identifier=\"/us/usc/t32/s1\" id=\"id00000000-0000-0000-0000-000000000001\"><num>1.</num><heading>Invented heading</heading><content>Invented operative.</content><notes id=\"id00000000-0000-0000-0000-000000000002\" type=\"uscNote\"><note id=\"id00000000-0000-0000-0000-000000000003\" topic=\"historicalAndRevision\"><table xmlns=\"http://www.w3.org/1999/xhtml\" id=\"id00000000-0000-0000-0000-000000000004\" class=\"HNR\" width=\"50%\" style=\"border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;\"><colgroup><col style=\"min-width:38pt;\"/><col style=\"width:84pt; max-width:84pt;\"/><col style=\"width:84pt; max-width:84pt;\"/></colgroup><thead><tr class=\"title\"><th colspan=\"3\"><p><span style=\"font-variant:small-caps\">Invented title</span></p></th></tr><tr class=\"header\"><th><p><i>First</i></p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p>Before &amp; <a href=\"/us/stat/1/2\">Citation</a><span class=\"date\"></span> tail.</p><p class=\"leaders\">More text.</p></td><td><p><span class=\"date\">Invented date</span></p></td><td/></tr></tbody></table><p>Following original note.</p></note><note id=\"id00000000-0000-0000-0000-000000000005\" topic=\"historicalAndRevision\">Between original notes.</note><note id=\"id00000000-0000-0000-0000-000000000006\" topic=\"historicalAndRevision\"><table xmlns=\"http://www.w3.org/1999/xhtml\" id=\"id00000000-0000-0000-0000-000000000007\" class=\"HNR\" width=\"50%\" style=\"border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;\"><colgroup><col style=\"min-width:38pt;\"/><col style=\"width:84pt; max-width:84pt;\"/><col style=\"width:84pt; max-width:84pt;\"/></colgroup><thead><tr class=\"title\"><th colspan=\"3\"><p><span style=\"font-variant:small-caps\">Invented title</span></p></th></tr><tr class=\"title\"><th colspan=\"3\"><p>Another invented title</p></th></tr><tr class=\"header\"><th><p><i>First</i></p></th><th><p>Second</p></th><th><p>Third</p></th></tr></thead><tbody><tr><td><p>Before &amp; <a href=\"/us/stat/1/2\">Citation</a> tail.</p><p class=\"leaders\">More text.</p></td><td><p><span class=\"date\">Invented date</span></p></td><td/></tr></tbody></table><p>Final original note.</p></note></notes></section></uscDoc>";
const ownerIdentifier='/us/usc/t32/s1';
const entry = [
  'import sys,json,hashlib,tempfile; from pathlib import Path',
  'sys.path.insert(0,sys.argv[1])',
  'from uslm_fidelity import prepare_source,verify_prepared',
  'from uslm_fidelity_notes_tables import observe_notes_tables,qualify_reviewed_notes_tables',
  'payload=json.load(sys.stdin); raw=payload["xml"].encode("utf-8")',
  'with tempfile.TemporaryDirectory() as folder:',
  ' p=Path(folder); (p/"input.xml").write_bytes(raw)',
  ' source=prepare_source(p/"input.xml",hashlib.sha256(raw).hexdigest()); section=source.section(payload["owner"])',
  ' if "html" not in payload:',
  '  try: print(json.dumps(observe_notes_tables(source.document,section)))',
  '  except ValueError: print(json.dumps({"held":True}))',
  ' else:',
  '  html=payload["html"].encode("utf-8"); (p/"candidate.html").write_bytes(html)',
  '  baseline=verify_prepared(source,payload["owner"],p/"candidate.html",True)',
  '  reviewed=qualify_reviewed_notes_tables(source,payload["owner"],html,True,baseline)',
  '  print(json.dumps({"originalAccepted":baseline["accepted"],"reviewedAccepted":reviewed["accepted"],"unchanged":reviewed==baseline,"issues":[x["reason"] for x in reviewed["issues"]]}))',
].join('\n');
function independent(html?:string,mode='-ISB',source=xml) {
  const r=spawnSync('python3',[mode,'-c',entry,resolve('scripts/python')],{
    input:JSON.stringify({xml:source,owner:ownerIdentifier,...(html===undefined?{}:{html})}),
    encoding:'utf8',timeout:10_000,maxBuffer:64*1024 });
  expect(r.error,r.stderr).toBeUndefined();expect(r.status,r.stderr).toBe(0);expect(r.stderr).toBe('');
  return JSON.parse(r.stdout);
}
function parsedOwner(source=xml){
  const result=parseUslmXml(source);if(!result.ok)throw result.error;
  return findElements(findElements(result.value.root,'uscDoc')[0]!.children,'section')[0]!;
}
it('renders actual independently placed HNR Notes tables instead of leaked operative GFM, retaining headers and inert references', async()=>{
  const plan=independent() as NotesTablePlan;
  expect(independent(undefined,'-ISBO')).toEqual(plan);
  const owner=parsedOwner(),legacy=generateSectionBody(owner.children);
  expect(legacy.split('## Notes')[0]).toContain('Invented title');
  expect(legacy).toContain('Col 2');
  const candidate=generateReviewedNotesTableBody(owner,plan);
  expect(candidate.body.split('## Notes')[0]).not.toContain('Invented title');
  expect(candidate.tables).toHaveLength(2);
  const html=await renderReviewedNotesTables(candidate,plan);
  expect(html.match(/<table /g)).toHaveLength(2);
  expect(html.match(/<th colspan="3">/g)).toHaveLength(3);
  expect(html).not.toContain('CIVIC-NOTES-TABLE-');
  expect(html).not.toContain('href="/us/stat/1/2"');
  expect(html).toContain('data-source-locator-sha256="'+createHash('sha256').update('/us/stat/1/2').digest('hex')+'"');
  expect(html).toContain('data-source-variant="small-caps"');
  expect(html).toContain('data-source-variant="date"');
  expect(html).toContain('Between original notes.');
  for(const mode of ['-ISB','-ISBO']){
    expect(independent(html,mode)).toEqual({originalAccepted:false,reviewedAccepted:true,unchanged:false,issues:[]});
  }
  const first=html.indexOf('<table '),end=html.indexOf('</table>',first)+8;
  for(const bad of [
    html.replace('colspan="3"','colspan="2"'), html.replace('<th><p><i>First</i></p></th>','<td><p><i>First</i></p></td>'),
    html.replace('data-source-role="inert-citation"','data-source-role="wrong"'),
    html.replace('data-source-locator-sha256="'+createHash('sha256').update('/us/stat/1/2').digest('hex')+'"','data-source-locator-sha256="'+'0'.repeat(64)+'"'),
    html.replace('data-source-variant="small-caps"','data-source-variant="date"'),
    html.replace('<th colspan="3">','<th colspan="2" colspan="3">'),
    html.replace('<span data-source-variant="date"></span> tail.','<span data-source-variant="date"/> tail.'),
    html.replace('<table data-editorial-note=','<table hidden data-editorial-note='),
    html.slice(0,first)+html.slice(first,end)+html.slice(first),
    html.slice(0,first)+html.slice(end)+html.slice(first,end),
  ]){
    expect(bad).not.toBe(html);
    expect(independent(bad)).toMatchObject({reviewedAccepted:false,unchanged:true});
  }
},30_000);

it('refuses wrong source table ownership, cell geometry, active locator and incoherent detached digest', async()=>{
  const plan=independent() as NotesTablePlan;
  for(const bad of [
    {...plan,ownerIdentifier:'/us/usc/t32/s2'},
    {...plan,tables:[{...plan.tables[0]!,path:[3,1,0] as [number,number,0]},plan.tables[1]!]},
    {...plan,tables:[{...plan.tables[0]!,modelSha256:'0'.repeat(64)},plan.tables[1]!]},
  ])expect(()=>generateReviewedNotesTableBody(parsedOwner(),bad)).toThrow();
  for(const bad of [
    xml.replace('colspan="3"','colspan="2"'), xml.replace('href="/us/stat/1/2"','href="https://example.invalid/"'),
    xml.replace('font-variant:small-caps','display:none'),xml.replace('topic="historicalAndRevision"','topic="other"'),
  ])expect(()=>generateReviewedNotesTableBody(parsedOwner(bad),plan)).toThrow();
  // Both mutations preserve the already pinned semantic model; a semantic
  // digest alone would not detect loss of an authenticated native layout token.
  for(const bad of [
    xml.replace(/-uslm-lc:c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80;/g,''),
    xml.replace(/style="border-collapse:collapse; border-bottom:1px solid black; -uslm-lc:[^"]+"/g,'style=""'),
  ]){
    expect(bad).not.toBe(xml);
    for(const mode of ['-ISB','-ISBO'])expect(independent(undefined,mode,bad)).toEqual({held:true});
    expect(()=>generateReviewedNotesTableBody(parsedOwner(bad),plan)).toThrow();
  }
  const candidate=generateReviewedNotesTableBody(parsedOwner(),plan);
  await expect(renderReviewedNotesTables({...candidate,body:candidate.body.replace(candidate.tables[0]!.marker,'wrong marker')},plan)).rejects.toThrow();
},30_000);

it('admits only the second-row first-cell two-paragraph HNR header with authored order preserved', async()=>{
  const header='<th><p><i>First</i></p></th>';
  const extended='<th><p><i>First</i></p><p>Second line</p></th>';
  const source=xml.replace(header,extended);
  expect(source).not.toBe(xml);
  const plan=independent(undefined,'-ISB',source) as NotesTablePlan;
  expect(independent(undefined,'-ISBO',source)).toEqual(plan);
  const model=generateReviewedNotesTableBody(parsedOwner(source),plan);
  const html=await renderReviewedNotesTables(model,plan);
  expect(html).toContain(extended);
  for(const mode of ['-ISB','-ISBO']){
    expect(independent(html,mode,source)).toEqual({originalAccepted:false,reviewedAccepted:true,unchanged:false,issues:[]});
    for(const mutated of [
      html.replace(extended,'<th><p>Second line</p><p><i>First</i></p></th>'),
      html.replace(extended,'<th><p><i>First</i></p>Second line</th>'),
      html.replace(extended,'<th><p><i>First</i> Second line</p></th>'),
      html.replace(extended,header),
    ]){
      expect(mutated).not.toBe(html);
      expect(independent(mutated,mode,source)).toMatchObject({reviewedAccepted:false,unchanged:true});
    }
  }
  for(const bad of [
    source.replace(extended,'<th><p><i>First</i></p><p>Second line</p><p>Third line</p></th>'),
    xml.replace('<th><p>Second</p></th>','<th><p>Second</p><p>Misplaced</p></th>'),
    xml.replace('<th><p>Third</p></th>','<th><p>Third</p><p>Misplaced</p></th>'),
    xml.replace('<th colspan="3"><p>Another invented title</p></th>','<th colspan="3"><p>Another invented title</p><p>Misplaced</p></th>'),
    xml.replaceAll(header,extended), // second table has three header rows.
    source.replace(extended,'<th>Unexpected direct text<p><i>First</i></p><p>Second line</p></th>'),
    source.replace(extended,'<th><p><i>First</i></p>Unexpected tail<p>Second line</p></th>'),
  ]){
    expect(bad).not.toBe(source);
    for(const mode of ['-ISB','-ISBO'])expect(independent(undefined,mode,bad)).toEqual({held:true});
    expect(()=>generateReviewedNotesTableBody(parsedOwner(bad),plan)).toThrow();
  }
  // Removing the second p falls back to a legitimate old one-p profile,
  // but it cannot match the separately pinned two-p source commitment.
  const reversed=source.replace(extended,'<th><p>Second line</p><p><i>First</i></p></th>');
  expect(independent(undefined,'-ISB',xml)).not.toEqual(plan);
  expect(independent(undefined,'-ISB',reversed)).not.toEqual(plan);
  expect(()=>generateReviewedNotesTableBody(parsedOwner(xml),plan)).toThrow();
  expect(()=>generateReviewedNotesTableBody(parsedOwner(reversed),plan)).toThrow();
},30_000);

it('admits bounded 4- and 12-row HNR bodies with exact ordered three-cell semantics', async()=>{
  const row=(n:number)=>`<tr><td><p>Invented row ${n} first.</p></td><td><p>Invented row ${n} second.</p></td><td><p>Invented row ${n} third.</p></td></tr>`;
  const sourceWithRows=(count:number)=>xml.replace(/<tbody>[\s\S]*?<\/tbody>/,
    '<tbody>'+Array.from({length:count},(_,i)=>row(i+1)).join('')+'</tbody>');
  for(const count of [4,12]){
    const source=sourceWithRows(count);
    expect(source).not.toBe(xml);
    const plan=independent(undefined,'-ISB',source) as NotesTablePlan;
    expect(independent(undefined,'-ISBO',source)).toEqual(plan);
    expect(plan.tables).toHaveLength(2);
    const candidate=generateReviewedNotesTableBody(parsedOwner(source),plan);
    const html=await renderReviewedNotesTables(candidate,plan);
    expect(html).toContain(row(count));
    for(const mode of ['-ISB','-ISBO']){
      expect(independent(html,mode,source)).toEqual({originalAccepted:false,reviewedAccepted:true,unchanged:false,issues:[]});
      for(const mutated of [
        html.replace(row(1)+row(2),row(2)+row(1)),
        html.replace(row(count),''),
        html.replace(row(count),row(count).replace('<td><p>Invented row '+count+' third.</p></td>','')),
      ]){
        expect(mutated).not.toBe(html);
        expect(independent(mutated,mode,source)).toMatchObject({reviewedAccepted:false,unchanged:true});
      }
    }
  }
  const valid=sourceWithRows(12);
  const plan=independent(undefined,'-ISB',valid) as NotesTablePlan;
  for(const bad of [
    sourceWithRows(13),
    valid.replace(row(12),row(12).replace('<td><p>Invented row 12 third.</p></td>','')),
    valid.replace(row(12),row(12).replace('<td><p>Invented row 12 third.</p></td>','<td><p>Invented row 12 third.</p></td><td/>')),
    valid.replace(row(12),row(12).replace('<td><p>Invented row 12 third.</p></td>','<th><p>Invented row 12 third.</p></th>')),
    valid.replace(row(12),row(12).replace('<td><p>Invented row 12 third.</p></td>','<td><p>Invented row 12 third.</p><div/></td>')),
  ]){
    expect(bad).not.toBe(valid);
    for(const mode of ['-ISB','-ISBO'])expect(independent(undefined,mode,bad)).toEqual({held:true});
    expect(()=>generateReviewedNotesTableBody(parsedOwner(bad),plan)).toThrow();
  }
},60_000);

it.each(['c2,L2,tp7,s10,xls80,xs80','c2,L1,tp7,s10,xs94,tp7,s10,xs94'])('admits only exact reviewed two-column token %s, one-body-row invented HNR with independent DOM proof', async(layoutToken)=>{
  // Literal authored profile, not an assertion that any publisher title uses this layout.
  const firstColgroup='<colgroup><col style="min-width:38pt;"/><col style="width:84pt; max-width:84pt;"/><col style="width:84pt; max-width:84pt;"/></colgroup>';
  const lastHeader='<th><p>Third</p></th>';
  const secondNote='<note id="id00000000-0000-0000-0000-000000000006"';
  const start=xml.indexOf(secondNote), end=xml.indexOf('</note>',start)+7;
  expect(start).toBeGreaterThan(0);
  const twoColgroup='<colgroup><col style="min-width:38pt;"/><col style="width:84pt; max-width:84pt;"/></colgroup>';
  const two= (xml.slice(0,start)+xml.slice(end))
    .replace('c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80',layoutToken)
    .replace(firstColgroup,twoColgroup).replace('colspan="3"','colspan="2"')
    .replace(lastHeader,'').replace('<td/>','');
  expect(two).not.toBe(xml);
  const plan=independent(undefined,'-ISB',two) as NotesTablePlan;
  expect(independent(undefined,'-ISBO',two)).toEqual(plan);
  expect(plan.tables).toHaveLength(1);
  const candidate=generateReviewedNotesTableBody(parsedOwner(two),plan);
  const html=await renderReviewedNotesTables(candidate,plan);
  // Publisher layout annotation is not emitted; only native, independently
  // pinned model geometry/semantics determine the rendered table.
  const previous=two.replace(layoutToken,'c2,L2,tp7,s10,xls80,xs80');
  const previousPlan=independent(undefined,'-ISB',previous) as NotesTablePlan;
  expect(plan).toEqual(previousPlan);
  expect(candidate).toEqual(generateReviewedNotesTableBody(parsedOwner(previous),previousPlan));
  expect(html).toBe(await renderReviewedNotesTables(generateReviewedNotesTableBody(parsedOwner(previous),previousPlan),previousPlan));
  expect(html).not.toContain(layoutToken);
  expect(html).toContain('<th colspan="2">');
  expect(html).not.toContain(lastHeader);
  expect(html).toContain('data-source-locator-sha256="'+createHash('sha256').update('/us/stat/1/2').digest('hex')+'"');
  const begin=html.indexOf('<table '),finish=html.indexOf('</table>',begin)+8;
  for(const mode of ['-ISB','-ISBO']){
    expect(independent(html,mode,two)).toEqual({originalAccepted:false,reviewedAccepted:true,unchanged:false,issues:[]});
    for(const bad of [
      html.replace('colspan="2"','colspan="3"'),
      html.replace('<th><p>Second</p></th>','<td><p>Second</p></td>'),
      html.replace('data-source-role="inert-citation"','data-source-role="wrong"'),
      html.replace('data-source-table="','data-source-table="wrong'),
      html.slice(begin,finish)+html.slice(0,begin)+html.slice(finish),
      html.slice(0,begin)+html.slice(finish),
    ]){
      expect(bad).not.toBe(html);
      expect(independent(bad,mode,two)).toMatchObject({reviewedAccepted:false,unchanged:true});
    }
  }
  await expect(renderReviewedNotesTables({...candidate,body:candidate.body.replace(candidate.tables[0]!.marker,'wrong marker')},plan)).rejects.toThrow();
  const body=two.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]!;
  for(const bad of [
    two.replace(twoColgroup,firstColgroup),
    two.replace('colspan="2"','colspan="3"'),
    two.replace('<th><p>Second</p></th>','<th><p>Second</p></th>'+lastHeader),
    two.replace('</tbody>',body+'</tbody>'),
    two.replace('</tbody>','<tr><td/><td/><td/></tr></tbody>'),
    two.replace(layoutToken,'c3,L2,tp7,s10,xls80,xs80,tp7,s10,xls80,xs80'),
    two.replace(layoutToken,'c2,L2,tp7,s10,xls64,xs90'),
    two.replace(layoutToken,'c2,L1,tp7,s10,xs95,tp7,s10,xs94'),
    two.replace(layoutToken,layoutToken+'; -uslm-lc:'+layoutToken),
    two.replace(layoutToken,layoutToken+'; position:absolute'),
    two.replace('</notes>',xml.slice(start,end)+'</notes>'),
  ]){
    expect(bad).not.toBe(two);
    for(const mode of ['-ISB','-ISBO'])expect(independent(undefined,mode,bad)).toEqual({held:true});
    expect(()=>generateReviewedNotesTableBody(parsedOwner(bad),plan)).toThrow();
  }
},60_000);

const literalEditorial='Invented dot leaders ... and “native quotes” and native … end.';
const literalSource=xml.replace('Following original note.',literalEditorial);
it('changes only explicitly selected private table typography and retains original table/locator witness',async()=>{
  const plan=independent(undefined,'-ISB',literalSource) as NotesTablePlan;
  expect(independent(undefined,'-ISBO',literalSource)).toEqual(plan);
  const candidate=generateReviewedNotesTableBody(parsedOwner(literalSource),plan);
  const ordinary=await renderReviewedNotesTables(candidate,plan);
  expect(ordinary).toContain('Invented dot leaders …');
  const literal=await renderReviewedNotesTables(candidate,plan,LITERAL_CANDIDATE_TABLE_PROFILE);
  expect(literal).toContain(literalEditorial);
  expect(await renderReviewedNotesTables(candidate,plan)).toBe(ordinary);
  const table=(s:string)=>s.match(/<table [\s\S]*?<\/table>/g);
  expect(table(literal)).toEqual(table(ordinary));
  for(const mode of ['-ISB','-ISBO']){
    expect(independent(ordinary,mode,literalSource)).toMatchObject({reviewedAccepted:false,unchanged:true});
    expect(independent(literal,mode,literalSource)).toEqual({originalAccepted:false,reviewedAccepted:true,unchanged:false,issues:[]});
    const changed=literal.replace('Invented dot leaders ...','Invented dot leaders …');
    expect(changed).not.toBe(literal);expect(independent(changed,mode,literalSource)).toMatchObject({reviewedAccepted:false,unchanged:true});
    const locator=literal.replace(/data-source-locator-sha256="[a-f0-9]{64}"/,'data-source-locator-sha256="'+'0'.repeat(64)+'"');
    expect(locator).not.toBe(literal);expect(independent(locator,mode,literalSource)).toMatchObject({reviewedAccepted:false,unchanged:true});
  }
  await expect(renderReviewedNotesTables(candidate,plan,'unknown-profile' as typeof LITERAL_CANDIDATE_TABLE_PROFILE)).rejects.toThrow();
},30000);

it('binds explicit literal table profile across actual cold aggregate modes, stored legacy and resume invalidation',async()=>{
  const root=await mkdtemp(join(tmpdir(),'civic-invented-literal-tables-'));
  try{
    const H=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
    const generatedAt='2026-12-24T00:00:00.000Z';
    const section=literalSource.slice(literalSource.indexOf('<section '),literalSource.lastIndexOf('</uscDoc>'));
    const ordinary='<section identifier="/us/usc/t32/s2" id="ordinary-owner"><num value="2">2.</num><heading>Ordinary invented heading</heading><content>Ordinary dot leaders ... remain.</content></section>';
    const full='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t32"><num value="32">32</num><heading>Invented title</heading><chapter identifier="/us/usc/t32/ch1"><num value="1">1</num><heading>Invented chapter</heading>'+section+ordinary+'</chapter></title></main></uscDoc>';
    const input=join(root,'input.xml'),archive=join(root,'archive.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,full,{flag:'wx',mode:0o600});
    const crc=execFileSync('python3',['-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x") as z:z.writestr("usc32.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'32',releaseLabel:'PL 119-162not155',archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_uscAll@119-162not155.zip',sha256:H(zip),byteLength:zip.length},member:{name:'usc32.xml',sha256:H(full),byteLength:Buffer.byteLength(full)},listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    const stored=join(repo,'statutes/title-32/chapter-1');await mkdir(stored,{recursive:true});
    await writeFile(join(stored,'section-1.md'),'---\ncurrent_through: PL 119-162not155\n---\nInvented stored dot leaders ... remain.\n');
    execFileSync('git',['-C',repo,'add','statutes']);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented stored fixture']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const cli=(name:string,extra:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),'--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at',generatedAt,'--output',join(root,name),'--all',...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const read=async(name:string)=>await readFile(join(root,name,'audit-manifest.json'),'utf8');
    const old=cli('legacy',[]),literal=cli('literal',['--literal-candidate-tables']),optimized=cli('optimized',['--literal-candidate-tables','--title-producer']);
    for(const run of [old,literal,optimized]){expect(run.status,run.stderr).toBe(1);expect(run.stderr).toBe('');}
    const before=await read('legacy'),after=await read('literal'),next=await read('optimized');
    expect(after).toBe(next);expect(JSON.parse(literal.stdout)).toEqual(JSON.parse(optimized.stdout));
    const previous=JSON.parse(before),report=JSON.parse(after);
    expect(report).toMatchObject({operationalFailures:false,selectedFragmentQualified:false,completeInventoryFragmentQualified:false,publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false,scope:{candidateTableTypography:LITERAL_CANDIDATE_TABLE_PROFILE},recipe:{candidateTableTypography:LITERAL_CANDIDATE_TABLE_PROFILE}});
    expect(previous.recipe.candidateTableTypography).toBeUndefined();expect(previous.scope.candidateTableTypography).toBeUndefined();
    expect(report.recipe.sha256).not.toBe(previous.recipe.sha256);
    expect(report.records.map((r:{section:string;candidatePass:boolean;candidateTableTypography?:string})=>[r.section,r.candidatePass,r.candidateTableTypography])).toEqual([['1',true,LITERAL_CANDIDATE_TABLE_PROFILE],['2',false,undefined]]);
    expect(previous.records.every((r:{candidatePass:boolean})=>!r.candidatePass)).toBe(true);
    expect(report.records[0].candidateSha256).toBe(previous.records[0].candidateSha256);
    expect(report.records[0].stagingKey).not.toBe(previous.records[0].stagingKey);
    for(const file of ['records/1-stored.html','records/2-candidate.html']){
      expect(await readFile(join(root,'literal',file),'utf8')).toBe(await readFile(join(root,'legacy',file),'utf8'));
    }
    const resumed=cli('resumed',['--literal-candidate-tables','--resume-from',join(root,'legacy'),'--resume-sha256',H(before)]);
    expect(resumed.status,resumed.stderr).toBe(1);expect(resumed.stderr).toBe('');
    expect(await read('resumed')).toBe(after);
    expect(JSON.parse(await readFile(join(root,'resumed/audit-operation.json'),'utf8'))).toMatchObject({reusedCandidates:0,invalidatedCandidates:2});
    expect(execFileSync('git',['-C',repo,'status','--porcelain'],{encoding:'utf8'})).toBe('');
  }finally{await rm(root,{recursive:true,force:true});}
},500000);
