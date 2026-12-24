import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { identityReportShard } from '../lib/source-audit-sharded-report.js';
import { privateNativeAuditSidecar } from '../lib/source-audit-native-evidence-sidecar.js';
import type { AuditSourceRecord } from '../lib/source-audit-oracle.js';

const req=createRequire(new URL('../../packages/transformer/package.json',import.meta.url));
const {XMLParser,XMLValidator}=req('fast-xml-parser') as {
  XMLParser:new(options:Record<string,unknown>)=>{parse(xml:string):unknown};
  XMLValidator:{validate(xml:string):unknown};
};
const xml="<uscDoc xmlns=\"http://xml.house.gov/schemas/uslm/1.0\" xmlns:f=\"urn:invented\" ><meta><docPublicationName>Online@120-1</docPublicationName></meta><main ><title identifier=\"/us/usc/t37\" ><chapter identifier=\"/us/usc/t37/ch5\" ><section identifier=\"/us/usc/t37/s302c\" id=\"id00000000-0000-0000-0000-000000000002\" ><num>§ 302c.</num></section><section identifier=\"/us/usc/t37/s302c–1\" id=\"id00000000-0000-0000-0000-000000000001\" ><num>§ 302c–1.</num><content><table xmlns=\"http://www.w3.org/1999/xhtml\"><caption>Invented table</caption><colgroup><col/><col span=\"2\"/></colgroup><thead><tr><th colspan=\"3\">Heading</th></tr><tr><th>A</th><th>B</th><th>C</th></tr></thead><tbody><tr><td rowspan=\"2\">X</td><td>Y</td><td>Z</td></tr><tr><td colspan=\"2\">Bottom</td></tr></tbody></table></content></section></chapter></title></main></uscDoc>";
const inventory="{\"excludedNestedSections\": 0, \"normalizationUnicodeVersion\": \"15.0.0\", \"pythonRuntimeVersion\": \"3.12.16\", \"rawSectionNodes\": 2, \"records\": [{\"chapter\": \"5\", \"identifier\": \"/us/usc/t37/s302c\", \"identityState\": \"canonical_single\", \"index\": 0, \"locator\": \"uscDoc/main[2]/title[1]/chapter[1]/section[1]\", \"path\": \"statutes/title-37/chapter-5/section-302c.md\", \"section\": \"302c\"}, {\"chapter\": \"5\", \"identifier\": \"/us/usc/t37/s302c–1\", \"identityState\": \"noncanonical_group_or_range\", \"index\": 1, \"locator\": \"uscDoc/main[2]/title[1]/chapter[1]/section[2]\", \"path\": null, \"section\": null}], \"releaseLabel\": \"PL 120-1\", \"schemaVersion\": \"usct.source-fidelity-inventory/v1\", \"source_xml_sha256\": \"cc7e7adf7650420f80b0a40612312c3e3c09603bc374a7415957a61b134b3c81\", \"title\": \"37\", \"topLevelSourceRecords\": 2}\n";
const expectedShard="{\n  \"schema\": \"usct.private-audit-report-identity/v2\",\n  \"counts\": {\n    \"canonical\": 0,\n    \"identityHeld\": 1,\n    \"producerHeld\": 0,\n    \"witnessPass\": 0,\n    \"witnessHeld\": 0,\n    \"qualified\": 0,\n    \"qualificationHeld\": 0\n  },\n  \"records\": [\n    {\n      \"chapter\": \"5\",\n      \"identifier\": \"/us/usc/t37/s302c–1\",\n      \"identityState\": \"noncanonical_group_or_range\",\n      \"index\": 1,\n      \"locator\": \"uscDoc/main[2]/title[1]/chapter[1]/section[2]\",\n      \"path\": null,\n      \"section\": null,\n      \"candidatePass\": false,\n      \"storedPass\": false,\n      \"classification\": \"identity_unresolved\"\n    }\n  ]\n}\n";
const et="{\"acceptedSha256\":\"e64c1180d6cfe467fb0b8ec67da984cd0602b0064e44ddff2a475abb6a1c8056\",\"candidateOnly\":true,\"chapterIdentifier\":\"/us/usc/t37/ch5\",\"controlSha256\":\"ae7d71805c93f27b559bf1d66cb2f05880f89fc060fd1f7337f6161da5cd7fdf\",\"edition\":\"Online@120-1\",\"nativeNumber\":\"302c–1\",\"ownerIdentifier\":\"/us/usc/t37/s302c–1\",\"physicalLocator\":\"uscDoc/main[2]/title[1]/chapter[1]/section[2]\",\"publisherId\":\"id00000000-0000-0000-0000-000000000001\",\"releaseAuthority\":false,\"routeAuthority\":false,\"schema\":\"usct.private-native-en-dash-evidence/v1\",\"sourceRoleAuthority\":false,\"sourceSha256\":\"cc7e7adf7650420f80b0a40612312c3e3c09603bc374a7415957a61b134b3c81\",\"statusAttributeAbsent\":true,\"transportKey\":\"302c-1\"}\n";
const geometry="{\"schema\":\"usct.private-xhtml-table-geometry/v1\",\"captionPresent\":true,\"explicitColumnGroups\":[3],\"grid\":{\"schema\":\"usct.private-native-table-grid/v1\",\"width\":3,\"rows\":4,\"placements\":[{\"ordinal\":0,\"group\":0,\"row\":0,\"cell\":0,\"kind\":\"th\",\"column\":0,\"rowSpan\":1,\"colSpan\":3},{\"ordinal\":1,\"group\":0,\"row\":1,\"cell\":0,\"kind\":\"th\",\"column\":0,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":2,\"group\":0,\"row\":1,\"cell\":1,\"kind\":\"th\",\"column\":1,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":3,\"group\":0,\"row\":1,\"cell\":2,\"kind\":\"th\",\"column\":2,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":4,\"group\":1,\"row\":0,\"cell\":0,\"kind\":\"td\",\"column\":0,\"rowSpan\":2,\"colSpan\":1},{\"ordinal\":5,\"group\":1,\"row\":0,\"cell\":1,\"kind\":\"td\",\"column\":1,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":6,\"group\":1,\"row\":0,\"cell\":2,\"kind\":\"td\",\"column\":2,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":7,\"group\":1,\"row\":1,\"cell\":0,\"kind\":\"td\",\"column\":1,\"rowSpan\":1,\"colSpan\":2}],\"occupancy\":[[0,0,0],[1,2,3],[4,5,6],[4,7,7]],\"geometryOnly\":true,\"candidateOnly\":true,\"acquisitionAuthority\":false,\"censusAuthority\":false,\"roleAuthority\":false,\"releaseAuthority\":false},\"geometryOnly\":true,\"candidateOnly\":true,\"acquisitionAuthority\":false,\"censusAuthority\":false,\"roleAuthority\":false,\"releaseAuthority\":false}";
const accepted="[\"statutes/title-37/chapter-5/section-302c.md\"]\n";
const scope="{\"schema\":\"usct.private-native-audit-sidecar-scope/v1\",\"sourceSha256\":\"cc7e7adf7650420f80b0a40612312c3e3c09603bc374a7415957a61b134b3c81\",\"inventorySha256\":\"cdc541f2d2fb8fe763bfc0d1a536b33f33e2b86e0c27b13fc8895385b987b5e2\",\"identityShardSha256\":\"6a511466b812f30adb37ea84c5b23c5341decff116325dfda92038d230fbb786\",\"identityShardOrdinal\":0,\"ownerIndex\":1,\"identityControlSha256\":\"ae7d71805c93f27b559bf1d66cb2f05880f89fc060fd1f7337f6161da5cd7fdf\",\"identityEvidenceSha256\":\"e816ddc428b3feb2e82285e7e534adc71342926e19a72659505ffa7d3c64afa1\",\"acceptedPathsSha256\":\"e64c1180d6cfe467fb0b8ec67da984cd0602b0064e44ddff2a475abb6a1c8056\",\"tableGeometrySha256\":\"d6cad95aa775b4743fc19cc152362ed96065c3a129d1b73249f6a44dcd448500\",\"tableLocator\":\"uscDoc/main[2]/title[1]/chapter[1]/section[2]/content[2]/table[1]\"}\n";
const hash=(raw:Uint8Array)=>createHash('sha256').update(raw).digest('hex');
const pin=(s:string)=>{const raw=Buffer.from(s);return {raw,sha256:hash(raw)};};
function parse(source:string):unknown {
  if(XMLValidator.validate(source)!==true)throw new Error('invented XML held');
  return new XMLParser({preserveOrder:true,ignoreAttributes:false,removeNSPrefix:false,
    processEntities:false,parseTagValue:false,trimValues:false}).parse(source);
}
function fixture(){
  const records=(JSON.parse(inventory) as {records:AuditSourceRecord[]}).records;
  const row=records[1]!;
  // Actual maintained report seam: this native singleton shape remains held
  // under the existing schema and can never acquire canonical path here.
  const shard=identityReportShard(0,[row],[{...row,candidatePass:false,storedPass:false,classification:'identity_unresolved'}]);
  expect(shard.raw.toString('utf8')).toEqual(expectedShard);
  expect(shard.descriptor.sha256).toEqual('6a511466b812f30adb37ea84c5b23c5341decff116325dfda92038d230fbb786');
  return {parsed:parse(xml),scope:pin(scope),inventory:pin(inventory),identityShard:pin(expectedShard),
    acceptedPaths:pin(accepted),identityEvidence:pin(et),tableGeometry:pin(geometry)};
}
describe('detached private native evidence alongside the unchanged report',()=>{
  it('joins actual parser and independent ET evidence with the real identity shard without promotion',()=>{
    const input=fixture();
    expect(hash(Buffer.from(xml))).toEqual('cc7e7adf7650420f80b0a40612312c3e3c09603bc374a7415957a61b134b3c81');
    expect(input.scope.sha256).toEqual('b2ee7d1078018bfcf9f89f7c35a4d197585439d2fbd892cb5c78338226c237b3');
    const before=input.identityShard.raw.toString('utf8');
    const side=privateNativeAuditSidecar(input);
    expect(side.identity.nativeNumber).toEqual('302c–1');
    expect(side.geometry.matched).toEqual(true);
    expect(side.priorClassification).toEqual('identity_unresolved');
    expect([side.contentQualified,side.roleQualified,side.readerRouteAuthority,side.releaseAuthority]).toEqual([false,false,false,false]);
    expect(Object.hasOwn(side,'privateHtml')).toEqual(false);
    expect(Object.hasOwn(side.identity,'path')).toEqual(false);
    expect(input.identityShard.raw.toString('utf8')).toEqual(before);
  });
  it('holds a coherently repinned promoted or swapped row, wrong table scope and changed geometry',()=>{
    const input=fixture();
    const newShard=pin(expectedShard.replace('"candidatePass": false','"candidatePass": true'));
    const newScope=pin(scope.replace(input.identityShard.sha256,newShard.sha256));
    expect(()=>privateNativeAuditSidecar({...input,identityShard:newShard,scope:newScope})).toThrow();
    expect(()=>privateNativeAuditSidecar({...input,scope:pin(scope.replace('"ownerIndex":1','"ownerIndex":0'))})).toThrow();
    expect(()=>privateNativeAuditSidecar({...input,scope:pin(scope.replace('/content[2]/table[1]','/content[1]/table[1]'))})).toThrow();
    expect(()=>privateNativeAuditSidecar({...input,parsed:parse(xml.replace('rowspan="2"','rowspan="1"'))})).toThrow();
    expect(()=>privateNativeAuditSidecar({...input,parsed:parse(xml.replace('<content><table','<content><p>Other</p><table'))})).toThrow();
    expect(()=>privateNativeAuditSidecar({...input,parsed:parse(xml.replace('/s302c–1','/s302c-1'))})).toThrow();
  });
});
