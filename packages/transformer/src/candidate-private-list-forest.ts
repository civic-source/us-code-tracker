/* Candidate adapter for the closed source-issued legal forest, not XML or Markdown. */
import { createHash } from 'node:crypto';
type Atom = {kind:'text'|'smallcaps';text:string}|{kind:'locator';locator:string;text:string}|{kind:'date';iso:string;text:string};
type Block = {kind:'paragraph'|'chapeau'|'continuation';runs:Atom[]}
  | {kind:'native-content';text:string;tail:string|null}
  | {kind:'provision';id:string;identifier:string;anchor:string;marker:string;heading:Atom[]|null;children:Block[];nativeTail?:string|null};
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
  atoms: (runs: Atom[], lane: 'operative'|'credit'|'heading') => Node[], nativeChapter = false): Node[] {
  const tree=(rows:Block[],depth=0,parent=root,path:string[]=[]):Node[]=>{
    need(depth<=3&&Array.isArray(rows)&&rows.length>0&&rows.length<=32,'Source forest depth/width');
    const result:Node[]=[]; let list:Node[]=[];
    const flush=()=>{if(list.length){result.push(e('ul',{},list));list=[];}};
    for(const b of rows){
      if(b?.kind==='provision') {
        need(keys(b,nativeChapter?'anchor,children,heading,id,identifier,kind,marker,nativeTail'
          :'anchor,children,heading,id,identifier,kind,marker')&&token(b.id,uuid)&&!ids.has(b.id)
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
        if (nativeChapter && b.nativeTail !== null && b.nativeTail !== undefined) list.push(t(b.nativeTail));
      } else if (nativeChapter && b?.kind === 'native-content') {
        flush();
        result.push(t(b.text));
        if (b.tail !== null) result.push(t(b.tail));
      } else {
        need(keys(b,'kind,runs')&&(b.kind==='paragraph'||b.kind==='chapeau'||b.kind==='continuation'),'Unadmitted typed source block');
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

type ChapterNativeScope = {
  schema:'usct.private-chapter-native-legal-forest/v1'; edition:string;
  memberSha256:string; inventorySha256:string; operativeSha256:string; dtoSha256:string; creditId:string;
  owner:string; identifier:string; route:string; ancestors:[string,string,string][];
  sourceLabel:{number:string;heading:string}; heading:{id:string;text:string};
  bookmarks:{id:string;slot:number[];owner:string}[]; expectedExternalHrefs:[]; stageEligible:false; releaseEligible:false;
};
type NativeNode = {attrs:Record<string,string>;children:NativeNode[];position:number[];
  qname:string;tail:string|null;text:string|null};
const xmlSpace=/^[\t\r\n ]*$/;
const nativeTail=(v:unknown):v is string|null=>v===null||(typeof v==='string'&&v.length<=256&&xmlSpace.test(v));

/** Explicit legal-only candidate. The detached scope comes from an independent reviewer, not the source DTO. */
export function adaptIssuedChapterNativeLegalForest(
  raw:Uint8Array, scopeRaw:Uint8Array, expectedScopeSha256:string,
) {
  const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
  const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  need(scopeRaw.length>0&&scopeRaw.length<=8192&&token(expectedScopeSha256,validPin,64)
    &&hash(scopeRaw)===expectedScopeSha256,'Independent chapter native scope pin');
  const wire=decode(scopeRaw);
  const a=JSON.parse(wire) as ChapterNativeScope;
  need(keys(a,'ancestors,bookmarks,creditId,dtoSha256,edition,expectedExternalHrefs,heading,identifier,inventorySha256,memberSha256,operativeSha256,owner,releaseEligible,route,schema,sourceLabel,stageEligible')
    &&JSON.stringify(a)===wire&&a.schema==='usct.private-chapter-native-legal-forest/v1'
    &&token(a.edition,/^PL [1-9][0-9]*-[1-9][0-9]*$/,24)
    &&[a.dtoSha256,a.inventorySha256,a.memberSha256,a.operativeSha256].every(x=>token(x,validPin,64))
    &&a.stageEligible===false&&a.releaseEligible===false
    &&Array.isArray(a.expectedExternalHrefs)&&a.expectedExternalHrefs.length===0
    &&token(a.owner,uuid)&&token(a.creditId,uuid),'Exact candidate chapter native scope');
  const m=typeof a.route==='string'?/^statute\/title-([1-9][0-9]*)\/chapter-([1-9][0-9]*)\/section-([1-9][0-9]*)\/$/.exec(a.route):null;
  const ids=new Set<string>([a.owner,a.creditId]);
  need(m&&a.identifier==='/us/usc/t'+m[1]+'/s'+m[3]&&Array.isArray(a.ancestors)&&a.ancestors.length===2
    &&a.ancestors.every(row=>Array.isArray(row)&&row.length===3&&token(row[2],uuid))
    &&a.ancestors[0]?.[0]==='title'&&a.ancestors[0][1]==='/us/usc/t'+m[1]
    &&a.ancestors[1]?.[0]==='chapter'&&a.ancestors[1][1]==='/us/usc/t'+m[1]+'/ch'+m[2]
    &&new Set([...ids,...a.ancestors.map(row=>row[2])]).size===4,'Independent native route/ancestry mismatch');
  a.ancestors.forEach(row=>ids.add(row[2]));
  need(keys(a.sourceLabel,'heading,number')&&keys(a.heading,'id,text')&&text(a.sourceLabel.heading,512)
    &&a.sourceLabel.number==='§\u202f'+m[3]+'.'&&token(a.heading.id,/^-[1-9][0-9]*-[a-z0-9]+(?:-[a-z0-9]+)*$/,128)
    &&a.heading.id.startsWith('-'+m[3]+'-')&&text(a.heading.text,240)
    &&a.heading.text===a.sourceLabel.number.replace('\u202f',' ')+a.sourceLabel.heading,'Independent native heading presentation');
  need(Array.isArray(a.bookmarks)&&a.bookmarks.length===2,'Independent native bookmark count');

  need(raw.length>0&&raw.length<=24*1024&&hash(raw)===a.dtoSha256,'Independent native DTO pin');
  const literal=decode(raw);
  const dto=JSON.parse(literal) as {profile:string;owner:string;identifier:string;path:string;
    operative:{profile:string;roots:NativeNode[]};credit:{id:string};
    notes:{owner:string;identifier:string;edition:string;memberSha256:string;titleId:string;chapterId:string;chapterIdentifier:string};
    candidateOnly:boolean;releaseEligible:boolean;stageEligible:boolean};
  need(keys(dto,'candidateOnly,credit,identifier,notes,operative,owner,path,profile,releaseEligible,stageEligible')
    &&JSON.stringify(dto)===literal&&dto.profile==='private-composite-owner-v1'&&dto.owner===a.owner
    &&dto.identifier===a.identifier&&dto.path==='statutes/'+a.route.slice('statute/'.length,-1)+'.md'
    &&dto.candidateOnly===true&&dto.releaseEligible===false&&dto.stageEligible===false
    &&dto.credit?.id===a.creditId
    &&dto.notes?.owner===a.owner&&dto.notes.identifier===a.identifier&&dto.notes.edition===a.edition
    &&dto.notes.memberSha256===a.memberSha256&&dto.notes.titleId===a.ancestors[0][2]
    &&dto.notes.chapterId===a.ancestors[1][2]&&dto.notes.chapterIdentifier===a.ancestors[1][1]
    &&keys(dto.operative,'profile,roots')&&dto.operative.profile==='ordered-two-subsections-v1'
    &&Array.isArray(dto.operative.roots)&&dto.operative.roots.length===2
    &&hash(new TextEncoder().encode(JSON.stringify(dto.operative.roots)))===a.operativeSha256,'Exact authenticated native legal DTO scope');

  function sourceNode(n:NativeNode|undefined, q:string, pos:number[], attrs:string): asserts n is NativeNode {
    need(keys(n,'attrs,children,position,qname,tail,text')&&n&&n.qname==='{http://xml.house.gov/schemas/uslm/1.0}'+q
      &&JSON.stringify(n.position)===JSON.stringify(pos)&&keys(n.attrs,attrs)
      &&Array.isArray(n.children)&&nativeTail(n.tail),'Exact native source QName, position or role');
  }
  const blocks:Block[]=(['a','b'] as const).map((label,i)=>{
    const slot=2+i, parent=dto.operative.roots[i], bookmark=a.bookmarks[i];
    sourceNode(parent,'subsection',[slot],'class,id,identifier,style');
    need(keys(bookmark,'id,owner,slot')&&bookmark&&bookmark.id==='subsec-'+label
      &&JSON.stringify(bookmark.slot)===JSON.stringify([slot])&&bookmark.owner===parent.attrs.id
      &&token(bookmark.owner,uuid)&&!ids.has(bookmark.owner)&&parent.attrs.identifier===a.identifier+'/'+label
      &&parent.attrs.class==='indent0'&&parent.attrs.style==='-uslm-lc:I11'
      &&parent.text===null&&parent.children.length===2,'Exact native bookmark owner or subsection placement');
    ids.add(bookmark.owner);
    const num=parent.children[0], body=parent.children[1];
    sourceNode(num,'num',[slot,0],'value');sourceNode(body,'content',[slot,1],'');
    need(num.children.length===0&&body.children.length===0&&num.attrs.value===label&&num.text==='('+label+')'
      &&num.tail===null&&text(body.text,8192)&&body.text.trim()
      &&typeof parent.tail==='string'&&parent.tail.includes('\n')&&typeof body.tail==='string'&&body.tail.includes('\n'),
      'Exact native subsection label, content or retained tail');
    return {kind:'provision',id:bookmark.owner,identifier:a.identifier+'/'+label,anchor:bookmark.id,
      marker:num.text,heading:null,children:[{kind:'native-content',text:body.text,tail:body.tail}],nativeTail:parent.tail};
  });
  const selected={role:'statute',owner:a.owner,identifier:a.identifier,memberSha256:a.memberSha256,label:a.heading.text};
  const fixedIds=new Set([a.owner,a.creditId,...a.ancestors.map(row=>row[2])]);
  const content=[e('h1',{id:a.heading.id},[t(a.heading.text)]),...renderForestNodes(blocks,a.identifier,
    fixedIds,new Set([a.heading.id,'current-statute-body']),()=>{throw Error('Unadmitted chapter native inline role');},true)];
  return {edition:a.edition,payload:{route:a.route,selected,content},creditId:a.creditId,candidateOnly:true,stageEligible:false,releaseEligible:false};
}
