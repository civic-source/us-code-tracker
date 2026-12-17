/** Private exact role-envelope binding for a source-issued full owner component. */
import { createHash } from 'node:crypto';
type Coordinate={id:string;identifier:string};
type OwnerEnvelope={
  schema:'usct.private-owner-two-credit-editorial-amendments/v1';
  edition:string;role:'statute';owner:string;identifier:string;memberSha256:string;
  title:Coordinate;parent:Coordinate;route:string;
  navigation:{titleRoute:string;chapterRoute:string;titleLabel:string;chapterLabel:string;
    titleLinks:string[];chapterLinks:string[];};
  bodySha256:string;creditSha256:string;notesSha256:string;notesProofSha256:string;
  bodyRole:'source-issued-legal-forest';creditRole:'two-publication-inert-credit';notesRole:'editorial-amendments-wrapper';
};
type Name='body'|'credit'|'notes'|'notesProof';
const uuid=/^id[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const keys=(v:unknown,s:string)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===s;
const token=(v:unknown,r:RegExp):v is string=>typeof v==='string'&&v.length<=160&&r.test(v);
const hash=(raw:Uint8Array)=>createHash('sha256').update(raw).digest('hex');
const stringJson=(raw:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
function need(v:unknown,msg:string):asserts v {if(!v)throw Error('private owner envelope: '+msg);}
/** All transport bytes and the independent envelope pin are needed; never derive the pin from a caller-supplied file. */
export function admitPrivateOwnerEnvelope(raw:Uint8Array,expectedSha256:string,expectedEdition:string,
  packets:Readonly<Record<Name,Uint8Array>>): OwnerEnvelope {
  need(raw.byteLength>=1&&raw.byteLength<=16384&&token(expectedSha256,digest)&&hash(raw)===expectedSha256,'independent envelope pin');
  const text=stringJson(raw),v=JSON.parse(text) as OwnerEnvelope;
  need(keys(v,'bodyRole,bodySha256,creditRole,creditSha256,edition,identifier,memberSha256,navigation,notesProofSha256,notesRole,notesSha256,owner,parent,role,route,schema,title')
    &&JSON.stringify(v)===text&&v.schema==='usct.private-owner-two-credit-editorial-amendments/v1'
    &&v.role==='statute'&&v.bodyRole==='source-issued-legal-forest'
    &&v.creditRole==='two-publication-inert-credit'&&v.notesRole==='editorial-amendments-wrapper','exact candidate role envelope');
  need(token(expectedEdition,/^pl-[1-9][0-9]*-[1-9][0-9]*$/)&&v.edition===expectedEdition,'scope edition');
  need(token(v.owner,uuid)&&token(v.memberSha256,digest)&&token(v.identifier,/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*$/)
    &&keys(v.title,'id,identifier')&&keys(v.parent,'id,identifier')&&token(v.title.id,uuid)&&token(v.parent.id,uuid)
    &&new Set([v.owner,v.title.id,v.parent.id]).size===3,'publisher scope identity');
  const m=/^\/us\/usc\/t([1-9][0-9]*)\/s([1-9][0-9]*)$/.exec(v.identifier)!;
  const chapter=/^\/us\/usc\/t([1-9][0-9]*)\/ch([1-9][0-9]*)$/.exec(typeof v.parent.identifier==='string'?v.parent.identifier:'');
  need(chapter&&chapter[1]===m[1]&&v.title.identifier==='/us/usc/t'+m[1],'exact source parent scope');
  const titleRoute='browse/title-'+m[1]+'/', chapterRoute=titleRoute+'chapter-'+chapter[2]+'/',
    route='statute/title-'+m[1]+'/chapter-'+chapter[2]+'/section-'+m[2]+'/';
  const nav=v.navigation;
  need(v.route===route&&keys(nav,'chapterLabel,chapterLinks,chapterRoute,titleLabel,titleLinks,titleRoute')
    &&nav.titleRoute===titleRoute&&nav.chapterRoute===chapterRoute&&nav.titleLabel==='Title '+m[1]
    &&nav.chapterLabel==='Chapter '+chapter[2]&&JSON.stringify(nav.titleLinks)===JSON.stringify([chapterRoute])
    &&JSON.stringify(nav.chapterLinks)===JSON.stringify([route]),'bounded reciprocal navigation scope');
  const bounds={body:64*1024,credit:8192,notes:208*1024,notesProof:16384};
  for (const name of ['body','credit','notes','notesProof'] as const) {
    const bytes=packets[name], pin=v[name+'Sha256' as keyof OwnerEnvelope];
    need(bytes instanceof Uint8Array&&bytes.byteLength>0&&bytes.byteLength<=bounds[name]
      &&token(pin,digest)&&hash(bytes)===pin,'separate '+name+' evidence pin');
  }
  const parsed=JSON.parse(stringJson(packets.body));
  need(Array.isArray(parsed)&&parsed.length===1,'one exact legal owner');
  const b=parsed[0];
  need(b?.owner===v.owner&&b?.identifier===v.identifier&&JSON.stringify(b?.ancestors)===JSON.stringify([
    ['title',v.title.identifier,v.title.id],['chapter',v.parent.identifier,v.parent.id]]),'body rejects publisher owner or chapter rebinding');
  const c=JSON.parse(stringJson(packets.credit));
  const notes=JSON.parse(stringJson(packets.notes));
  const epoch='PL '+v.edition.slice(3);
  need(c?.owner===v.owner&&c?.identifier===v.identifier&&c?.memberSha256===v.memberSha256
    &&notes?.owner===v.owner&&notes?.identifier===v.identifier&&notes?.memberSha256===v.memberSha256
    &&notes?.edition===epoch,'Credit/Notes reject owner/member/edition rebinding');
  return v;
}
