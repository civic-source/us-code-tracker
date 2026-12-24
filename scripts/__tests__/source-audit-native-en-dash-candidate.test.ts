import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { verifyPrivateNativeEnDashCandidate } from '../lib/source-audit-native-en-dash-candidate.js';

const requireParser=createRequire(new URL('../../packages/transformer/package.json',import.meta.url));
const {XMLParser,XMLValidator}=requireParser('fast-xml-parser') as {
  XMLParser:new(options:Record<string,unknown>)=>{parse(xml:string):unknown};
  XMLValidator:{validate(xml:string):unknown};
};
const source="<uscDoc xmlns=\"http://xml.house.gov/schemas/uslm/1.0\" xmlns:f=\"urn:invented\" ><meta><docPublicationName>Online@120-1</docPublicationName></meta><main ><title identifier=\"/us/usc/t37\" ><chapter identifier=\"/us/usc/t37/ch5\" ><section identifier=\"/us/usc/t37/s302c\" id=\"id00000000-0000-0000-0000-000000000002\" ><num>§ 302c.</num></section><section identifier=\"/us/usc/t37/s302c–1\" id=\"id00000000-0000-0000-0000-000000000001\" ><num>§ 302c–1.</num></section></chapter></title></main></uscDoc>";
const evidence=Buffer.from("{\"acceptedSha256\":\"e64c1180d6cfe467fb0b8ec67da984cd0602b0064e44ddff2a475abb6a1c8056\",\"candidateOnly\":true,\"chapterIdentifier\":\"/us/usc/t37/ch5\",\"controlSha256\":\"6a6543ec9632d68d3b9d268a40811f04ac2f6cbc2d6fc268bd13737895ecb6b0\",\"edition\":\"Online@120-1\",\"nativeNumber\":\"302c–1\",\"ownerIdentifier\":\"/us/usc/t37/s302c–1\",\"physicalLocator\":\"uscDoc/main[2]/title[1]/chapter[1]/section[2]\",\"publisherId\":\"id00000000-0000-0000-0000-000000000001\",\"releaseAuthority\":false,\"routeAuthority\":false,\"schema\":\"usct.private-native-en-dash-evidence/v1\",\"sourceRoleAuthority\":false,\"sourceSha256\":\"052c9675064cb188953e158eafa5de8f3a4c5a9f78356e7f3665df1b2e33fac4\",\"statusAttributeAbsent\":true,\"transportKey\":\"302c-1\"}\n");
const accepted=Buffer.from('["statutes/title-37/chapter-5/section-302c.md"]\n');
const sha=(raw:string|Uint8Array)=>createHash('sha256').update(raw).digest('hex');
const sourceSha='052c9675064cb188953e158eafa5de8f3a4c5a9f78356e7f3665df1b2e33fac4';
const controlSha='6a6543ec9632d68d3b9d268a40811f04ac2f6cbc2d6fc268bd13737895ecb6b0';
const acceptedSha='e64c1180d6cfe467fb0b8ec67da984cd0602b0064e44ddff2a475abb6a1c8056';
const evidenceSha='128eaee081601df85a8c4f663df862c84ff40659bf2e8c976d0594ee6b7f5200';
function parse(xml:string):unknown {
  if(XMLValidator.validate(xml)!==true)throw new Error('invented XML held');
  return new XMLParser({preserveOrder:true,ignoreAttributes:false,removeNSPrefix:false,
    processEntities:false,parseTagValue:false,trimValues:false}).parse(xml);
}
// Direct-record tests deliberately retain the otherwise valid detached wire
// to exercise the candidate checks, not just an early source-hash mismatch.
const verify=(xml:string)=>verifyPrivateNativeEnDashCandidate(parse(xml),sourceSha,controlSha,accepted,acceptedSha,evidence,evidenceSha);
describe('private native en-dash candidate identity',()=>{
  it('matches the literal independently observed owner and physical position, not another numeric-prefix singleton',()=>{
    expect(sha(source)).toEqual(sourceSha);expect(sha(accepted)).toEqual(acceptedSha);expect(sha(evidence)).toEqual(evidenceSha);
    expect(verify(source)).toEqual({schema:'usct.private-native-en-dash-candidate/v1',sourceSha256:sourceSha,controlSha256:controlSha,
      edition:'Online@120-1',ownerIdentifier:'/us/usc/t37/s302c–1',publisherId:'id00000000-0000-0000-0000-000000000001',
      physicalLocator:'uscDoc/main[2]/title[1]/chapter[1]/section[2]',chapterIdentifier:'/us/usc/t37/ch5',
      nativeNumber:'302c–1',acceptedSha256:acceptedSha,candidateOnly:true,sourceRoleAuthority:false,routeAuthority:false,releaseAuthority:false});
  });
  it('holds ASCII transport aliases, plural-range display, wrong singleton and same-prefix physical shifts',()=>{
    for(const mutated of [
      source.replace('/s302c–1','/s302c-1'),
      source.replace('§ 302c–1.','§§ 302c–1.'),
      source.replace('§ 302c–1.','§ 302c.'),
      source.replace('/s302c"','/s302c-1"'),
      source.replace('/s302c"','/s302c–1"'),
      source.replace(/<section identifier="\/us\/usc\/t37\/s302c"[^>]*>.*?<\/section>/,''),
    ]) expect(()=>verify(mutated)).toThrow();
  });
  it('holds foreign namespace, status and folded ancestor or publisher shadows',()=>{
    for(const mutated of [
      source.replace('<chapter identifier=','<chapter xmlns="urn:foreign" identifier='),
      source.replace('id00000000-0000-0000-0000-000000000001"','id00000000-0000-0000-0000-000000000001" status="active"'),
      source.replace('id00000000-0000-0000-0000-000000000002"','id00000000-0000-0000-0000-000000000001"'),
      source.replace('</chapter>','<f:shadow f:IDENTIFIER=" /US/USC/T37/CH5 "/></chapter>'),
      source.replace('</chapter>','<f:shadow f:ID=" ID00000000-0000-0000-0000-000000000001 "/></chapter>'),
    ]) expect(()=>verify(mutated)).toThrow();
  });
  it('holds coherently repinned noncanonical wire and invalid native editions',()=>{
    const old=JSON.parse(evidence.toString('utf8')) as Record<string,unknown>;
    const reordered=Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(old).reverse()))+'\n');
    expect(()=>verifyPrivateNativeEnDashCandidate(parse(source),sourceSha,controlSha,accepted,acceptedSha,reordered,sha(reordered))).toThrow();
    for(const edition of ['Online@1-1','Online@120-0001','Online@120-2not2','Online@120-4not2and1',
      'Online@120-4not1and1','Online@120-10not1and2and3and4and5and6and7and8and9','Online@120-100000']) {
      const raw=Buffer.from(evidence.toString('utf8').replace('Online@120-1',edition));
      const parsed=parse(source.replace('Online@120-1',edition));
      expect(()=>verifyPrivateNativeEnDashCandidate(parsed,sourceSha,controlSha,accepted,acceptedSha,raw,sha(raw))).toThrow();
    }
  });
  it('holds coherently bound physical locator above the ET cap',()=>{
    const rootId='r'.repeat(500);
    // Build the oversized-but-depth-bounded record directly so the test
    // reaches the candidate locator cap rather than the XML parser's own cap.
    type Ast=Record<string,unknown>;
    const parsed=parse(source) as Ast[];
    const root=parsed[0]!, attrs=root[':@'] as Ast;
    attrs['@_identifier']=rootId;
    const main=(root.uscDoc as Ast[]).find(n=>Object.hasOwn(n,'main'))!;
    const title=(main.main as Ast[])[0]!;
    let nested=(title.title as Ast[])[0]!;
    for(let i=0;i<120;i++)nested={subchapter:[nested]};
    title.title=[nested];
    const locator=rootId+'/main[2]/title[1]'+'/subchapter[1]'.repeat(120)+'/chapter[1]/section[2]';
    expect(locator.length>2048).toEqual(true);
    const raw=Buffer.from(evidence.toString('utf8').replace('uscDoc/main[2]/title[1]/chapter[1]/section[2]',locator));
    expect(()=>verifyPrivateNativeEnDashCandidate(parsed,sourceSha,controlSha,accepted,acceptedSha,raw,sha(raw))).toThrow();
  });
  it('holds accepted transport-key collision even with coherently repinned ET packet, never grants route',()=>{
    const changed=Buffer.from('["statutes/title-37/chapter-5/section-302c-1.md"]\n'), changedSha=sha(changed);
    const reviewed=Buffer.from(evidence.toString('utf8').replace(acceptedSha,changedSha));
    expect(()=>verifyPrivateNativeEnDashCandidate(parse(source),sourceSha,controlSha,changed,changedSha,reviewed,sha(reviewed))).toThrow();
    expect(()=>verifyPrivateNativeEnDashCandidate(parse(source),'0'.repeat(64),controlSha,accepted,acceptedSha,evidence,evidenceSha)).toThrow();
  });
});
