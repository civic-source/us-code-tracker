/* Candidate adapter for the closed source-issued legal forest, not XML or Markdown. */
import { createHash } from 'node:crypto';
type Atom = {kind:'text'|'smallcaps';text:string}|{kind:'locator';locator:string;text:string}|{kind:'date';iso:string;text:string};
type Block = {kind:'paragraph'|'chapeau'|'continuation';runs:Atom[]}
  | {kind:'native-content';text:string;tail:string|null;inline?:{atom:Atom;tail:string}}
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
function requireSingleDatedCredit(credit:Atom[], creditId:string, owner:string) {
  need(Array.isArray(credit)&&credit.every(x=>x&&typeof x==='object')
    &&credit.filter(x=>x.kind!=='text').map(x=>x.kind).join(',')==='locator,date,locator'
    &&credit.filter(x=>x.kind==='locator').map(x=>typeof x.locator==='string'?x.locator.split('/')[2]:null).join(',')==='pl,stat'
    &&creditId!==owner,'Exact dated Source Credit profile');
}
function renderCreditAtom(r:Atom):Node {
  need(r&&text(r.text,8192),'Bounded source literal');
  if(r.kind==='text'&&keys(r,'kind,text'))return t(r.text);
  if(r.kind==='locator'&&keys(r,'kind,locator,text')&&token(r.locator,/^\/us\/(?:usc|pl|stat)(?:\/[A-Za-z0-9-]+){2,10}$/))
    return e('span',{'data-source-locator':r.locator},[t(r.text)]);
  if(r.kind==='date'&&keys(r,'iso,kind,text')&&token(r.iso,/^\d{4}-\d{2}-\d{2}$/,10)
     &&Number.isFinite(Date.parse(r.iso))&&new Date(r.iso).toISOString().slice(0,10)===r.iso)
    return e('time',{datetime:r.iso},[t(r.text)]);
  throw Error('Unadmitted typed inline role');
}
function renderSingleDatedCredit(creditId:string, credit:Atom[]):Node {
  need(Array.isArray(credit)&&credit.length>=1&&credit.length<=64,'Bounded atom roster');
  return renderSourceCreditLane(creditId,credit.map(renderCreditAtom));
}
function renderSourceCreditLane(creditId:string, leaves:Node[]):Node {
  return e('div',{'data-editorial-lane':'credit','data-pagefind-ignore':'all',id:creditId},
    [e('h2',{id:'source-credit'},[t('Source Credit')]),e('p',{},leaves)]);
}

