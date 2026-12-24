import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { expect,it } from 'vitest';
import { reviewedCurrentRendererCandidateBinding } from '../lib/current-reader-candidate-profile.js';
import { LITERAL_CURRENT_PROFILE, LEGACY_CURRENT_PROFILE, withSubsectionAnchors } from '../../apps/web/src/lib/anchored-entry.js';

const context={candidateDataCommitSha:'a'.repeat(40),candidateDataTag:'pl-120-1',candidateManifestDigest:'b'.repeat(64),
  sourceInventorySha256:'c'.repeat(64),routeManifestSha256:'d'.repeat(64),rendererRecipeSha256:'e'.repeat(64)};
const binding={schema:'usct.current-reader-candidate-profile-binding/v1',profile:LITERAL_CURRENT_PROFILE,
  ...context,candidateOnly:true,releaseAuthority:false};
const wire=(p:unknown)=>Buffer.from(JSON.stringify(p)+'\n');
const H=(b:Buffer)=>createHash('sha256').update(b).digest('hex');

it('binds a literal-only private dry-run to independent exact candidate context, never activation',async()=>{
  const raw=wire(binding),got=reviewedCurrentRendererCandidateBinding(raw,H(raw),context);
  expect(got).toEqual(binding);expect(Object.isFrozen(got)).toBe(true);
  const entry={body:'# Invented\n\n"sample" -- remains ...',rendered:{html:''}};
  const previous=await withSubsectionAnchors(entry,LEGACY_CURRENT_PROFILE);
  expect(await withSubsectionAnchors(entry)).toEqual(previous);
  const candidate=await withSubsectionAnchors(entry,got.profile);
  if(!candidate.ok||!previous.ok)throw new Error('Invented renderer held');
  expect(candidate.value.rendered.html).toContain('"sample" -- remains ...');
  expect(previous.value.rendered.html).toContain('“sample” — remains …');
  expect(await withSubsectionAnchors(entry)).toEqual(previous);
});

it('refuses malformed, wrong-profile, coherent repinned foreign scope, and authority changes',()=>{
  const raw=wire(binding),reject=(b:Buffer,pin=H(b))=>expect(()=>reviewedCurrentRendererCandidateBinding(b,pin,context)).toThrow('binding held');
  reject(raw,'0'.repeat(64));
  for (const [key,value] of Object.entries({candidateDataCommitSha:'f'.repeat(40),candidateDataTag:'pl-120-2',candidateManifestDigest:'f'.repeat(64),
    sourceInventorySha256:'f'.repeat(64),routeManifestSha256:'f'.repeat(64),rendererRecipeSha256:'f'.repeat(64),
    profile:LEGACY_CURRENT_PROFILE,candidateOnly:false,releaseAuthority:true,schema:'usct.current-reader-candidate-profile-binding/v2'}))
    reject(wire({...binding,[key]:value}));
  reject(wire({...binding,profile:undefined}));
  reject(wire({...binding,other:true}));
  reject(Buffer.from(JSON.stringify(binding,null,2)+'\n'));
  reject(Buffer.from(raw.toString('utf8').replace('"candidateOnly":true','"candidateOnly":true,"candidateOnly":true')));
  reject(Buffer.concat([raw,Buffer.from('\n')]));
  reject(Buffer.alloc(4097));
});
