import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { projectPrivateXhtmlCandidate } from '../lib/source-audit-native-xhtml-candidate.js';
import { verifyPrivateNativeGrid } from '../lib/source-audit-native-grid-witness.js';

// Test-only resolve using the maintained lock's actual parser dependencies.
// No new package, default caller, or browser runtime.
const transformerRequire = createRequire(new URL('../../packages/transformer/package.json', import.meta.url));
const { XMLParser, XMLValidator } = transformerRequire('fast-xml-parser') as {
  XMLParser: new(options: Record<string, unknown>) => { parse(xml: string): unknown };
  XMLValidator: { validate(xml: string): unknown };
};
const markdownRequire = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const astroRequire = createRequire(markdownRequire.resolve('@astrojs/markdown-remark'));
type Dom = { type: string; tagName?: string; value?: string; properties?: Record<string,unknown>; children?: Dom[] };
const { fromHtml } = await import(pathToFileURL(astroRequire.resolve('hast-util-from-html')).href) as {
  fromHtml(html: string, options: {fragment: true}): Dom;
};
const source = "<table xmlns=\"http://www.w3.org/1999/xhtml\"><caption>Invented table</caption><colgroup><col/><col span=\"2\"/></colgroup><thead><tr><th colspan=\"3\">Heading</th></tr><tr><th>A</th><th>B</th><th>C</th></tr></thead><tbody><tr><td rowspan=\"2\">X</td><td>Y</td><td>Z</td></tr><tr><td colspan=\"2\">Bottom</td></tr></tbody></table>";
const reference = Buffer.from("{\"schema\":\"usct.private-xhtml-table-geometry/v1\",\"captionPresent\":true,\"explicitColumnGroups\":[3],\"grid\":{\"schema\":\"usct.private-native-table-grid/v1\",\"width\":3,\"rows\":4,\"placements\":[{\"ordinal\":0,\"group\":0,\"row\":0,\"cell\":0,\"kind\":\"th\",\"column\":0,\"rowSpan\":1,\"colSpan\":3},{\"ordinal\":1,\"group\":0,\"row\":1,\"cell\":0,\"kind\":\"th\",\"column\":0,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":2,\"group\":0,\"row\":1,\"cell\":1,\"kind\":\"th\",\"column\":1,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":3,\"group\":0,\"row\":1,\"cell\":2,\"kind\":\"th\",\"column\":2,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":4,\"group\":1,\"row\":0,\"cell\":0,\"kind\":\"td\",\"column\":0,\"rowSpan\":2,\"colSpan\":1},{\"ordinal\":5,\"group\":1,\"row\":0,\"cell\":1,\"kind\":\"td\",\"column\":1,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":6,\"group\":1,\"row\":0,\"cell\":2,\"kind\":\"td\",\"column\":2,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":7,\"group\":1,\"row\":1,\"cell\":0,\"kind\":\"td\",\"column\":1,\"rowSpan\":1,\"colSpan\":2}],\"occupancy\":[[0,0,0],[1,2,3],[4,5,6],[4,7,7]],\"geometryOnly\":true,\"candidateOnly\":true,\"acquisitionAuthority\":false,\"censusAuthority\":false,\"roleAuthority\":false,\"releaseAuthority\":false},\"geometryOnly\":true,\"candidateOnly\":true,\"acquisitionAuthority\":false,\"censusAuthority\":false,\"roleAuthority\":false,\"releaseAuthority\":false}");
const pin = 'd6cad95aa775b4743fc19cc152362ed96065c3a129d1b73249f6a44dcd448500';
function parse(xml: string): unknown {
  if (XMLValidator.validate(xml) !== true) throw new Error('invented XML held');
  // Maintained owner namespace parser options, with literal text preserved.
  return new XMLParser({preserveOrder:true,ignoreAttributes:false,removeNSPrefix:false,
    processEntities:false,parseTagValue:false,trimValues:false}).parse(xml);
}
const project = (xml: string) => projectPrivateXhtmlCandidate(parse(xml),reference,pin);
function elements(n: Dom): Dom[] {
  return (n.children ?? []).filter(c=>c.type==='element');
}
function text(n: Dom): string {
  return n.type==='text'?n.value??'':(n.children??[]).map(text).join('');
}
function geometry(html: string) {
  const root=fromHtml(html,{fragment:true});
  const tables=elements(root); expect(tables.map(n=>n.tagName)).toEqual(['table']);
  const children=elements(tables[0]!);
  const columns=children.filter(n=>n.tagName==='colgroup').map(n=>
    elements(n).length?elements(n).reduce((sum,col)=>sum+Number(col.properties?.span??1),0):Number(n.properties?.span??1));
  const groups=children.filter(n=>['thead','tbody','tfoot'].includes(n.tagName??'')).map(n=>({
    kind:n.tagName,
    rows:elements(n).map(row=>{
      expect(row.tagName).toEqual('tr');
      return elements(row).map(cell=>({kind:cell.tagName,rowSpan:Number(cell.properties?.rowSpan??1),colSpan:Number(cell.properties?.colSpan??1)}));
    }),
  }));
  return {candidate:{captionPresent:children.some(n=>n.tagName==='caption'),explicitColumnGroups:columns,groups},
    roles:children.map(n=>n.tagName),content:children.map(text)};
}
describe('private clean XHTML table candidate and independent DOM geometry',()=>{
  it('native parser + independently pinned ET + actual HTML5 parser match three-column spans',()=>{
    expect(createHash('sha256').update(reference).digest('hex')).toEqual(pin);
    const result=project(source);
    expect(result.witness.matched).toBe(true);
    expect(result.contentQualified).toBe(false); expect(result.roleQualified).toBe(false);
    const dom=geometry(result.privateHtml);
    expect(dom.candidate).toEqual(result.candidate);
    expect(dom.roles).toEqual(['caption','colgroup','thead','tbody']);
    expect(dom.content).toEqual(['Invented table','','HeadingABC','XYZBottom']);
    expect(verifyPrivateNativeGrid(dom.candidate,reference,pin).matched).toBe(true);
  });
  it('holds wrong namespace, qualified or unknown attributes, CSS and moved spans',()=>{
    for(const mutated of [
      source.replace('http://www.w3.org/1999/xhtml','urn:foreign'),
      source.replace('<tbody>','<tbody xmlns="urn:foreign">'),
      source.replace('<td rowspan="2">','<td style="-uslm-lc:c3" rowspan="2">'),
      source.replace('<th colspan="3">','<th colspan="2">'),
      source.replace('<caption>','<caption scope="col">'),
      source.replace('<td>Y</td>','<td><a href="/us/usc/t1/s1">Y</a></td>'),
    ]) expect(()=>project(mutated)).toThrow();
  });
  it('holds a direct-record trailing-newline span alias and preserves nested inline text order',()=>{
    const parsed=parse(source) as {table: {tbody?: {tr: {td: unknown[]; ':@'?: Record<string,string>}[]}[]}[]}[];
    const body=parsed[0]!.table.find(n=>n.tbody)!;
    const cell=body.tbody![0]!.tr[0]!;
    cell[':@']!['@_rowspan']='2\n';
    expect(()=>projectPrivateXhtmlCandidate(parsed,reference,pin)).toThrow();
    const nested=project(source.replace('<td>Y</td>','<td>Before <b>Bold <i>italic</i> tail</b> after</td>'));
    expect(geometry(nested.privateHtml).content).toEqual(['Invented table','','HeadingABC','XBefore Bold italic tail afterZBottom']);
    expect(nested.contentQualified).toBe(false);
  });
  it('detects changed DOM geometry and refuses to infer header roles from ET geometry alone',()=>{
    const result=project(source);
    const bad=geometry(result.privateHtml.replace('rowspan="2"','rowspan="1"'));
    expect(()=>verifyPrivateNativeGrid(bad.candidate,reference,pin)).toThrow();
    // The ET v1 geometry packet does not include group kinds. A structurally
    // rectangular role change can match geometry but fails exact DOM role/order.
    const moved=geometry(result.privateHtml.replace('<thead>','<tbody>').replace('</thead>','</tbody>'));
    expect(moved.candidate.groups).not.toEqual(result.candidate.groups);
    expect(verifyPrivateNativeGrid(moved.candidate,reference,pin).matched).toBe(true);
    expect(result.roleQualified).toBe(false);
  });
});
