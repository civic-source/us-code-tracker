/** Actual private aggregate CLI, invented only. No publisher XML or accepted release. */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, lstat, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect,it } from 'vitest';
import { loadAuditResume } from '../lib/source-audit-resume.js';

const H=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const XML='<uscDoc xmlns="http://xml.house.gov/schemas/uslm/1.0"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t18"><num>18</num><chapter identifier="/us/usc/t18/ch1"><num>1</num><section identifier="/us/usc/t18/s1"><num>1.</num><heading>Invented heading</heading><content>Invented body.</content></section></chapter></title></main></uscDoc>';
it('materializes an explicitly pinned aggregate directly to a retained member and preserves actual audit semantics',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-stream-member-cli-'));
  try{
    const input=join(root,'invented.xml'),archive=join(root,'invented.zip'),inventory=join(root,'inventory.json');
    await writeFile(input,XML);
    const crc=execFileSync('python3',['-B','-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x",compression=zipfile.ZIP_DEFLATED) as z:z.writestr("usc18.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',input,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);
    await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'18',releaseLabel:'PL 120-1',
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:H(zip),byteLength:zip.length},
      member:{name:'usc18.xml',sha256:H(XML),byteLength:Buffer.byteLength(XML)},
      listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},
      selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);
    execFileSync('git',['init','--quiet',repo]);
    execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','--quiet','-m','invented']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const s=await lstat(archive,{bigint:true}),stamp=[s.dev,s.ino,s.mode,s.uid,s.gid,s.nlink,s.size,s.mtimeNs,s.ctimeNs].map(String);
    const run=(name:string,extra:string[],scope:string[]=['--all','--title-producer'])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),
      '--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at','2026-12-24T00:00:00.000Z',
      '--output',join(root,name),...scope,...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const old=run('old',[]),fresh=run('stream',['--stream-archive-stamp',JSON.stringify(stamp)]);
    expect([0,1]).toContain(old.status);expect(fresh.status,fresh.stdout+fresh.stderr).toBe(old.status);
    const a=JSON.parse(await readFile(join(root,'old/audit-manifest.json'),'utf8')),b=JSON.parse(await readFile(join(root,'stream/audit-manifest.json'),'utf8'));
    expect(a.source).toEqual(b.source);expect(a.sourceInventory).toEqual(b.sourceInventory);
    expect(a.batches).toEqual(b.batches);expect(a.transport).toEqual(b.transport);
    const withoutStage=(row:Record<string,unknown>)=>{const copy={...row};delete copy.stagingKey;return copy;};
    expect(a.records.map(withoutStage)).toEqual(b.records.map(withoutStage));
    expect(a.records[0].candidateWitness.pass).toBe(true);
    expect(a.recipe.sourceTransportProfile).toBeUndefined();expect(b.recipe.sourceTransportProfile).toBe('selected-stream-file/v1');
    expect(a.recipe.sha256).not.toBe(b.recipe.sha256);
    expect(b).toMatchObject({publisherAcquisitionVerified:false,dataAccepted:false,buildCompleted:false,deploymentVerified:false});
    const retained=await lstat(join(root,'stream/input.xml'),{bigint:true});
    const receiptRaw=await readFile(join(root,'stream/input-materialization.json'));
    const receipt=JSON.parse(receiptRaw.toString('utf8'));
    expect(b.scope).toMatchObject({sourceTransportProfile:'selected-stream-file/v1',inputMaterializationReceiptSha256:H(receiptRaw)});
    expect(a.scope.sourceTransportProfile).toBeUndefined();expect(a.scope.inputMaterializationReceiptSha256).toBeUndefined();
    expect(Object.keys(b.recipe.files).sort()).toEqual([...Object.keys(a.recipe.files),'scripts/python/private_audit_member_materialize.py'].sort());
    for(const name of ['scripts/python/uslm_fidelity_deep_items.py','scripts/python/uslm_fidelity_operative_blanks.py','scripts/lib/source-audit-deep-items.ts','scripts/lib/source-audit-operative-blanks.ts','apps/web/src/lib/private-audit-literal-punctuation.ts'])expect(a.recipe.files[name]).toMatch(/^[a-f0-9]{64}$/);
    expect(retained.mode&0o777n).toBe(0o400n);expect(retained.nlink).toBe(1n);
    expect(receipt.archiveStamp).toEqual(stamp);
    expect(receipt.retained.stamp).toEqual([retained.dev,retained.ino,retained.mode,retained.uid,retained.gid,retained.nlink,retained.size,retained.mtimeNs,retained.ctimeNs].map(String));
    expect(receipt).toMatchObject({originalMemberEofVerified:true,outerCustodyVerified:true,retainedReadbackVerified:true,publisherAcquisitionVerified:false,releaseAuthority:false});
    // Exercise all three explicitly selected literal combinations in the real CLI.
    for(const [name,flags] of [['table',['--literal-candidate-tables']],['ordinary',['--literal-candidate-ordinary']],['both',['--literal-candidate-tables','--literal-candidate-ordinary']]] as const){
      const normal=run(name,[...flags]),stream=run(name+'-stream',[...flags,'--stream-archive-stamp',JSON.stringify(stamp)]);
      expect([0,1]).toContain(normal.status);expect(stream.status,stream.stdout+stream.stderr).toBe(normal.status);
      const left=JSON.parse(await readFile(join(root,name,'audit-manifest.json'),'utf8')),right=JSON.parse(await readFile(join(root,name+'-stream','audit-manifest.json'),'utf8'));
      expect(right.recipe.candidateTableTypography).toEqual(left.recipe.candidateTableTypography);
      expect(right.recipe.candidateOrdinaryTypography).toEqual(left.recipe.candidateOrdinaryTypography);
      expect(Boolean(right.recipe.candidateTableTypography)).toBe((name==='table'||name==='both'));
      expect(Boolean(right.recipe.candidateOrdinaryTypography)).toBe((name==='ordinary'||name==='both'));
      expect(right.scope.candidateTableTypography).toEqual(right.recipe.candidateTableTypography);expect(right.scope.candidateOrdinaryTypography).toEqual(right.recipe.candidateOrdinaryTypography);
      expect(right.records.map(withoutStage)).toEqual(left.records.map(withoutStage));expect(right.transport).toEqual(left.transport);
      expect(right.scope.inputMaterializationReceiptSha256).toBe(H(await readFile(join(root,name+'-stream','input-materialization.json'))));
    }
    // Refuse partial, missing title producer and any resume before output/source
    // materialization. Unknown resume profile is rejected even with a new pin.
    const streamFlag=['--stream-archive-stamp',JSON.stringify(stamp)];
    for(const [name,scope,extra] of [['partial',['--sections','1'],[]],['no-title-producer',['--all'],[]],['resume',['--all','--title-producer'],['--resume-from',join(root,'old'),'--resume-sha256','0'.repeat(64)]]] as [string,string[],string[]][]){
      expect(run(name,[...streamFlag,...extra],scope).status).toBe(2);
      expect(await readdir(root)).not.toContain(name);
    }
    const unknown=join(root,'unknown-profile');await mkdir(unknown);const unknownRaw=JSON.stringify({...a,recipe:{...a.recipe,sourceTransportProfile:'unknown/v9'}});
    await writeFile(join(unknown,'audit-manifest.json'),unknownRaw);
    await expect(loadAuditResume({directory:unknown,sha256:H(unknownRaw)})).rejects.toThrow('unknown materialization resume');
    const oldInventory=await readFile(inventory,'utf8');const v1=JSON.parse(oldInventory);delete v1.listing;delete v1.selection;
    v1.schemaVersion='usct.retained-source-inventory/v1';v1.archive.url='https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_usc18@120-1.zip';
    await writeFile(inventory,JSON.stringify(v1));expect(run('v1',streamFlag).status).toBe(2);expect(await readdir(root)).not.toContain('v1');await writeFile(inventory,oldInventory);
    const wrong=[...stamp];wrong[7]=(BigInt(wrong[7]!)+1n).toString();
    const held=run('wrong',['--stream-archive-stamp',JSON.stringify(wrong)]);
    expect(held.status).toBe(2);expect(await readdir(join(root,'wrong'))).toEqual([]);
    const bad=JSON.parse(await readFile(inventory,'utf8'));bad.member.sha256='0'.repeat(64);
    await writeFile(inventory,JSON.stringify(bad));
    const badMember=run('wrong-member',['--stream-archive-stamp',JSON.stringify(stamp)]);
    expect(badMember.status).toBe(2);expect(await readdir(join(root,'wrong-member'))).toEqual([]);
  }finally{await rm(root,{recursive:true,force:true});}
},600000);
