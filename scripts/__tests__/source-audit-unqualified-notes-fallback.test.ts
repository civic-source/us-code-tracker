/** Real private two-window CLI with only invented native XML and Git. */
import { createHash } from 'node:crypto';
import { execFileSync,spawnSync } from 'node:child_process';
import { mkdtemp,mkdir,readFile,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { expect,it } from 'vitest';
import { parseUslmXml,findElements } from '@civic-source/transformer';
import { auditUnqualifiedNotesRole,projectUnqualifiedNotesTableLane } from '../lib/source-audit-unqualified-notes-table-lane.js';
import { loadAuditResume } from '../lib/source-audit-resume.js';
const H=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const id=(n:number)=>'id'+String(n).padStart(8,'0')+'-0000-0000-0000-000000000000';
const profile='source-owned-unqualified-notes-fallback/v1';
it('removes only an independently planned Notes-owned fallback and retains structural holds over two title windows',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-unqualified-notes-fallback-'));
  try{
    const U='http://xml.house.gov/schemas/uslm/1.0',X='http://www.w3.org/1999/xhtml';
    const table=(n:number,valid:boolean)=>`<table xmlns="${X}" class="HNR" id="${id(n*10+4)}" style="-uslm-lc:c2,L${valid?1:9},tp7,s10,xs94,tp7,s10,xs94" width="50%"><colgroup><col/><col/></colgroup><thead><tr><th colspan="2"><p>Invented comparison</p></th></tr><tr><th><p>Invented heading A</p></th><th><p>Invented heading B</p></th></tr></thead><tbody><tr><td><p>Invented cell A</p></td><td><p>Invented cell B</p></td></tr></tbody></table>`;
    const notes=(n:number,t:string)=>`<notes id="${id(n*10+2)}" type="uscNote"><note id="${id(n*10+3)}" topic="historicalAndRevision">${t}</note></notes>`;
    const sections=Array.from({length:101},(_,i)=>{const n=i+1;
      const extra=n===1||n===101?notes(n,table(n,false)):n===2?notes(n,table(n,true)):n===3?table(n,false):n===4?notes(n,'<p><quotedContent>'+table(n,false)+'</quotedContent></p>'):'';
      return `<section identifier="/us/usc/t5/s${n}" id="${id(n*10+1)}"><num>${n}.</num><heading>Invented heading</heading><content>Invented operative text.</content>${extra}</section>`;}).join('');
    const xml=`<uscDoc xmlns="${U}"><meta><docPublicationName>Online@120-1</docPublicationName></meta><main><title identifier="/us/usc/t5"><num>5</num><chapter identifier="/us/usc/t5/ch1"><num>1</num>${sections}</chapter></title></main></uscDoc>`;
    const source=join(root,'invented.xml'),archive=join(root,'invented.zip'),inventory=join(root,'inventory.json');
    await writeFile(source,xml);
    const crc=execFileSync('python3',['-B','-c','import sys,zipfile,zlib\nb=open(sys.argv[1],"rb").read()\nwith zipfile.ZipFile(sys.argv[2],"x",compression=zipfile.ZIP_DEFLATED) as z:z.writestr("usc05.xml",b);z.writestr("usc54.xml",b"invented control")\nprint(f"{zlib.crc32(b):08x}")',source,archive],{encoding:'utf8'}).trim();
    const zip=await readFile(archive);await writeFile(inventory,JSON.stringify({schemaVersion:'usct.retained-source-inventory/v2',title:'5',releaseLabel:'PL 120-1',
      archive:{url:'https://uscode.house.gov/download/releasepoints/us/pl/120/1/xml_uscAll@120-1.zip',sha256:H(zip),byteLength:zip.length},member:{name:'usc05.xml',sha256:H(xml),byteLength:Buffer.byteLength(xml)},listing:{url:'https://uscode.house.gov/download.html',sha256:H('invented listing'),byteLength:16},selection:{archiveEntries:2,memberCrc32:crc}}));
    const repo=join(root,'data');await mkdir(repo);execFileSync('git',['init','--quiet',repo]);
    const accepted=join(repo,'statutes/title-5/chapter-1');await mkdir(accepted,{recursive:true});
    await writeFile(join(accepted,'section-1.md'),'---\ncurrent_through: PL 120-1\n---\n# 1. Invented heading\n\nInvented operative text.\n');
    execFileSync('git',['-C',repo,'add','.']);execFileSync('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','invented']);
    const ref=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const run=(name:string,extra:string[])=>spawnSync(process.execPath,['--import','tsx',resolve('scripts/audit-source-correction.ts'),'--inventory',inventory,'--archive',archive,'--data-repo',repo,'--accepted-ref',ref,'--generated-at','2026-12-24T00:00:00.000Z','--output',join(root,name),'--all','--title-producer','--literal-candidate-tables','--literal-candidate-ordinary',...extra],{encoding:'utf8',timeout:120000,maxBuffer:2*1024**2});
    const red=run('old',[]),green=run('new',['--unqualified-notes-fallback']);expect(red.status,red.stderr).toBe(1);expect(green.status,green.stderr).toBe(1);
    const old=JSON.parse(await readFile(join(root,'old/audit-manifest.json'),'utf8')),next=JSON.parse(await readFile(join(root,'new/audit-manifest.json'),'utf8'));
    expect(old.records).toHaveLength(101);expect(next.records).toHaveLength(101);
    expect(old.recipe.unqualifiedNotesFallbackProfile).toBeUndefined();expect(next.recipe.unqualifiedNotesFallbackProfile).toBe(profile);expect(next.scope.unqualifiedNotesFallbackProfile).toBe(profile);
    expect(next.sourceInventory.records.filter((r:{unqualifiedNotesTableRole?:unknown})=>r.unqualifiedNotesTableRole).map((r:{section:string})=>r.section)).toEqual(['1','101']);
    expect(next.batches).toHaveLength(2);
    const role=next.sourceInventory.records[0].unqualifiedNotesTableRole;
    expect(()=>auditUnqualifiedNotesRole({...role,path:[...role.path.slice(0,2),1]},role.ownerIdentifier)).toThrow();
    function ownerFrom(text:string){
      const parsed=parseUslmXml(text);if(!parsed.ok)throw parsed.error;
      const doc=findElements(parsed.value.root,'uscDoc');expect(doc).toHaveLength(1);
      const main=findElements(doc[0]!.children,'main');expect(main).toHaveLength(1);
      const titles=findElements(main[0]!.children,'title').filter(e=>e.attrs['@_identifier']==='/us/usc/t5');expect(titles).toHaveLength(1);
      const chapters=findElements(titles[0]!.children,'chapter').filter(e=>e.attrs['@_identifier']==='/us/usc/t5/ch1');expect(chapters).toHaveLength(1);
      const owners=findElements(chapters[0]!.children,'section').filter(e=>e.attrs['@_identifier']===role.ownerIdentifier);expect(owners).toHaveLength(1);
      expect(owners[0]!.attrs['@_id']).toBe(role.publisherId);return owners[0]!;
    }
    expect(()=>projectUnqualifiedNotesTableLane(ownerFrom(xml),role)).not.toThrow();
    // findElements returns copied attributes, so inject actual parser input
    // on the independently selected wrapper/note, not the returned attr copy.
    const wrapperOpen='<notes id="'+id(12)+'" type="uscNote">';
    const noteOpen='<note id="'+id(13)+'" topic="historicalAndRevision">';
    expect(xml.split(wrapperOpen)).toHaveLength(2);expect(xml.split(noteOpen)).toHaveLength(2);
    const badWrapper=ownerFrom(xml.replace(wrapperOpen,wrapperOpen.slice(0,-1)+' class="invented">'));
    const badNote=ownerFrom(xml.replace(noteOpen,noteOpen.slice(0,-1)+' class="invented">'));
    expect(()=>projectUnqualifiedNotesTableLane(badWrapper,role)).toThrow();
    expect(()=>projectUnqualifiedNotesTableLane(badNote,role)).toThrow();
    // Coherently re-pin stripped top-level/file markers; the independent inventory role alone must refuse.
    const stripped=structuredClone(next);delete stripped.recipe.unqualifiedNotesFallbackProfile;delete stripped.scope.unqualifiedNotesFallbackProfile;
    for(const r of stripped.records){delete r.unqualifiedNotesTableRole;delete r.candidateUnqualifiedNotesFallbackProjection;}
    for(const batch of stripped.batches){delete batch.candidate.unqualifiedNotesFallbackProfile;for(const file of batch.candidate.files)delete file.unqualifiedNotesFallbackProjection;}
    const stale=join(root,'stripped');await mkdir(stale,{mode:0o700});const staleRaw=JSON.stringify(stripped,null,2)+'\n';await writeFile(join(stale,'audit-manifest.json'),staleRaw,{mode:0o400});
    await expect(loadAuditResume({directory:stale,sha256:H(staleRaw)})).rejects.toThrow('Unqualified Notes fallback report is not resumable');
    type Row={section:string;candidateWitness:{issues:Array<{reason:string}>};candidatePass:boolean;candidateUnqualifiedNotesFallbackProjection?:unknown;storedSha256:string|null;candidateSha256:string};
    const row=(report:{records:Row[]},n:number)=>report.records.find(r=>r.section===String(n))!;
    for(const n of [1,101]){
      const a=row(old,n),b=row(next,n);
      expect(a.candidateWitness.issues.map((x:{reason:string})=>x.reason)).toContain('text_mismatch');
      expect(b.candidateWitness.issues.map((x:{reason:string})=>x.reason)).toEqual(['table_or_footnote_structure_not_qualified']);
      expect(b.candidatePass).toBe(false);expect(b.candidateUnqualifiedNotesFallbackProjection).toMatchObject({profile,independentStructureQualified:false});
      expect(a.storedSha256).toBe(b.storedSha256);
    }
    for(const n of [2,3,4,5,100]){
      const a=row(old,n),b=row(next,n);
      expect(b.candidateUnqualifiedNotesFallbackProjection).toBeUndefined();expect(a.candidateSha256).toBe(b.candidateSha256);expect(a.candidateWitness).toEqual(b.candidateWitness);
    }
    expect(next.sourceInventory.records[1].notesTables).toBeDefined();
    expect(run('mixed',['--unqualified-notes-fallback','--literal-source-brackets']).status).toBe(2);
    expect(run('sharded',['--unqualified-notes-fallback','--sharded-report']).status).toBe(2);
    expect(run('parse-once',['--unqualified-notes-fallback','--parse-once-title-witness']).status).toBe(2);
    const oldManifest=await readFile(join(root,'old/audit-manifest.json'));
    expect(run('resume',['--unqualified-notes-fallback','--resume-from',join(root,'old'),'--resume-sha256',H(oldManifest)]).status).toBe(2);
    for(const name of ['mixed','sharded','parse-once','resume'])expect(await readdir(root)).not.toContain(name);
  }finally{await rm(root,{recursive:true,force:true});}
},280000);
