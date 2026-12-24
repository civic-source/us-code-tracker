import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect,it } from 'vitest';
import { findElements, generateSectionBody, parseUslmXml } from '@civic-source/transformer';
import { withSubsectionAnchors } from '../../apps/web/src/lib/anchored-entry.js';
import { generateReviewedOperativeBlankBody, operativeBlankPlan, type OperativeBlankScope } from '../lib/source-audit-operative-blanks.js';

const ownerIdentifier='/us/usc/t18/s31';
const publisherId='id00000000-0000-0000-0000-000000000001';
const plain='Signed ____name_ end.';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const xml=(content:string,notes='')=>'<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><section identifier="'+ownerIdentifier+'" id="'+publisherId+'"><num>31.</num><heading>Invented form</heading>'+content+notes+'</section></uscDoc>';
const direct=xml('<content>'+plain+'</content>');
function owner(source:string){
  const parsed=parseUslmXml(source);if(!parsed.ok)throw parsed.error;
  return findElements(findElements(parsed.value.root,'uscDoc')[0]!.children,'section')[0]!;
}
const scope:OperativeBlankScope={ownerIdentifier,publisherId,path:[2],textSha256:hash(plain),blankWidths:[4,1]};
async function render(body:string){
  const r=await withSubsectionAnchors({body,rendered:{html:''}});if(!r.ok)throw r.error;
  return r.value.rendered.html;
}
it('preserves both independently authored literal blank widths through actual Markdown/HTML',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'civic-invented-operative-blank-'));
  try{
    async function witness(name:string,html:string,expected:number){
      const x=join(dir,name+'.xml'),h=join(dir,name+'.html');
      // Independent invented legal source is literal original, never candidate or escaped XML.
      const raw='<section xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="'+ownerIdentifier+'" id="'+publisherId+'"><num>31.</num><heading>Invented form</heading><content>Signed ____name_ end.</content></section>';
      await writeFile(x,raw);await writeFile(h,html);
      const run=spawnSync('python3',['-B','scripts/python/uslm_fidelity.py','--xml',x,'--expected-source-sha256',hash(raw),'--section',ownerIdentifier,'--html',h,'--fragment'],{encoding:'utf8',timeout:10000,maxBuffer:64*1024});
      expect(run.status,run.stderr+run.stdout).toBe(expected);
      return JSON.parse(run.stdout);
    }
    const parsed=owner(direct),before=generateSectionBody(parsed.children);
    const oldHtml=await render(before);
    expect(oldHtml).toContain('Signed ___<em>name</em> end.');
    expect((await witness('default',oldHtml,1)).issues).toContainEqual(expect.objectContaining({reason:'text_mismatch',lane:'operative'}));
    const after=generateReviewedOperativeBlankBody(parsed,scope);
    expect(after).toBe(before.replace(plain,'Signed \\_\\_\\_\\_name\\_ end.'));
    const html=await render(after);
    expect(html).toContain(plain);expect(html).not.toContain('<em>name</em>');
    expect((await witness('literal',html,0)).accepted).toBe(true);
    const lost=html.replace(plain,'Signed ___name end.');
    expect(lost).not.toBe(html);
    expect((await witness('lost',lost,1)).accepted).toBe(false);
    expect(await render(generateSectionBody(parsed.children))).toBe(oldHtml);
  }finally{await rm(dir,{recursive:true,force:true});}
},30000);
it('holds wrong source atom, location, width and unsafe/non-operative shape without global escaping',()=>{
  const stale={...scope,textSha256:'0'.repeat(64)};
  for(const s of [stale,{...scope,publisherId:'id00000000-0000-0000-0000-000000000002'}, {...scope,path:[1]}, {...scope,blankWidths:[3,1]},{...scope,blankWidths:[1,4]},{...scope,blankWidths:[0]},{...scope,blankWidths:[65]},{...scope,blankWidths:Array(17).fill(1)},{...scope,blankWidths:Array(5).fill(64)}]){
    expect(()=>generateReviewedOperativeBlankBody(owner(direct),s)).toThrow();
  }
  const unsafe='Signed ____name_ [other].';
  expect(()=>generateReviewedOperativeBlankBody(owner(xml('<content>'+unsafe+'</content>')),{...scope,textSha256:hash(unsafe)})).toThrow();
  const moved=xml('<content>Different text.</content>','<notes><note>'+plain+'</note></notes>');
  expect(()=>generateReviewedOperativeBlankBody(owner(moved),{...scope,path:[3,0]})).toThrow();
  expect(()=>generateReviewedOperativeBlankBody(owner(xml('<content>'+plain+'</content><chapeau>'+plain+'</chapeau>')),scope)).toThrow();
  const nested=xml('<paragraph><num>(1)</num><content><p>'+plain+'</p></content></paragraph>');
  const body=generateReviewedOperativeBlankBody(owner(nested),{...scope,path:[2,1,0]});
  expect(body).toContain('Signed \\_\\_\\_\\_name\\_ end.');
  // Same text in the original operative body twice is intentionally held.
  const duplicate=xml('<content><p>'+plain+'</p><p>'+plain+'</p></content>');
  expect(()=>generateReviewedOperativeBlankBody(owner(duplicate),{...scope,path:[2,0]})).toThrow();
});

