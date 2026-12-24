import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { expect,it } from 'vitest';
import { PublicationReceiptSchema } from '@civic-source/types';
import { proposeLiteralPublicationReceipt, verifyLiteralPublicationReceiptProposal } from '../lib/current-reader-profile-receipt.js';

const H=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const wire=(v:unknown)=>Buffer.from(JSON.stringify(v)+'\n');
const pretty=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
const context={candidateDataCommitSha:'a'.repeat(40),candidateDataTag:'pl-120-2',candidateManifestDigest:'b'.repeat(64),
  sourceInventorySha256:'c'.repeat(64),routeManifestSha256:'d'.repeat(64),rendererRecipeSha256:'e'.repeat(64)};
const binding={schema:'usct.current-reader-candidate-profile-binding/v1',profile:'publisher-literal-punctuation/v1',...context,candidateOnly:true,releaseAuthority:false};
const legacy={schemaVersion:'usct.publication-receipt/v1',publicationId:'pub-pl-120-1-'+'1'.repeat(12),acceptedDataCommitSha:'1'.repeat(40),
  acceptedDataTag:'pl-120-1',trackerSubmodulePinSha:'1'.repeat(40),trackerBuildCommitSha:'2'.repeat(40),
  predecessorPublicationId:'pub-pl-119-1-'+'3'.repeat(12),predecessorDataCommitSha:'3'.repeat(40),
  promotedAt:'2026-01-01T00:00:00.000Z',validationPassed:true,requiredScopesComplete:true,manifestDigest:'4'.repeat(64)};
const bindingRaw=wire(binding),legacyReceiptRaw=pretty(legacy);
const input={bindingRaw,independentBindingSha256:'0862c2520fc3e3f949e1d4a61743e5df8525ae27cde1f1ac2c66dcdc52c99105',candidate:context,legacyReceiptRaw,
  independentPredecessor:{receiptSha256:'2d408bc2dde609fc0d1460d5e3be06849ee0d7620a7cb101567e79cacc7db4eb',publicationId:legacy.publicationId,
    acceptedDataCommitSha:legacy.acceptedDataCommitSha,acceptedDataTag:legacy.acceptedDataTag}};
const expectedId='pub-v2-pl-120-2-d4c34ce5cd28b72a814d76ab54109307532d08d36ebe1f95db7edb96090ce1c7';
const proposalPin='10f2b8576a6ba3160ebf8192dd481de0e582bf400e54c66b8a3a24dc25300424';
const python=fileURLToPath(new URL('../python/',import.meta.url));
function oldPages(raw:Buffer,commit:string){
  return spawnSync('python3',['-ISBO','-c','import sys;sys.path.insert(0,sys.argv[1]);from pages_build_identity import receipt\ntry:receipt(sys.stdin.buffer.read(),sys.argv[2])\nexcept ValueError:raise SystemExit(1) from None',python,commit],
    {input:raw,timeout:4000,maxBuffer:4096,encoding:'utf8'});
}

it('keeps exact existing v1 parse/write and actual Pages receipt predicate, but derives distinct candidate-only v2 identity',()=>{
  expect(H(bindingRaw)).toBe(input.independentBindingSha256);
  expect(H(legacyReceiptRaw)).toBe(input.independentPredecessor.receiptSha256);
  const old=PublicationReceiptSchema.parse(JSON.parse(legacyReceiptRaw.toString('utf8')));
  expect(pretty(old)).toEqual(legacyReceiptRaw);
  const pages=oldPages(legacyReceiptRaw,legacy.acceptedDataCommitSha);
  expect(pages.error).toBeUndefined();expect(pages.status).toBe(0);expect(pages.stdout).toBe('');expect(pages.stderr).toBe('');
  const proposal=proposeLiteralPublicationReceipt(input),raw=wire(proposal);
  expect(proposal.publicationId).toBe(expectedId);
  expect(H(raw)).toBe(proposalPin);
  expect(proposal).toMatchObject({candidateOnly:true,validationPassed:false,requiredScopesComplete:false,releaseAuthority:false,
    predecessorPublicationId:legacy.publicationId,predecessorDataCommitSha:legacy.acceptedDataCommitSha});
  expect(verifyLiteralPublicationReceiptProposal(raw,proposalPin,input)).toEqual(proposal);
  expect(PublicationReceiptSchema.safeParse(proposal).success).toBe(false);
  const blocked=oldPages(raw,context.candidateDataCommitSha);
  expect(blocked.error).toBeUndefined();expect(blocked.status).toBe(1);expect(blocked.stdout).toBe('');expect(blocked.stderr).toBe('');
  expect(pretty(PublicationReceiptSchema.parse(JSON.parse(legacyReceiptRaw.toString('utf8'))))).toEqual(legacyReceiptRaw);
});

