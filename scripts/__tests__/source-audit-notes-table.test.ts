import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { findElements, generateSectionBody, parseUslmXml } from '@civic-source/transformer';
import { generateReviewedNotesTableBody, type NotesTablePlan } from '../lib/source-audit-notes-tables.js';
import { renderReviewedNotesTables } from '../../apps/web/src/lib/audit-notes-table-renderer.js';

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