/** Private opt-in materializer for a separately source-pinned undated ACT → Stat. Credit. */
export function renderSingleUndatedActCredit(credit:{id:string;atoms:(Atom|{kind:'inert-locator';locator:string;text:string})[]}, expected:string):Node {
  need(token(expected,validPin,64)
    && createHash('sha256').update(JSON.stringify(credit)).digest('hex')===expected,'Independent undated Act Credit pin');
  const {id,atoms}=credit;
  need(keys(credit,'atoms,id')&&token(id,uuid)&&Array.isArray(atoms)&&atoms.length===5,
    'Exact undated Act Credit envelope');
  const [open,act,separator,stat,close]=atoms;
  need(open?.kind==='text'&&open.text==='('&&separator?.kind==='text'&&separator.text===', '
    &&close?.kind==='text'&&close.text==='.)'
    &&act?.kind==='inert-locator'&&keys(act,'kind,locator,text')
    &&token(act.locator,/^\/us\/act\/[0-9]{4}-[0-9]{2}-[0-9]{2}\/ch[1-9][0-9]{0,7}$/,64)
    &&text(act.text,512)&&act.text.trim()
    &&stat?.kind==='inert-locator'&&keys(stat,'kind,locator,text')
    &&token(stat.locator,/^\/us\/stat\/[1-9][0-9]{0,7}\/[1-9][0-9]{0,7}$/,64)
    &&text(stat.text,512),'Exact undated Act and Stat. source roles');
  const iso=act.locator.split('/')[3]!;
  need(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso,
    'Exact undated Act source locator date');
  return renderSourceCreditLane(id,[renderCreditAtom(open),e('span',{'data-source-locator':act.locator},[t(act.text)]),
    renderCreditAtom(separator),renderCreditAtom({...stat,kind:'locator'}),renderCreditAtom(close)]);
}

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
        if (b.inline) result.push(...atoms([b.inline.atom],'operative'),t(b.inline.tail));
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
      throw Error('Unadmitted typed inline role');
      });
    };
    const ids=new Set<string>([o.owner,o.creditId]);
    const bookmarks=new Set<string>([o.owner,o.creditId,'source-credit','current-statute-body',...(chapterBranch?[chapterBranch.headingId]:[])]);
    if(creditMode==='single-dated')requireSingleDatedCredit(o.credit,o.creditId,o.owner);
    const label=o.number+o.heading;
    need(label.trim()&&label.length<=240,'Candidate H1 label limit');
    const selected={role:'statute',owner:o.owner,identifier:o.identifier,memberSha256:proof.memberSha256,label};
    const content=[e('h1',{id:chapterBranch?.headingId??o.owner},[t(selected.label)]),...renderForestNodes(o.blocks,o.identifier,ids,bookmarks,atoms)];
    if(creditMode==='single-dated')content.push(renderSingleDatedCredit(o.creditId,o.credit));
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
  schema:'usct.private-chapter-native-legal-forest/v1'|'usct.private-chapter-native-legal-forest-inline/v1'
    |'usct.private-chapter-native-legal-forest-dated-numbered/v1'
    |'usct.private-chapter-flat-legal-plain/v1'|'usct.private-chapter-flat-legal-date/v1'
    |'usct.private-chapter-flat-legal-plain-mixed/v1'; edition:string;
  mixedRolePins?:{creditArtifactSha256:string;expectedNotesLaneSha256:string};
  inlineRoles?:['date','ref'];
  sourceHeadingSha256?:string;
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
  const inline=a?.schema==='usct.private-chapter-native-legal-forest-inline/v1';
  const dated=a?.schema==='usct.private-chapter-native-legal-forest-dated-numbered/v1';
  const flatDate=a?.schema==='usct.private-chapter-flat-legal-date/v1';
  const flatMixed=a?.schema==='usct.private-chapter-flat-legal-plain-mixed/v1';
  const flat=flatDate||flatMixed||a?.schema==='usct.private-chapter-flat-legal-plain/v1';
  const scopeKeys='ancestors,bookmarks,creditId,dtoSha256,edition,expectedExternalHrefs,heading,identifier,inventorySha256,memberSha256,operativeSha256,owner,releaseEligible,route,schema,sourceLabel,stageEligible';
  need(keys(a,inline?scopeKeys.replace(',inventorySha256',',inlineRoles,inventorySha256')
    :dated?scopeKeys.replace(',sourceLabel',',sourceHeadingSha256,sourceLabel')
    :flatMixed?scopeKeys.replace(',memberSha256',',memberSha256,mixedRolePins'):scopeKeys)
    &&JSON.stringify(a)===wire&&(inline||dated||flat||a.schema==='usct.private-chapter-native-legal-forest/v1')
    &&token(a.edition,/^PL [1-9][0-9]*-[1-9][0-9]*$/,24)
    &&[a.dtoSha256,a.inventorySha256,a.memberSha256,a.operativeSha256].every(x=>token(x,validPin,64))
    &&(!flatMixed||(keys(a.mixedRolePins,'creditArtifactSha256,expectedNotesLaneSha256')
      &&token(a.mixedRolePins?.creditArtifactSha256,validPin,64)&&token(a.mixedRolePins?.expectedNotesLaneSha256,validPin,64)))
    &&(!dated||token(a.sourceHeadingSha256,validPin,64))
    &&a.stageEligible===false&&a.releaseEligible===false
    &&Array.isArray(a.expectedExternalHrefs)&&a.expectedExternalHrefs.length===0
    &&token(a.owner,uuid)&&token(a.creditId,uuid),'Exact candidate chapter native scope');
  const roles=inline?a.inlineRoles:undefined;
  need(!inline||(Array.isArray(roles)&&roles.length===2&&roles[0]==='date'&&roles[1]==='ref'),
    'Exact independently pinned native inline roles');
  const m=typeof a.route==='string'?/^statute\/title-([1-9][0-9]*)\/chapter-([1-9][0-9]*)\/section-([1-9][0-9]*)\/$/.exec(a.route):null;
  const ids=new Set<string>([a.owner,a.creditId]);
  need(m&&a.identifier==='/us/usc/t'+m[1]+'/s'+m[3]&&Array.isArray(a.ancestors)&&a.ancestors.length===2
    &&a.ancestors.every(row=>Array.isArray(row)&&row.length===3&&token(row[2],uuid))
    &&a.ancestors[0]?.[0]==='title'&&a.ancestors[0][1]==='/us/usc/t'+m[1]
    &&a.ancestors[1]?.[0]==='chapter'&&a.ancestors[1][1]==='/us/usc/t'+m[1]+'/ch'+m[2]
    &&new Set([...ids,...a.ancestors.map(row=>row[2])]).size===4,'Independent native route/ancestry mismatch');
  a.ancestors.forEach(row=>ids.add(row[2]));
  need(keys(a.sourceLabel,'heading,number')&&keys(a.heading,'id,text')&&text(a.sourceLabel.heading,512)
    &&a.sourceLabel.number==='§\u202f'+m[3]+'.'&&token(a.heading.id,/^-[1-9][0-9]*-[a-z0-9]+(?:-[a-z0-9]+)*$/,dated?192:128)
    &&a.heading.id.startsWith('-'+m[3]+'-')&&text(a.heading.text,240)
    &&a.heading.text===a.sourceLabel.number.replace('\u202f',' ')+a.sourceLabel.heading,'Independent native heading presentation');
  need(Array.isArray(a.bookmarks)&&a.bookmarks.length===(flat?0:2),'Independent native bookmark count');

  need(raw.length>0&&raw.length<=24*1024&&hash(raw)===a.dtoSha256,'Independent native DTO pin');
  const literal=decode(raw);
  const dto=JSON.parse(literal) as {profile:string;owner:string;identifier:string;path:string;
    operative:unknown;credit:{id:string};
    mixed?:{profile:string;creditArtifactSha256:string;expectedNotesLaneSha256:string};
    notes:{owner:string;identifier:string;edition:string;memberSha256:string;titleId:string;chapterId:string;chapterIdentifier:string};
    candidateOnly:boolean;releaseEligible:boolean;stageEligible:boolean};
  const dtoKeys='candidateOnly,credit,identifier,notes,operative,owner,path,profile,releaseEligible,stageEligible';
  need(keys(dto,flatMixed?dtoKeys.replace(',notes',',mixed,notes'):dtoKeys)
    &&(!flatMixed||(keys(dto.mixed,'creditArtifactSha256,expectedNotesLaneSha256,profile')
      &&dto.mixed?.profile==='two-publication-mixed-notes-v1'
      &&dto.mixed.creditArtifactSha256===a.mixedRolePins?.creditArtifactSha256
      &&dto.mixed.expectedNotesLaneSha256===a.mixedRolePins?.expectedNotesLaneSha256))
    &&JSON.stringify(dto)===literal&&dto.profile==='private-composite-owner-v1'&&dto.owner===a.owner
    &&dto.identifier===a.identifier&&dto.path==='statutes/'+a.route.slice('statute/'.length,-1)+'.md'
    &&dto.candidateOnly===true&&dto.releaseEligible===false&&dto.stageEligible===false
    &&dto.credit?.id===a.creditId
    &&dto.notes?.owner===a.owner&&dto.notes.identifier===a.identifier&&dto.notes.edition===a.edition
    &&dto.notes.memberSha256===a.memberSha256&&dto.notes.titleId===a.ancestors[0][2]
    &&dto.notes.chapterId===a.ancestors[1][2]&&dto.notes.chapterIdentifier===a.ancestors[1][1],
    'Exact authenticated native legal DTO scope');
  const selected={role:'statute',owner:a.owner,identifier:a.identifier,memberSha256:a.memberSha256,label:a.heading.text};
  const fixedIds=new Set([a.owner,a.creditId,...a.ancestors.map(row=>row[2])]);
  const bookmarks=new Set([a.heading.id,'current-statute-body']);
  if (flat) {
    const source=dto.operative;
    need(Array.isArray(source)&&source.length===(flatDate?3:1)
      &&hash(new TextEncoder().encode(JSON.stringify(source)))===a.operativeSha256,'Exact authenticated flat legal DTO scope');
    const runs:Atom[]=source.map((atom,i)=>{
      if (flatDate&&i===1) {
        need(keys(atom,'date,kind,text')&&atom.kind==='date'&&text(atom.text,8192)&&atom.text.trim()
          &&token(atom.date,/^\d{4}-\d{2}-\d{2}$/,10)&&Number.isFinite(Date.parse(atom.date))
          &&new Date(atom.date).toISOString().slice(0,10)===atom.date,'Exact flat operative date role');
        return {kind:'date',iso:atom.date,text:atom.text};
      }
      need(keys(atom,'kind,text')&&atom.kind==='text'&&text(atom.text,8192)&&atom.text.trim(),'Exact flat operative literal role');
      return {kind:'text',text:atom.text};
    });
    const content=[e('h1',{id:a.heading.id},[t(a.heading.text)]),
      ...renderForestNodes([{kind:'paragraph',runs}],a.identifier,fixedIds,bookmarks,atoms=>atoms.map(atom=>{
        if (atom.kind==='text') return t(atom.text);
        need(atom.kind==='date','Exact flat operative renderer role');
        return e('time',{datetime:atom.iso},[t(atom.text)]);
      }))];
    return {edition:a.edition,payload:{route:a.route,selected,content},creditId:a.creditId,
      candidateOnly:true,stageEligible:false,releaseEligible:false};
  }
  const operative=dto.operative as {profile:string;roots:NativeNode[]};
  need(keys(operative,'profile,roots')
    &&operative.profile===(dated?'dated-heading-chapeau-numbered-v1':inline?'ordered-two-subsections-inline-v1':'ordered-two-subsections-v1')
    &&Array.isArray(operative.roots)&&operative.roots.length===(dated?4:2)
    &&hash(new TextEncoder().encode(JSON.stringify(operative.roots)))===a.operativeSha256,'Exact authenticated native legal DTO scope');

  function sourceNode(n:NativeNode|undefined, q:string, pos:number[], attrs:string, leaf=false): asserts n is NativeNode {
    need(keys(n,'attrs,children,position,qname,tail,text')&&n&&n.qname==='{http://xml.house.gov/schemas/uslm/1.0}'+q
      &&JSON.stringify(n.position)===JSON.stringify(pos)&&keys(n.attrs,attrs)
      &&Array.isArray(n.children)&&(leaf?text(n.tail,8192):nativeTail(n.tail)),'Exact native source QName, position or role');
  }
  let headingChildren=[t(a.heading.text)];
  const chapeauBlocks:Block[]=[];
  function authoredDate(n:NativeNode|undefined,pos:number[],withTail:boolean): Extract<Atom,{kind:'date'}> {
    sourceNode(n,'date',pos,'date',withTail);
    need(n.children.length===0&&text(n.text,8192)&&n.text.trim()
      &&(withTail?text(n.tail,8192):n.tail===null),'Exact dated native source text and tail');
    const iso=n.attrs.date;
    need(token(iso,/^\d{4}-\d{2}-\d{2}$/,10)&&Number.isFinite(Date.parse(iso))
      &&new Date(iso).toISOString().slice(0,10)===iso,'Exact dated native calendar');
    return {kind:'date',iso,text:n.text};
  }
  if (dated) {
    const [head,chapeau]=operative.roots;
    sourceNode(head,'heading',[1],'');sourceNode(chapeau,'chapeau',[2],'class,style');
    need(hash(new TextEncoder().encode(JSON.stringify(head)))===a.sourceHeadingSha256
      &&head.children.length===1&&text(head.text,512)&&head.tail==='\n','Exact independent dated source heading');
    const headDate=authoredDate(head.children[0],[1,0],false);
    need(head.text+headDate.text===a.sourceLabel.heading,'Exact dated source heading literal');
    headingChildren=[t(a.sourceLabel.number.replace('\u202f',' ')+head.text),
      e('time',{datetime:headDate.iso},[t(headDate.text)])];
    need(chapeau.children.length===1&&text(chapeau.text,8192)&&chapeau.tail===null
      &&chapeau.attrs.class==='indent0'&&chapeau.attrs.style==='-uslm-lc:I11','Exact dated native chapeau');
    const leadDate=authoredDate(chapeau.children[0],[2,0],true);
    chapeauBlocks.push({kind:'chapeau',runs:[{kind:'text',text:chapeau.text},leadDate,
      {kind:'text',text:chapeau.children[0]!.tail!}]});
  }
  const blocks:Block[]=[...chapeauBlocks,...(dated?['1','2']:['a','b']).map<Block>((label,i)=>{
    const slot=(dated?3:2)+i, parent=operative.roots[dated?i+2:i], bookmark=a.bookmarks[i];
    sourceNode(parent,dated?'paragraph':'subsection',[slot],'class,id,identifier,style');
    need(keys(bookmark,'id,owner,slot')&&bookmark&&bookmark.id==='subsec-'+label
      &&JSON.stringify(bookmark.slot)===JSON.stringify([slot])&&bookmark.owner===parent.attrs.id
      &&token(bookmark.owner,uuid)&&!ids.has(bookmark.owner)&&parent.attrs.identifier===a.identifier+'/'+label
      &&parent.attrs.class===(dated?'indent1':'indent0')&&parent.attrs.style===(dated?'-uslm-lc:I12':'-uslm-lc:I11')
      &&parent.text===null&&parent.children.length===2,'Exact native bookmark owner or subsection placement');
    ids.add(bookmark.owner);
    const num=parent.children[0], body=parent.children[1];
    sourceNode(num,'num',[slot,0],'value');sourceNode(body,'content',[slot,1],'');
    need(num.children.length===0&&body.children.length===((inline||(dated&&i===1))?1:0)&&num.attrs.value===label&&num.text==='('+label+')'
      &&num.tail===null&&text(body.text,8192)&&body.text.trim()
      &&typeof parent.tail==='string'&&parent.tail.includes('\n')&&typeof body.tail==='string'&&body.tail.includes('\n'),
      'Exact native subsection label, content or retained tail');
    const content: Extract<Block,{kind:'native-content'}>={kind:'native-content',text:body.text,tail:body.tail};
    if (inline) {
      const role=roles?.[i], leaf=body.children[0];
      need(role==='date'||role==='ref','Exact independently pinned native inline roles');
      sourceNode(leaf,role,[slot,1,0],role==='date'?'date':'href',true);
      need(leaf.children.length===0&&text(leaf.text,8192)&&leaf.text.trim()&&text(leaf.tail,8192),'Exact native inline text and tail');
      const atom:Atom=role==='date'
        ? {kind:'date',iso:leaf.attrs.date??'',text:leaf.text}
        : {kind:'locator',locator:leaf.attrs.href??'',text:leaf.text};
      content.inline={atom,tail:leaf.tail};
    } else if (dated&&i===1) {
      const leaf=body.children[0];
      content.inline={atom:authoredDate(leaf,[slot,1,0],true),tail:leaf!.tail!};
    }
    return {kind:'provision',id:bookmark.owner,identifier:a.identifier+'/'+label,anchor:bookmark.id,
      marker:num.text,heading:null,children:[content],nativeTail:parent.tail};
  })];
  const content=[e('h1',{id:a.heading.id},headingChildren),...(dated?[t('\n')]:[]),...renderForestNodes(blocks,a.identifier,
    fixedIds,bookmarks,(runs,lane)=>{
      const atom=runs[0];
      if (dated&&lane==='operative'&&runs.length===3&&runs[0]?.kind==='text'&&runs[1]?.kind==='date'&&runs[2]?.kind==='text') {
        return [t(runs[0].text),e('time',{datetime:runs[1].iso},[t(runs[1].text)]),t(runs[2].text)];
      }
      need((inline||dated)&&lane==='operative'&&runs.length===1&&atom,'Unadmitted chapter native inline role');
      if (atom.kind==='date'&&token(atom.iso,/^\d{4}-\d{2}-\d{2}$/,10)
        &&Number.isFinite(Date.parse(atom.iso))&&new Date(atom.iso).toISOString().slice(0,10)===atom.iso) {
        return [e('time',{datetime:atom.iso},[t(atom.text)])];
      }
      if (inline&&atom.kind==='locator'&&token(atom.locator,/^\/us\/usc\/t[1-9][0-9]*\/s[1-9][0-9]*[a-z]?$/)) {
        return [e('span',{'data-source-locator':atom.locator},[t(atom.text)])];
      }
      throw Error('Unadmitted chapter native inline role');
    },true)];
  return {edition:a.edition,payload:{route:a.route,selected,content},creditId:a.creditId,candidateOnly:true,stageEligible:false,releaseEligible:false};
}

