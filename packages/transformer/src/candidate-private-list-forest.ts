/* Candidate adapter for the closed source-issued legal forest, not XML or Markdown. */
import { createHash } from 'node:crypto';
type Atom = {kind:'text'|'smallcaps';text:string}|{kind:'locator';locator:string;text:string}|{kind:'date';iso:string;text:string};
type Block = {kind:'paragraph'|'chapeau'|'continuation';runs:Atom[]}|{
  kind:'provision';id:string;identifier:string;anchor:string;marker:string;heading:Atom[]|null;children:Block[]};
type Owner = {owner:string;identifier:string;ancestors:[string,string,string][];number:string;heading:string;creditId:string;credit:Atom[];blocks:Block[]};
type Node = {text:string}|{tag:string;attrs:Record<string,string>;children:Node[]};
type Position = {owner:string;identifier:string;ancestors:[string,string,string][];route:string};
const t=(text:string):Node=>({text}), e=(tag:string,attrs:Record<string,string>,children:Node[]):Node=>({tag,attrs,children});
const validPin=/^[a-f0-9]{64}$/;
const uuid=/^id[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const text=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=n;
const token=(v:unknown,r:RegExp,n=128):v is string=>text(v,n)&&r.test(v);
function keys(x:unknown,names:string):boolean {
  return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===names;
}
function need(v:unknown,m:string): asserts v { if(!v) throw Error(m); }
type ForestProof={modelSha256:string;memberSha256:string;positions:Position[]};
function renderForestNodes(blocks: Block[], root: string, ids: Set<string>, bookmarks: Set<string>,
  atoms: (runs: Atom[], lane: 'operative'|'credit'|'heading') => Node[]): Node[] {
  const tree=(rows:Block[],depth=0,parent=root,path:string[]=[]):Node[]=>{
    need(depth<=3&&Array.isArray(rows)&&rows.length>0&&rows.length<=32,'Source forest depth/width');
    const result:Node[]=[]; let list:Node[]=[];
    const flush=()=>{if(list.length){result.push(e('ul',{},list));list=[];}};
    for(const b of rows){
      if(b?.kind==='provision') {
        need(keys(b,'anchor,children,heading,id,identifier,kind,marker')&&token(b.id,uuid)&&!ids.has(b.id)
           &&token(b.marker,/^\([A-Za-z0-9]{1,8}\)$/,12),'Exact numbered provision');
        ids.add(b.id);
        const n=b.marker.slice(1,-1), next=[...path,n];
        need(b.anchor==='subsec-'+next.join('-')&&b.identifier===parent+'/'+n,'Exact source bookmark');
        need(!bookmarks.has(b.anchor),'Duplicate source bookmark');
        bookmarks.add(b.anchor);
        const hs=b.heading;
        need(hs===null||(Array.isArray(hs)&&hs.length===3&&hs[0]?.kind==='text'&&hs[0].text===' '
          &&hs[1]?.kind==='smallcaps'&&hs[2]?.kind==='text'&&hs[2].text==='.—'),'Audited literal smallcaps heading');
        const heads=hs ? atoms(hs,'heading') : [];
        list.push(e('li',{id:b.anchor},[e('strong',{},[t(b.marker)]),...heads,...tree(b.children,depth+1,b.identifier,next)]));
      } else {
        need(keys(b,'kind,runs')&&['paragraph','chapeau','continuation'].includes(b.kind),'Unadmitted typed source block');
        flush();result.push(e('p',{},atoms(b.runs,'operative')));
      }
    }
    flush();return result;
  };
  return tree(blocks);
}

/** Render one independently admitted numbered slot, without minting a section, route, or receipt. */
export function adaptAdmittedNumberedProseSlot(
  root: string, slot: {id:string;identifier:string;marker:string;anchor:string},
  paragraphs: {kind:'paragraph';runs:[{kind:'text';text:string}]}[],
): Node[] {
  return renderForestNodes([{kind:'provision',...slot,heading:null,children:paragraphs}],root,new Set(),new Set(),runs=>{
    need(runs.length===1 && runs[0]?.kind==='text' && keys(runs[0],'kind,text') && text(runs[0].text,8192),
      'Bounded literal paragraph slot');
    return [t(runs[0].text)];
  });
}

function materializeIssuedForests(raw:Uint8Array,proof:ForestProof,creditMode:'single-dated'|'legal-only', chapterBranch?: {headingId:string}) {
  // Proof and expected route/identity are independent trusted input, not produced by the layout.
  need(keys(proof,'memberSha256,modelSha256,positions')&&raw.length>0&&raw.length<=256*1024&&token(proof.modelSha256,validPin,64)&&token(proof.memberSha256,validPin,64)&&Array.isArray(proof.positions)
    && createHash('sha256').update(raw).digest('hex')===proof.modelSha256,'Independently issued forest pin');
  const literal=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
  const owners=JSON.parse(literal) as Owner[];
  need(Array.isArray(owners)&&owners.length===proof.positions.length&&owners.length>=1&&owners.length<=32
    && JSON.stringify(owners)===literal,'Canonical ordered forest envelope');
  const routeSet=new Set<string>(),seenOwners=new Set<string>();
  return owners.map((o,i)=>{
    const a=proof.positions[i]!;
    need(keys(o,'ancestors,blocks,credit,creditId,heading,identifier,number,owner')&&keys(a,'ancestors,identifier,owner,route')
       &&token(a.owner,uuid)&&text(a.identifier,128)&&text(a.route,120)&&Array.isArray(a.ancestors)
       &&a.ancestors.every(row=>Array.isArray(row)&&row.length===3&&text(row[0],16)&&text(row[1],128)&&token(row[2],uuid))
       &&token(o.creditId,uuid)&&text(o.number,128)&&text(o.heading,512),'Source forest owner fields');
    const m=/^statute\/title-([1-9][0-9]*)\/chapter-([1-9][0-9]*)\/section-([1-9][0-9]*)\/$/.exec(a.route);
    need(m&&a.owner===o.owner&&a.identifier===o.identifier&&o.identifier==='/us/usc/t'+m[1]+'/s'+m[3]
      &&JSON.stringify(o.ancestors)===JSON.stringify(a.ancestors)&&a.ancestors.length===(chapterBranch?3:2)
      &&(!chapterBranch||(a.ancestors[2]?.[0]==='subchapter'
        &&a.ancestors[2][1].startsWith(a.ancestors[1]![1]+'/sch')
        &&/^sch[A-Z0-9]{1,8}$/.test(a.ancestors[2][1].slice(a.ancestors[1]![1].length+1))
        &&new Set(a.ancestors.map(row=>row[2]).concat(o.owner,o.creditId)).size===5))
      &&a.ancestors[0]?.[0]==='title'&&a.ancestors[0]?.[1]==='/us/usc/t'+m[1]
      &&a.ancestors[1]?.[0]==='chapter'&&a.ancestors[1]?.[1]==='/us/usc/t'+m[1]+'/ch'+m[2]
      &&!routeSet.has(a.route)&&!seenOwners.has(o.owner),'Independent exact route/ancestry mismatch');
    routeSet.add(a.route);seenOwners.add(o.owner);
    let caps=0;
    const atoms=(runs:Atom[],lane:'operative'|'credit'|'heading'):Node[]=>{
      need(Array.isArray(runs)&&runs.length>=1&&runs.length<=64,'Bounded atom roster');
      return runs.map(r=>{
      need(r&&text(r.text,8192),'Bounded source literal');
      if(r.kind==='text'&&keys(r,'kind,text'))return t(r.text);
      if(r.kind==='smallcaps'&&lane==='heading'&&keys(r,'kind,text')){
        caps++;
        return e('span',{class:'publisher-inline-heading'},[t(r.text)]);
      }
      if(r.kind==='locator'&&lane!=='heading'&&keys(r,'kind,locator,text')&&token(r.locator,/^\/us\/(?:usc|pl|stat)(?:\/[A-Za-z0-9-]+){2,10}$/))return e('span',{'data-source-locator':r.locator},[t(r.text)]);
      if(r.kind==='date'&&lane==='credit'&&keys(r,'iso,kind,text')&&token(r.iso,/^\d{4}-\d{2}-\d{2}$/,10)
         &&Number.isFinite(Date.parse(r.iso))&&new Date(r.iso).toISOString().slice(0,10)===r.iso)return e('time',{datetime:r.iso},[t(r.text)]);
      throw Error('Unadmitted typed inline role');
      });
    };
    const ids=new Set<string>([o.owner,o.creditId]);
    const bookmarks=new Set<string>([o.owner,o.creditId,'source-credit','current-statute-body',...(chapterBranch?[chapterBranch.headingId]:[])]);
    if(creditMode==='single-dated')need(Array.isArray(o.credit)&&o.credit.every(x=>x&&typeof x==='object')&&o.credit.filter(x=>x.kind!=='text').map(x=>x.kind).join(',')==='locator,date,locator'
       &&o.credit.filter(x=>x?.kind==='locator').map(x=>typeof x.locator==='string'?x.locator.split('/')[2]:null).join(',')==='pl,stat'
       &&o.creditId!==o.owner,'Exact dated Source Credit profile');
    const label=o.number+o.heading;
    need(label.trim()&&label.length<=240,'Candidate H1 label limit');
    const selected={role:'statute',owner:o.owner,identifier:o.identifier,memberSha256:proof.memberSha256,label};
    const content=[e('h1',{id:chapterBranch?.headingId??o.owner},[t(selected.label)]),...renderForestNodes(o.blocks,o.identifier,ids,bookmarks,atoms)];
    if(creditMode==='single-dated')content.push(
      e('div',{'data-editorial-lane':'credit','data-pagefind-ignore':'all',id:o.creditId},
        [e('h2',{id:'source-credit'},[t('Source Credit')]),e('p',{},atoms(o.credit,'credit'))]));
    return {payload:{route:a.route, selected, presentation:caps?'publisher-inline-smallcaps':undefined, content},
      creditId:o.creditId};
  });
}

/** Existing candidate capsule mode: require the exact original single-publication dated Credit. */
export function adaptIssuedForests(raw:Uint8Array, proof:ForestProof) {
  return materializeIssuedForests(raw,proof,'single-dated').map(row=>row.payload);
}

/** Compose only after a separate full owner proof independently binds every editorial role. */
export function adaptIssuedLegalForest(raw:Uint8Array,proof:ForestProof) {
  need(Array.isArray(proof?.positions)&&proof.positions.length===1,'One independently issued legal owner');
  const [row]=materializeIssuedForests(raw,proof,'legal-only');
  need(row,'Missing independently issued legal owner');
  return row;
}

/** Body-only private branch; expectedEnvelopeSha256 must come from the reviewed operator policy,
 * not the packet or its producer. Notes, Credit, placement and receipt admission are separate.
 */
export function adaptIssuedSubchapterLegalForest(
  raw:Uint8Array, envelope:Uint8Array, expectedEnvelopeSha256:string,
) {
  need(envelope.length>0&&envelope.length<=4096&&token(expectedEnvelopeSha256,validPin,64)
    &&createHash('sha256').update(envelope).digest('hex')===expectedEnvelopeSha256,'Independent subchapter envelope pin');
  const literal=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(envelope);
  const a=JSON.parse(literal) as {schema:string;edition:string;headingId:string;forest:ForestProof};
  need(keys(a,'edition,forest,headingId,schema')&&JSON.stringify(a)===literal
    &&a.schema==='usct.private-subchapter-legal-forest/v1'&&token(a.edition,/^PL [1-9][0-9]*-[1-9][0-9]*$/,24)
    &&token(a.headingId,/^-[1-9][0-9]*-[a-z0-9]+(?:-[a-z0-9]+)*$/,128)
    &&Array.isArray(a.forest?.positions)&&a.forest.positions.length===1,'Exact private subchapter envelope');
  const route=a.forest.positions[0]?.route;
  const number=typeof route==='string'?/\/section-([1-9][0-9]*)\/$/.exec(route)?.[1]:undefined;
  need(number&&a.headingId.startsWith('-'+number+'-'),'Independent heading bookmark coordinate');
  const [row]=materializeIssuedForests(raw,a.forest,'legal-only',{headingId:a.headingId});
  need(row,'Missing independently issued subchapter owner');
  return {edition:a.edition,...row};
}
