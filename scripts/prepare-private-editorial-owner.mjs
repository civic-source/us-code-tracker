/** Admit one pinned private editorial owner to the existing dry capsule. Never writes a site. */
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { adaptIssuedLegalForest } from '../packages/transformer/src/candidate-private-list-forest.ts';
import { admitPrivateOwnerEnvelope } from '../packages/transformer/src/candidate-owner-envelope.ts';
import { admitTwoPublicationCredit } from '../packages/transformer/src/candidate-two-publication-credit.ts';
import { admitEditorialAmendmentsWrapper } from '../packages/transformer/src/candidate-editorial-amendments.ts';

const here=path=>fileURLToPath(new URL(path,import.meta.url));
const need=(ok,why)=>{if(!ok)throw Error(why);};
const element=(tag,attrs,children)=>({tag,attrs,children});
const literal=text=>({text});
function inertAtoms(runs) {
  return runs.map(r=>{
    if(r.kind==='text')return literal(r.text);
    if(r.kind==='em')return element('em',{},[literal(r.text)]);
    if(r.kind==='date')return element('time',{datetime:r.iso},[literal(r.text)]);
    if(r.kind==='locator')return element('span',{'data-source-locator':r.locator},[literal(r.text)]);
    throw Error('Unexpected typed editorial run');
  });
}
function main() {
  const [zip,inventory,receipt,envelope,receiptPin,envelopePin,edition,...extra]=process.argv.slice(2);
  need(zip&&inventory&&receipt&&envelope&&/^[0-9a-f]{64}$/.test(receiptPin??'')
    &&/^[0-9a-f]{64}$/.test(envelopePin??'')&&/^pl-[1-9][0-9]*-[1-9][0-9]*$/.test(edition??'')&&!extra.length,
  'Expected ZIP INVENTORY RECEIPT OWNER_ENVELOPE RECEIPT_PIN ENVELOPE_PIN EXPECTED_EDITION');
  const issued=spawnSync('python3',['-I','-B',here('./issue-private-editorial-owner.py'),'--receipt-sha256',receiptPin,
    '--envelope-sha256',envelopePin,'--',zip,inventory,receipt,envelope],{timeout:20000,maxBuffer:512*1024});
  need(issued.status===0&&!issued.stderr.length,'Original source issuer refused: '+String(issued.stderr||issued.error).slice(0,300));
  const wire=JSON.parse(issued.stdout);
  const get=key=>Buffer.from(wire[key],'base64');
  const packets={body:get('body'),credit:get('credit'),notes:get('notes'),notesProof:get('notesProof')};
  const scope=admitPrivateOwnerEnvelope(get('envelope'),envelopePin,edition,packets);
  const {payload,creditId}=adaptIssuedLegalForest(packets.body,{memberSha256:scope.memberSha256,modelSha256:scope.bodySha256,
    positions:[{owner:scope.owner,identifier:scope.identifier,route:scope.route,
      ancestors:[['title',scope.title.identifier,scope.title.id],['chapter',scope.parent.identifier,scope.parent.id]]}]});
  const credit=admitTwoPublicationCredit(packets.credit,{owner:scope.owner,identifier:scope.identifier,
    memberSha256:scope.memberSha256,creditId,atomArtifactSha256:scope.creditSha256});
  const notes=admitEditorialAmendmentsWrapper(packets.notes,JSON.parse(packets.notesProof));
  const original=JSON.parse(packets.body)[0];
  need(JSON.stringify(credit)===JSON.stringify(original.credit)&&notes.owner===payload.selected.owner,
    'Original source roles disagree in owner-bundle');
  const [heading,amend]=notes.notes;
  const content=[...payload.content,
    element('div',{id:creditId,'data-editorial-lane':'credit','data-pagefind-ignore':'all'},
      [element('h2',{id:'source-credit'},[literal('Source Credit')]),element('p',{},inertAtoms(credit))]),
    element('div',{id:notes.wrapper,'data-editorial-lane':'notes','data-pagefind-ignore':'all'},[
      element('div',{id:heading.id,'data-note-topic':heading.topic,'data-note-role':heading.publisherRole},
        [element('h3',{},[element('strong',{},[literal(heading.heading.text)])])]),
      element('div',{id:amend.note,'data-note-topic':'amendments'},
        [element('h3',{},[literal(amend.heading)]),...amend.paragraphs.map(p=>element('p',{},inertAtoms(p)))])])];
  const audit=new Set(['current-statute-body']);
  function idAudit(nodes) {
    for(const n of nodes) {
      if('text' in n)continue;
      if(n.attrs.id){
        need(!audit.has(n.attrs.id),'Duplicate output owned-document bookmark');
        audit.add(n.attrs.id);
      }
      idAudit(n.children);
    }
  }
  idAudit(content);
  const {route,memberSha256}=scope,nav=scope.navigation;
  const approvedRoutes={[route]:{...payload.selected,externalHrefs:[],
    ...(payload.presentation?{presentation:payload.presentation}:{})}};
  const record={route,base:'/us-code-tracker/',edition:scope.edition,selected:payload.selected,content,approvedRoutes,
    navigation:{edition:scope.edition,memberSha256,titleLabel:nav.titleLabel,chapterLabel:nav.chapterLabel,
      routes:{[nav.titleRoute]:{role:'browse-title',links:nav.titleLinks},[nav.chapterRoute]:{role:'browse-chapter',links:nav.chapterLinks}}}};
  const value={schema:'usct.private-reader-shard-capsule/v1',contextSha256:envelopePin,partition:'editorial-owner',
    releaseEligible:false,bodies:{[route]:record}};
  const input=JSON.stringify(value);
  need(Buffer.byteLength(input)<=256*1024,'Existing capsule byte cap');
  const parser='import hashlib,json,runpy,sys; f=runpy.run_path(sys.argv[1]); b=f["wire"](json.load(sys.stdin)); '
    +'f["parse_capsule"](b,hashlib.sha256(b).hexdigest(),sys.argv[2]); sys.stdout.buffer.write(b)';
  const result=spawnSync('python3',['-I','-B','-c',parser,here('./render-private-reader-capsule.py'),envelopePin],
    {input,timeout:10000,maxBuffer:257*1024});
  need(result.status===0&&!result.stderr.length&&result.stdout.length,'Existing capsule parser refused the separated owner bundle');
  process.stdout.write(result.stdout);
}
try {main();} catch(error) {
  console.error(error instanceof Error?error.message:'Private owner preflight refused');
  process.exitCode=1;
}