/** Opt-in legal + one historic publication Credit; Notes and staging remain separate. */
export function adaptIssuedChapterNativeDatedOwnerWithCredit(
  raw:Uint8Array, scopeRaw:Uint8Array, expectedScopeSha256:string, expectedCreditLaneSha256:string,
) {
  // Snapshot once so the validated DTO and the later editorial read are the same bytes.
  need(raw.length>0&&raw.length<=24*1024&&scopeRaw.length>0&&scopeRaw.length<=8192
    &&token(expectedCreditLaneSha256,validPin,64),'Independent native Credit lane pin');
  const dtoBytes=Uint8Array.from(raw),scopeBytes=Uint8Array.from(scopeRaw);
  const legal=adaptIssuedChapterNativeLegalForest(dtoBytes,scopeBytes,expectedScopeSha256);
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  const scope=JSON.parse(decoder.decode(scopeBytes)) as {schema:string;creditId:string};
  const dto=JSON.parse(decoder.decode(dtoBytes)) as {credit:{id:string;atoms:Array<{
    kind:unknown;text:unknown;date?:unknown;locator?:unknown;
  }>};owner:string};
  const credit=dto.credit;
  need(scope.schema==='usct.private-chapter-native-legal-forest-dated-numbered/v1'
    &&keys(credit,'atoms,id')&&credit.id===scope.creditId&&credit.id===legal.creditId
    &&Array.isArray(credit.atoms)&&credit.atoms.length===7,'Exact native single-publication Credit scope');
  const kinds=['text','inert-locator','text','date','text','inert-locator','text'];
  const atoms=credit.atoms.map<Atom>((atom,i)=>{
    need(atom&&atom.kind===kinds[i]&&text(atom.text,8192),'Exact native Credit atom order');
    if (atom.kind==='text'&&keys(atom,'kind,text')) return {kind:'text',text:atom.text};
    if (atom.kind==='inert-locator'&&keys(atom,'kind,locator,text')&&typeof atom.locator==='string')
      return {kind:'locator',locator:atom.locator,text:atom.text};
    if (atom.kind==='date'&&keys(atom,'date,kind,text')&&typeof atom.date==='string')
      return {kind:'date',iso:atom.date,text:atom.text};
    throw Error('Exact native Credit atom fields');
  });
  requireSingleDatedCredit(atoms,credit.id,dto.owner);
  const lane=renderSingleDatedCredit(credit.id,atoms);
  need(createHash('sha256').update(JSON.stringify(lane)).digest('hex')===expectedCreditLaneSha256,
    'Independent native Credit lane differs');
  return {...legal,payload:{...legal.payload,content:[...legal.payload.content,lane]}};
}
