import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeDetachedOwner } from '../../packages/transformer/src/owned-owner-frame.js';

const sha = value => createHash('sha256').update(value).digest('hex');
const memberSha256 = '38c65900c645205dbb2ba10fdc11081235f05b5d846cbee18bf77dd068661879';
const owner = 'id4a9c85f9-ea6e-11f1-bf7e-9a3f52dcd5af';
const frameSha256 = 'e007ca2263805dc35c3313bb9a845c16395367287d78672bc2d10dbef107f767';
// Public witness only: current OLRC PL119-162 except 119-155, usc42.xml.
// The maintained capture used full cohort ordinal 3 (native child slot 5).
// Exact independent structure below is not a release or route grant.
const t=x=>Object.keys(x).find(k=>k!==':@');
const keys=(x,...ks)=>assert.deepEqual(Object.keys(x).sort(),ks.sort());
const items=a=>a.filter(c=>!(t(c)==='#text'&&/^[ \t\r\n]*$/.test(c['#text'])));
const val=x=>{keys(x,'#text');assert(typeof x['#text']==='string'&&x['#text'].length);return x['#text'];};
const text=x=>({text:x});
const e=(tag,attrs,children)=>({tag,attrs,children});
const attrs=x=>({...x[':@']});
const structural=(x,n,k)=>{keys(x,n,':@'); assert.deepEqual(attrs(x),k);return x[n];};
function atom(x,locKind){
  const tag=t(x);
  if(tag==='#text')return {kind:'text',text:val(x)};
  const [content]=x[tag];assert.equal(x[tag].length,1);
  if(tag==='ref'){
    keys(attrs(x),'@_href'); const locator=x[':@']['@_href'];
    assert.match(locator,/^\/us\/(?:usc\/t[1-9]\d*\/s[1-9]\d*|pl\/[1-9]\d*\/[1-9]\d*(?:\/[A-Za-z0-9]+)*|stat\/[1-9]\d*\/[1-9]\d*|act\/\d{4}-\d{2}-\d{2}\/ch[1-9]\d*(?:\/s[1-9]\d*)?)$/);
    return {kind:locKind,locator,text:val(content)};
  }
  assert.equal(tag,'date');keys(attrs(x),'@_date');
  const date=x[':@']['@_date'];assert.match(date,/^\d{4}-\d{2}-\d{2}$/);assert.equal(new Date(date).toISOString().slice(0,10),date);
  return {kind:'date',...(locKind==='locator'?{iso:date}:{date}),text:val(content)};
}
function decode(raw, ref){
  const tree=decodeDetachedOwner(raw,{batchOrdinal:3,ancestors:ref.ancestors});
  assert.deepEqual({...tree.attrs},{'@_id':ref.owner,'@_identifier':ref.identifier,'@_style':'-uslm-lc:I80'});
  const all=items(tree.children);assert.deepEqual(all.map(t),['num','heading','content','sourceCredit','notes']);
  const [num,heading,body,credit,notes]=all;
  const noteWrap=notes[':@']['@_id'];
  const notesKids=items(structural(notes,'notes',{'@_id':noteWrap,'@_type':'uscNote'}));
  const parsed=notesKids.map(no=>{
    assert.equal(t(no),'note');
    const a=attrs(no), strong=a['@_role']==='crossHeading';
    keys(a,'@_id','@_style','@_topic',...(strong?['@_role']:[]));
    assert.match(a['@_style'],/^-uslm-lc:I(?:74|76)$/);
    const [h,...ps]=items(no.note);
    const hKids=structural(h,'heading',{'@_class':strong?'centered':'centered smallCaps'});
    assert.equal(hKids.length,1);
    const b=strong?structural(hKids[0],'b',{}):hKids;
    assert.equal(b.length,1);
    if(strong)assert.equal(ps.length,0);else assert(ps.length>0);
    return {id:a['@_id'],topic:a['@_topic'],publisherRole:a['@_role']??null,
      heading:{level:strong?3:4,text:val(b[0]),strong},
      paragraphs:strong?null:ps.map(p=>structural(p,'p',{'@_class':'indent0','@_style':'-uslm-lc:I21'}).map(x=>atom(x,'locator')))};
  });
  const bodyChildren=items(structural(body,'content',{}));
  const bodyP=bodyChildren.map(p=>structural(p,'p',{'@_class':'indent0','@_style':'-uslm-lc:I11'}).map(x=>atom(x,'locator')));
  const operative={num:val(structural(num,'num',{'@_value':'1983'})[0]),heading:val(structural(heading,'heading',{})[0]),paragraphs:bodyP};
  const creditId=credit[':@']['@_id'];
  return {operative,credit:{id:creditId,atoms:structural(credit,'sourceCredit',{'@_id':creditId}).map(x=>atom(x,'inert-locator'))},notes:{wrapper:noteWrap,notes:parsed}};
}
function verify(raw, ref){const decoded=decode(raw, ref);assert.deepEqual(decoded,{operative:ref.operative,credit:ref.credit,notes:ref.notes});return decoded;}

