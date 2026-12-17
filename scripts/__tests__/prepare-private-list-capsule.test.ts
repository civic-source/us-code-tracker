import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { adaptIssuedForests, adaptIssuedLegalForest } from '../../packages/transformer/src/candidate-private-list-forest.ts';

const id=(n:string)=>'id0000000'+n+'-0000-0000-0000-000000000000';
const t=(value:string)=>({kind:'text',text:value});
const position={owner:id('1'),identifier:'/us/usc/t17/s1',
  route:'statute/title-17/chapter-7/section-1/',
  ancestors:[['title','/us/usc/t17',id('2')],['chapter','/us/usc/t17/ch7',id('3')]]};
const fixedForest=[{owner:position.owner,identifier:position.identifier,ancestors:position.ancestors,
  number:'§ 1. ',heading:'Example provision',creditId:id('4'),
  credit:[t('('),{kind:'locator',locator:'/us/pl/117/1',text:'Pub. L. 117–1'},t(', '),
    {kind:'date',iso:'2021-01-01',text:'Jan. 1, 2021'},t(', '),{kind:'locator',locator:'/us/stat/135/1',text:'135 Stat. 1'},t('.)')],
  blocks:[{kind:'provision',id:id('5'),identifier:position.identifier+'/a',anchor:'subsec-a',marker:'(a)',
    heading:[t(' '),{kind:'smallcaps',text:'Publisher heading'},t('.—')],
    children:[{kind:'paragraph',runs:[t('Exact original words.')]}]}]}];
const raw=Buffer.from(JSON.stringify(fixedForest));
const sha=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
const memberSha256='a'.repeat(64);
const proof={memberSha256,modelSha256:sha(raw),positions:[position as Parameters<typeof adaptIssuedForests>[1]['positions'][number]]};

test('authenticated issued forest preflights real capsule and does not broaden publication', () => {
  const d=mkdtempSync(join(tmpdir(),'private-numbered-list-'));
  try{
    const forest=join(d,'forest.json'),context=join(d,'context.json');
    writeFileSync(forest,raw);
    const c={edition:'pl-119-154',memberSha256,modelSha256:proof.modelSha256,partition:'private-test',
      positions:proof.positions,schema:'usct.private-numbered-list-context/v1'};
    const run=(v:Record<string,unknown>,expectEdition='pl-119-154')=>{
      const bytes=Buffer.from(JSON.stringify(v));
      writeFileSync(context,bytes);
      return spawnSync(process.execPath,[fileURLToPath(new URL('../prepare-private-list-capsule.mjs',import.meta.url)),
        forest,context,sha(bytes),expectEdition],{encoding:'utf8',timeout:12000});
    };
    const ok=run(c);
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);
    const capsule=JSON.parse(ok.stdout);
    expect(capsule.releaseEligible).toBe(false);
    const record=capsule.bodies[position.route];
    expect(record.edition).toBe(c.edition);
    expect(record.content[1].children[0].attrs).toEqual({id:'subsec-a'});
    expect(record.content[1].children[0].children[2]).toEqual({tag:'span',attrs:{class:'publisher-inline-heading'},
      children:[{text:'Publisher heading'}]});
    expect(record.content[1].children[0].children[3]).toEqual({text:'.—'});
    expect(record.content[2].attrs['data-pagefind-ignore']).toBe('all');
    expect(ok.stdout).not.toMatch(/data-pagefind-body|https:|accepted-release/);
    for(const malformed of [{edition:'pl-119-142'},{edition:['pl-119-154']},{memberSha256:[memberSha256]},
      {positions:[{...position,route:[position.route]}]}]){
      const wrong=run({...c,...malformed});
      expect(wrong.status).toBe(1);
      expect(wrong.stdout).toBe('');
    }
    const first=fixedForest[0]!;
    const firstBlock=first.blocks[0]!;
    for (const [replacement, reason] of [
      [{...first,blocks:[firstBlock,{...firstBlock,id:id('6')}]},'Duplicate source bookmark'],
      [{...first,heading:'a'.repeat(238)},'Candidate H1 label limit'],
    ] as const) {
      const bytes=Buffer.from(JSON.stringify([replacement]));
      writeFileSync(forest,bytes);
      const wrong=run({...c,modelSha256:sha(bytes)});
      expect(wrong.status).toBe(1);
      expect(wrong.stderr).toContain(reason);
      expect(wrong.stdout).toBe('');
    }
    writeFileSync(forest,raw);
    const wrongExpected=run(c,'pl-119-142');
    expect(wrongExpected.status).toBe(1);
    expect(wrongExpected.stdout).toBe('');
    for(const changed of [{...proof,memberSha256:new String(memberSha256)},
      {...proof,positions:[{...position,route:new String(position.route)}]}]){
      expect(()=>adaptIssuedForests(raw,changed as unknown as typeof proof)).toThrow();
    }
  }finally{rmSync(d,{recursive:true,force:true});}
},30000);