it('rejects self-authority, old-id reuse, missing/crossed claims and coherent repins',()=>{
  const p=proposeLiteralPublicationReceipt(input);
  for(const [key,value] of Object.entries({rendererProfile:'legacy-smart-typography/v1',releaseAuthority:true,validationPassed:true,
    requiredScopesComplete:true,publicationId:legacy.publicationId,predecessorPublicationId:p.publicationId,
    predecessorDataCommitSha:context.candidateDataCommitSha,sourceInventorySha256:'f'.repeat(64),routeManifestSha256:'f'.repeat(64),
    rendererRecipeSha256:'f'.repeat(64),bindingSha256:'f'.repeat(64),schema:'usct.publication-receipt/v2'})){
    const changed=wire({...p,[key]:value});
    expect(()=>verifyLiteralPublicationReceiptProposal(changed,H(changed),input)).toThrow('proposal held');
  }
  const badLegacy=(newLegacy:unknown)=>{
    const raw=pretty(newLegacy);
    return {...input,legacyReceiptRaw:raw,independentPredecessor:{...input.independentPredecessor,receiptSha256:H(raw)}};
  };
  for(const changed of [{...legacy,rendererProfile:'publisher-literal-punctuation/v1'},
    {...legacy,validationPassed:false},{...legacy,requiredScopesComplete:false},{...legacy,trackerSubmodulePinSha:'9'.repeat(40)},
    {...legacy,predecessorPublicationId:legacy.publicationId},{...legacy,predecessorDataCommitSha:legacy.acceptedDataCommitSha},
    {...legacy,predecessorPublicationId:undefined},{...legacy,schemaVersion:undefined},p]){
    expect(()=>proposeLiteralPublicationReceipt(badLegacy(changed))).toThrow('proposal held');
  }
  // Old Pages receipt predicate uses exact lowercase HEX64, while the legacy
  // Zod manifest digest can parse uppercase. Even a coherent repin must agree.
  const uppercaseManifest={...legacy,manifestDigest:'A'.repeat(64)};
  const wrongManifest=badLegacy(uppercaseManifest);
  expect(()=>proposeLiteralPublicationReceipt(wrongManifest)).toThrow('proposal held');
  const pages=oldPages(wrongManifest.legacyReceiptRaw,legacy.acceptedDataCommitSha);
  expect(pages.error).toBeUndefined();expect(pages.status).toBe(1);expect(pages.stdout).toBe('');expect(pages.stderr).toBe('');
  function rebind(candidate:typeof context){
    const raw=wire({...binding,...candidate});
    return {...input,candidate,bindingRaw:raw,independentBindingSha256:H(raw)};
  }
  expect(()=>proposeLiteralPublicationReceipt(rebind({...context,candidateDataCommitSha:legacy.acceptedDataCommitSha}))).toThrow('proposal held');
  expect(()=>proposeLiteralPublicationReceipt(rebind({...context,candidateDataTag:legacy.acceptedDataTag}))).toThrow('proposal held');
  const another=proposeLiteralPublicationReceipt(rebind({...context,rendererRecipeSha256:'f'.repeat(64)}));
  expect(another.publicationId).not.toBe(p.publicationId);
  expect(()=>verifyLiteralPublicationReceiptProposal(wire(p),proposalPin,rebind({...context,rendererRecipeSha256:'f'.repeat(64)}))).toThrow('proposal held');
});
