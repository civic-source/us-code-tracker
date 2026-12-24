import {describe,expect,it,vi} from 'vitest';
import {Buffer} from 'node:buffer';
import {mkdtemp,mkdir,writeFile,rename,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {confirmActualOwnerPython,readHeldCompactOwnerFile,verifyActualPythonStamp} from '../lib/source-audit-compact-owner-physical-gate.js';
import {main} from '../audit-compact-title-actual.js';

describe('fixed compact owner Node entry, portable no-source controls',()=>{
 it('refuses unissued genuine mode before importing or opening actual source',async()=>{
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{
   expect(await main([])).toBe(2);
   expect(await main(['/invented-not-a-stage/owner-approval.json','0'.repeat(64)])).toBe(2);
   expect(error).toHaveBeenCalledWith('Private actual compact admission unissued');
   expect(await main(['/invented-not-a-stage/owner-approval.json','0'.repeat(64),'0'.repeat(64)])).toBe(2);
   expect(error).toHaveBeenCalledWith('Private actual compact admission held');
  }finally{error.mockRestore();}
 });
 it('refuses non-invented or malformed gate without selecting local runtime',async()=>{
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try{
   expect(await main(['--invented-owner-gate','/outside/stage','0'.repeat(64),'1','0'.repeat(64)])).toBe(31);
   expect(await main(['--invented-owner-gate'])).toBe(31);
   expect(error).toHaveBeenCalledWith('Private compact owner gate held');
  }finally{error.mockRestore();}
 });
 it('checks only the fixed independently pinned owner-compatible interpreter metadata',async()=>{
  const root=await mkdtemp(join(tmpdir(),'invented-owner-python-'));
  try{
   const path=join(root,'python/bin/python3');await mkdir(join(root,'python/bin'),{recursive:true});
   const raw=Buffer.from('invented—not executable code'),pin={byteLength:raw.length,sha256:createHash('sha256').update(raw).digest('hex')};
   await writeFile(path,raw,{flag:'wx',mode:0o500});
   const held=await readHeldCompactOwnerFile(path,8192);
   expect((await confirmActualOwnerPython(root,path,pin,held.fileStamp)).raw).toEqual(raw);
   await expect(confirmActualOwnerPython(root,path,{...pin,sha256:'0'.repeat(64)},held.fileStamp)).rejects.toThrow();
   await expect(confirmActualOwnerPython(root,path,pin,held.fileStamp+'0')).rejects.toThrow();
   await expect(confirmActualOwnerPython('.',path,pin,held.fileStamp)).rejects.toThrow();
   const other=join(root,'other');await writeFile(other,raw,{mode:0o500,flag:'wx'});
   await expect(confirmActualOwnerPython(root,other,pin,(await readHeldCompactOwnerFile(other,8192)).fileStamp)).rejects.toThrow();
   const fields=held.fileStamp.split(':');fields[3]=String(process.getuid!()+1);
   const invalidOwner=fields.join(':');expect(()=>verifyActualPythonStamp(invalidOwner,invalidOwner)).toThrow();
   await rename(path,join(root,'old-python'));await symlink(join(root,'old-python'),path);
   await expect(confirmActualOwnerPython(root,path,pin,held.fileStamp)).rejects.toThrow();
  }finally{await rm(root,{recursive:true,force:true});}
 });

});