test('sealed legal-only projection cannot accidentally emulate the full prior single-Credit output',()=>{
  const a=adaptIssuedLegalForest(raw,proof);
  const old=adaptIssuedForests(raw,proof)[0]!;
  expect(a.payload).toEqual({...old,content:old.content.slice(0,-1)});
  expect(a.creditId).toBe(fixedForest[0]!.creditId);
  expect(JSON.stringify(a.payload)).not.toMatch(/source-credit|data-editorial-lane|1998|data-pagefind-body/);
  const validFixture=structuredClone(fixedForest);
  const c=validFixture[0]!.credit;
  validFixture[0]!.credit=[...c.slice(0,-1),t('; '),...c.slice(1)];
  const two=Buffer.from(JSON.stringify(validFixture));
  expect(()=>adaptIssuedForests(two,{...proof,modelSha256:sha(two)})).toThrow(/Exact dated Source Credit profile/);
  const separate=adaptIssuedLegalForest(two,{...proof,modelSha256:sha(two)});
  expect(separate).toEqual(a);
  expect(()=>adaptIssuedLegalForest(two,proof)).toThrow(/Independently issued forest pin/);
});

test('dry capsule staging copies the native serializer in the exact app source roster', () => {
  const fixture = String.raw`
import runpy, sys, tempfile
from pathlib import Path
entry=Path(sys.argv[1])
capsule=runpy.run_path(str(entry))
app=entry.parents[1]/"apps/web"
payload=b'{"releaseEligible":false}'
child="src/components/candidate/ContentNodes.astro"
shared={
    "src/components/ReaderStatuteBody.astro",
    "src/components/candidate/PrivateOwnerLayout.astro",
    child,
}
mode_browse="src/components/candidate/PrivateBrowseLayout.astro"
statute_route="src/pages/statute/[...slug].astro"
browse_route="src/pages/browse/[...slug].astro"
for chapter in (False, True):
    with tempfile.TemporaryDirectory(prefix="capsule-component-roster-") as temp:
        stage=Path(temp)
        capsule["paths_for"](stage,payload,chapter=chapter)
        copied=shared | ({mode_browse} if chapter else set())
        paths=copied | {"package.json","astro.config.mjs","src/inputs/capsule.json",statute_route}
        if chapter:
            paths.add(browse_route)
        files={p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file()}
        if child not in files:
            raise ValueError("missing staged ContentNodes child")
        if files != paths:
            raise ValueError("unexpected dry capsule source roster: "+repr(sorted(files ^ paths)))
        for path in copied:
            if (stage/path).read_bytes() != (app/path).read_bytes():
                raise ValueError("altered protected staged component: "+path)
        if (stage/"src/inputs/capsule.json").read_bytes()!=payload:
            raise ValueError("staging changed private capsule bytes")
        if (stage/"astro.config.mjs").read_text()!=capsule["CONFIG"]:
            raise ValueError("staging changed private capsule config")
        if (stage/statute_route).read_bytes()!=(entry.parent/"private-reader-capsule-route.astro").read_bytes():
            raise ValueError("staging changed statute route")
        if chapter and (stage/browse_route).read_bytes()!=(entry.parent/"private-reader-capsule-browse-route.astro").read_bytes():
            raise ValueError("staging changed browse route")
`;
  const run = spawnSync('python3', ['-I', '-B', '-c', fixture,
    fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url))],
  { encoding: 'utf8', timeout: 5000 });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toBe('');
  expect(run.stderr).toBe('');
});