it('preserves independently authored singleton and multiple ordered run widths without guessing form structure',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'civic-invented-ordered-blanks-'));
  try{
    const examples=[
      {text:'Name _ end.',widths:[1],escaped:'Name \\_ end.'},
      {text:'Signed __name__ end.',widths:[2,2],escaped:'Signed \\_\\_name\\_\\_ end.'},
      {text:'Signed ___name_ end.',widths:[3,1],escaped:'Signed \\_\\_\\_name\\_ end.'},
      {text:'Signed ____name_ end.',widths:[4,1],escaped:'Signed \\_\\_\\_\\_name\\_ end.'},
    ];
    for(const [i,{text,widths,escaped}] of examples.entries()){
      // Authored source and ordered width expectations are independent of the candidate.
      const raw='<section xmlns="http://xml.house.gov/schemas/uslm/1.0" identifier="'+ownerIdentifier+'" id="'+publisherId+'"><num>31.</num><heading>Invented form</heading><content>'+text+'</content></section>';
      const full='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@119-162not155</docPublicationName></meta><main><title identifier="/us/usc/t18"><chapter identifier="/us/usc/t18/ch2">'+raw.replace(' xmlns="http://xml.house.gov/schemas/uslm/1.0"','')+'</chapter></title></main></uscDoc>';
      const member=join(dir,i+'-member.xml');
      await writeFile(member,full);
      const classifier=[
        'import sys,json; from pathlib import Path',
        'sys.path.insert(0,"scripts/python")',
        'from uslm_fidelity import prepare_source',
        'from uslm_fidelity_inventory import source_inventory',
        'from uslm_fidelity_operative_blanks import classify_operative_blanks',
        's=prepare_source(Path(sys.argv[1]),sys.argv[2]); i=source_inventory(s,"18","PL 119-162not155")',
        'print(json.dumps(classify_operative_blanks(s,i)[sys.argv[3]]))',
      ].join('\n');
      const observed=spawnSync('python3',['-B','-c',classifier,member,hash(full),ownerIdentifier],{encoding:'utf8',timeout:10000,maxBuffer:16*1024});
      expect(observed.status,observed.stderr).toBe(0);
      const independent=JSON.parse(observed.stdout) as {state:string;scope:OperativeBlankScope};
      expect(independent).toEqual({state:'eligible',scope:{...scope,textSha256:hash(text),blankWidths:widths}});
      const parsed=owner(xml('<content>'+text+'</content>'));
      const row=independent.scope;
      const before=generateSectionBody(parsed.children),after=generateReviewedOperativeBlankBody(parsed,row);
      expect(after).toBe(before.replace(text,escaped));
      const html=await render(after);
      expect(html).toContain(text);
      const x=join(dir,i+'.xml'),h=join(dir,i+'.html');
      await writeFile(x,raw);await writeFile(h,html);
      const run=spawnSync('python3',['-B','scripts/python/uslm_fidelity.py','--xml',x,'--expected-source-sha256',hash(raw),'--section',ownerIdentifier,'--html',h,'--fragment'],{encoding:'utf8',timeout:10000,maxBuffer:64*1024});
      expect(run.status,run.stderr+run.stdout).toBe(0);
      expect(JSON.parse(run.stdout).accepted).toBe(true);
      if(widths.length===2&&widths[0]!==widths[1])expect(()=>generateReviewedOperativeBlankBody(parsed,{...row,blankWidths:[...widths].reverse()})).toThrow();
    }
  }finally{await rm(dir,{recursive:true,force:true});}
},30000);

it('binds the exact independent operative blank plan to source edition and ordered selected owners',()=>{
  const second={...scope,ownerIdentifier:'/us/usc/t18/s32',publisherId:'id00000000-0000-0000-0000-000000000002'};
  const context={sourceSha:'a'.repeat(64),edition:'PL 119-162not155',owners:[ownerIdentifier,second.ownerIdentifier]};
  const base={schemaVersion:'usct.audit-operative-blank-plan/v1',sourceSha:context.sourceSha,edition:context.edition,rows:[scope,second]};
  const wire=(x:unknown)=>Buffer.from(JSON.stringify(x,null,2)+'\n');
  const pin=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
  const raw=wire(base);
  expect([...operativeBlankPlan(raw,pin(raw),context).keys()]).toEqual(context.owners);
  const mixed={...context,owners:[ownerIdentifier,'/us/usc/t18/s32A','/us/usc/t18/s34AB','/us/usc/t18/s0']};
  const selected=wire({...base,rows:[scope]});
  expect([...operativeBlankPlan(selected,pin(selected),mixed).keys()]).toEqual([ownerIdentifier]);
  for(const ownerIdentifier of mixed.owners.slice(1)){
    const invalid=wire({...base,rows:[{...scope,ownerIdentifier}]});
    expect(()=>operativeBlankPlan(invalid,pin(invalid),mixed)).toThrow();
  }
  expect(()=>operativeBlankPlan(raw,'b'.repeat(64),context)).toThrow();
  for(const bad of [{...base,edition:'PL 119-142'},{...base,sourceSha:'c'.repeat(64)},
    {...base,rows:[second,scope]},{...base,rows:[scope,scope]},
    {...base,rows:[scope,{...second,publisherId:scope.publisherId}]},
    {...base,rows:[{...scope,ownerIdentifier:'/us/usc/t18/s99'}]}]){
      const b=wire(bad);expect(()=>operativeBlankPlan(b,pin(b),context)).toThrow();
  }
  for(const bad of [{...context,owners:[]},{...context,owners:[ownerIdentifier,ownerIdentifier]},
    {...context,owners:[ownerIdentifier,"invalid"]},{...context,owners:[ownerIdentifier,"/us/usc/t19/s32"]},{...context,owners:Array.from({length:101},(_,i)=>`/us/usc/t18/s${i+31}`)},
    {...context,sourceSha:"invalid"},{...context,edition:"invalid"}]){
    const b=wire({...base,sourceSha:bad.sourceSha,edition:bad.edition});
    expect(()=>operativeBlankPlan(b,pin(b),bad)).toThrow();
  }
});
