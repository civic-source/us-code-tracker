import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {decodeDetachedOwner} from '../../packages/transformer/src/owned-owner-frame.js';
import {projectOrderedEditorialReferencesNotesChildren as projectNotes} from '../../packages/transformer/src/candidate-typed-notes.js';

const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(keys, obj)=>assert.deepEqual(Object.keys(obj).sort(),[...keys].sort());
const take=(nodes,name)=>{
  const possible=nodes.filter(n=>Object.hasOwn(n,name));
  assert.equal(possible.length,1,name);
  const v=possible[0];
  return {children:v[name],attrs:v[':@']??{}};
};
const textAtom=({['#text']:text,...rest})=>{
  assert.equal(typeof text,'string');
  exact([],rest);
  return {text};
};
const atoms=(nodes)=>nodes.map(n=>{
  if(Object.hasOwn(n,'#text'))return textAtom(n);
  if(Object.hasOwn(n,'ref')){
    exact(['ref',':@'],n);
    exact(['@_href'],n[':@']);
    const locator=n[':@']['@_href'];
    assert.match(locator,/^\/us\/(?:usc\/t[1-9]\d*\/s[1-9]\d*|pl\/[1-9]\d*\/[1-9]\d*\/s[1-9]\d*|stat\/[1-9]\d*\/[1-9]\d*)$/);
    assert.equal(n.ref.length,1);
    return e('span',{'data-source-locator':locator},[textAtom(n.ref[0])]);
  }
  exact(['date',':@'],n);
  exact(['@_date'],n[':@']);
  const iso=n[':@']['@_date'];
  assert.match(iso,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(iso).toISOString().slice(0,10),iso);
  assert.equal(n.date.length,1);
  return e('time',{datetime:iso},[textAtom(n.date[0])]);
});
const e=(tag,attrs,children)=>({tag,attrs,children});
// This helper is used only by a fixture test, not the admission or Pages paths.
export function prepareTitle13ReaderFixture(raw) {
  assert.equal(Buffer.byteLength(raw),5432);
  assert.equal(sha(raw),'5b9fbba40021e01d392365344188a5e82d7d312bf482a2530384a7abbc5faa5f');
  const ancestor=[
    ['title','/us/usc/t13','idbcf76bcc-76cd-11f0-842a-a3c49cc8bf0c'],
    ['chapter','/us/usc/t13/ch1','idbcf9b5cc-76cd-11f0-842a-a3c49cc8bf0c'],
    ['subchapter','/us/usc/t13/ch1/schII','idbd00e14b-76cd-11f0-842a-a3c49cc8bf0c'],
  ];
  const tree=decodeDetachedOwner(raw,{batchOrdinal:5,ancestors:ancestor});
  const owner='idbd03528d-76cd-11f0-842a-a3c49cc8bf0c',identifier='/us/usc/t13/s26';
  assert.deepEqual({...tree.attrs},{'@_id':owner,'@_identifier':identifier,'@_style':'-uslm-lc:I80'});
  const label=take(tree.children,'heading').children;
  assert.deepEqual(label,[{'#text':' Transportation by contract'}]);
  const body=take(take(tree.children,'content').children,'p');
  assert.deepEqual({...body.attrs},{'@_class':'indent0','@_style':'-uslm-lc:I11'});
  const credit=take(tree.children,'sourceCredit');
  exact(['@_id'],credit.attrs);
  const notes=projectNotes(tree.children);
  assert.equal(sha(JSON.stringify(notes)),'6de8a112ba5991e84a9c0ab27400fa89b112112ced75f2b4d4be9791ace85830');
  const lane=(role,child,attrs={})=>e('div',{'data-editorial-lane':role,'data-pagefind-ignore':'all',...attrs},[child]);
  const noteAtom=a=>a.kind==='text'?{text:a.text}:a.kind==='date'?e('time',{datetime:a.iso},[{text:a.text}]):
    (assert.equal(a.kind,'locator'),e('span',{'data-source-locator':a.locator},[{text:a.text}]));
  const creditContent=e('section',{'aria-label':'Source Credit'},[
    e('h3',{},[{text:'Source Credit'}]),e('p',{class:'source-credit'},atoms(credit.children))
  ]);
  const notesContent=e('section',{'aria-label':'Editorial Notes',id:notes.wrapper},notes.notes.flatMap(note=>{
    const title={text:note.heading.text};
    const h=e('h'+note.heading.level,{},[note.heading.strong?e('strong',{},[title]):title]);
    return note.paragraph === null ? [h] : [h,e('p',{},note.paragraph.map(noteAtom))];
  }));
  const title=e('h1',{},[{text:'13 U.S.C. § 26 —'},textAtom(label[0])]);
  const content=[title,e('p',{class:'operative'},atoms(body.children)),lane('credit',creditContent,{id:credit.attrs['@_id']}),lane('notes',notesContent)];
  const base='/us-code-tracker/',edition='pl-119-162not155',route='statute/title-13/chapter-1/section-26/';
  const memberSha256='e2de1ca723cdce21c987f64d128cddcd3c56ab5f496c46c99f2d6989402c2dd2';
  const selected={role:'statute',owner,identifier,memberSha256,label:'Transportation by contract'};
  const input={approvedRoutes:{[route]:{...selected,externalHrefs:[]}},base,content,edition,route,selected};
  const policy={profile:'private-single-owner-v1',contentSha256:sha(JSON.stringify(content)),edition,identifier,memberSha256,notesPosition:3,notesWrapper:notes.wrapper,owner,route};
  const grant={edition,identifier,memberSha256,owner,position:3,route,wrapper:notes.wrapper};
  return {input,policy,grant,tree};
}