export function prepareTitle42ReaderFixture(raw, expectedRaw) {
  assert.equal(sha(raw), frameSha256);
  assert.equal(sha(expectedRaw), '636b4acaa2138dd2882d829a70acad06a64e66892a1e2f5a8437706ea3f0eac8');
  const ref = JSON.parse(expectedRaw);
  assert.equal(ref.owner, owner);
  assert.deepEqual(ref.ancestors.map(a => a.slice(0,2)), [
    ['title','/us/usc/t42'], ['chapter','/us/usc/t42/ch21'], ['subchapter','/us/usc/t42/ch21/schI'],
  ]);
  const data = verify(raw, ref);
  for (const [old, next] of [
    ['1979-12-29','1979-12-28'], ['/us/usc/t8/s43','/us/usc/t8/s44'],
    ['/us/pl/104/317/tIII/s309/c','/us/pl/104/317/tIII/s309/d'], ['"codification"','"miscellaneous"'],
  ]) {
    assert(raw.includes(old));
    // Exercise the independent semantic comparison, not just the outer frame digest.
    assert.throws(() => verify(raw.replace(old, next), ref));
  }
  const htmlAtoms=aa=>aa.map(a=>a.kind==='text'?text(a.text):a.kind==='date'?e('time',{datetime:a.date??a.iso},[text(a.text)]):e('span',{'data-source-locator':a.locator},[text(a.text)]));
  function content(d){
   const lane=(role,c,a={})=>e('div',{'data-editorial-lane':role,'data-pagefind-ignore':'all',...a},[c]);
   return [e('h1',{},[text('42 U.S.C. § 1983 —'),text(d.operative.heading)]),
     ...d.operative.paragraphs.map(p=>e('p',{class:'operative'},htmlAtoms(p))),
     lane('credit',e('section',{'aria-label':'Source Credit'},[e('h3',{},[text('Source Credit')]),e('p',{class:'source-credit'},htmlAtoms(d.credit.atoms))]),{id:d.credit.id}),
     lane('notes',e('section',{'aria-label':'Editorial Notes',id:d.notes.wrapper},d.notes.notes.map(no=>{
       const h=text(no.heading.text);
       return e('div',{id:no.id,'data-note-topic':no.topic,...(no.publisherRole?{'data-note-role':no.publisherRole}:{})},[e('h'+no.heading.level,{},[no.heading.strong?e('strong',{},[h]):h]),...(no.paragraphs??[]).map(p=>e('p',{},htmlAtoms(p)))]);
     })))];
  }
  const route='statute/title-42/chapter-21/section-1983/', edition='pl-119-162not155', base='/us-code-tracker/';
  assert.equal(ref.identifier,'/us/usc/t42/s1983');
  const selected={role:'statute',owner:ref.owner,identifier:ref.identifier,memberSha256:memberSha256,label:ref.operative.heading.trim()};
  const input={approvedRoutes:{[route]:{...selected,externalHrefs:[]}},base,content:content(data),edition,route,selected};
  const contentSha256=sha(JSON.stringify(content(ref)));
  assert.equal(contentSha256,sha(JSON.stringify(input.content)));
  const policy={profile:'private-single-owner-v1',contentSha256,edition,identifier:ref.identifier,memberSha256:memberSha256,notesPosition:3,notesWrapper:ref.notes.wrapper,owner:ref.owner,route};
  const grant={edition,identifier:ref.identifier,memberSha256:memberSha256,owner:ref.owner,position:3,route,wrapper:ref.notes.wrapper};
  return { input, policy, grant };
}
