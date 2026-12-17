import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

// Regression-only artifact based on one independently assembled synthetic source owner.
// Expected legal, Credit and Notes pins were issued independently of the tested commands.
const fixed={
  "zip": "UEsDBBQAAAAAAAAAIQCNQ4PQEgYAABIGAAAJAAAAdXNjMTcueG1sPHVzY0RvYyB4bWxucz0iaHR0cDovL3htbC5ob3VzZS5nb3Yvc2NoZW1hcy91c2xtLzEuMCIgaWRlbnRpZmllcj0iL3VzL3VzYy90MTciPjxtZXRhPjxkb2NQdWJsaWNhdGlvbk5hbWU+T25saW5lQDExOS05PC9kb2NQdWJsaWNhdGlvbk5hbWU+PC9tZXRhPjxtYWluPjx0aXRsZSBpZD0iaWQwMDAwMDAwMS0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiIGlkZW50aWZpZXI9Ii91cy91c2MvdDE3Ij48Y2hhcHRlciBpZD0iaWQwMDAwMDAwMi0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiIGlkZW50aWZpZXI9Ii91cy91c2MvdDE3L2NoNyI+PHNlY3Rpb24gaWQ9ImlkMDAwMDAwMDMtMDAwMC0wMDAwLTAwMDAtMDAwMDAwMDAwMDAwIiBpZGVudGlmaWVyPSIvdXMvdXNjL3QxNy9zMSIgc3R5bGU9Ii11c2xtLWxjOkk4MCI+PG51bSB2YWx1ZT0iMSI+wqcgMS48L251bT48aGVhZGluZz4gVGVzdCBmb3Jlc3Q8L2hlYWRpbmc+PHN1YnNlY3Rpb24gc3R5bGU9Ii11c2xtLWxjOkkxMSIgY2xhc3M9ImluZGVudDAiIGlkPSJpZDAwMDAwMDA4LTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMCIgaWRlbnRpZmllcj0iL3VzL3VzYy90MTcvczEvYSI+PG51bSB2YWx1ZT0iYSI+KGEpPC9udW0+PGNvbnRlbnQ+IEV4YWN0IGxhdy48L2NvbnRlbnQ+PC9zdWJzZWN0aW9uPjxzb3VyY2VDcmVkaXQgaWQ9ImlkMDAwMDAwMDQtMDAwMC0wMDAwLTAwMDAtMDAwMDAwMDAwMDAwIj4oPHJlZiBocmVmPSIvdXMvcGwvMTE2LzEiPlB1Yi4gTC4gMTE24oCTMTwvcmVmPiwgPGRhdGUgZGF0ZT0iMjAxOS0wMS0wMSI+SmFuLiAxLCAyMDE5PC9kYXRlPiwgPHJlZiBocmVmPSIvdXMvc3RhdC8xMzMvMSI+MTMzIFN0YXQuIDE8L3JlZj47IDxyZWYgaHJlZj0iL3VzL3BsLzExNy8yIj5QdWIuIEwuIDExN+KAkzI8L3JlZj4sIDxkYXRlIGRhdGU9IjIwMjEtMDEtMDIiPkphbi4gMiwgMjAyMTwvZGF0ZT4sIDxyZWYgaHJlZj0iL3VzL3N0YXQvMTM1LzIiPjEzNSBTdGF0LiAyPC9yZWY+Lik8L3NvdXJjZUNyZWRpdD48bm90ZXMgaWQ9ImlkMDAwMDAwMDUtMDAwMC0wMDAwLTAwMDAtMDAwMDAwMDAwMDAwIiB0eXBlPSJ1c2NOb3RlIj48bm90ZSBpZD0iaWQwMDAwMDAwNi0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiIHN0eWxlPSItdXNsbS1sYzpJNzQiIHJvbGU9ImNyb3NzSGVhZGluZyIgdG9waWM9ImVkaXRvcmlhbE5vdGVzIj48aGVhZGluZyBjbGFzcz0iY2VudGVyZWQiPjxiPkVkaXRvcmlhbCBOb3RlczwvYj48L2hlYWRpbmc+PC9ub3RlPjxub3RlIGlkPSJpZDAwMDAwMDA3LTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMCIgc3R5bGU9Ii11c2xtLWxjOkk3NCIgdG9waWM9ImFtZW5kbWVudHMiPjxoZWFkaW5nIGNsYXNzPSJjZW50ZXJlZCBzbWFsbENhcHMiPkFtZW5kbWVudHM8L2hlYWRpbmc+PHAgc3R5bGU9Ii11c2xtLWxjOkkyMSIgY2xhc3M9ImluZGVudDAiPkEgPHJlZiBocmVmPSIvdXMvcGwvMTE3LzIiPnNvdXJjZSBsaW5lPC9yZWY+IGhlcmUuPC9wPjwvbm90ZT48L25vdGVzPjwvc2VjdGlvbj48L2NoYXB0ZXI+PC90aXRsZT48L21haW4+PC91c2NEb2M+UEsBAhQDFAAAAAAAAAAhAI1Dg9ASBgAAEgYAAAkAAAAAAAAAAAAAAIABAAAAAHVzYzE3LnhtbFBLBQYAAAAAAQABADcAAAA5BgAAAAA=",
  "roster": "{\"schema\":\"usct.publisher-owner-inventory/v1\",\"title\":\"17\",\"release\":\"PL 119-9\",\"sourceSha256\":\"d8158ab2270555fcab56aa710caaf7c4defd06ab06ae9e56acad90828e3fe317\",\"records\":[{\"publisherId\":\"id00000003-0000-0000-0000-000000000000\",\"identifier\":\"/us/usc/t17/s1\",\"status\":null,\"sourceStatus\":null,\"label\":\"1\",\"chapterIdentifier\":\"/us/usc/t17/ch7\",\"disposition\":\"chapter\",\"path\":\"statutes/title-17/chapter-7/section-1.md\",\"members\":null}]}",
  "envelope": "{\"schema\":\"usct.private-owner-two-credit-editorial-amendments/v1\",\"edition\":\"pl-119-9\",\"role\":\"statute\",\"owner\":\"id00000003-0000-0000-0000-000000000000\",\"identifier\":\"/us/usc/t17/s1\",\"memberSha256\":\"d8158ab2270555fcab56aa710caaf7c4defd06ab06ae9e56acad90828e3fe317\",\"title\":{\"id\":\"id00000001-0000-0000-0000-000000000000\",\"identifier\":\"/us/usc/t17\"},\"parent\":{\"id\":\"id00000002-0000-0000-0000-000000000000\",\"identifier\":\"/us/usc/t17/ch7\"},\"route\":\"statute/title-17/chapter-7/section-1/\",\"navigation\":{\"titleRoute\":\"browse/title-17/\",\"chapterRoute\":\"browse/title-17/chapter-7/\",\"titleLabel\":\"Title 17\",\"chapterLabel\":\"Chapter 7\",\"titleLinks\":[\"browse/title-17/chapter-7/\"],\"chapterLinks\":[\"statute/title-17/chapter-7/section-1/\"]},\"bodySha256\":\"e6b9b65d92857363088338f88735c0ed32c85f3af2fa7a068b808d03065b7497\",\"creditSha256\":\"e2af52844832602ad5e6e085b76cc22743ea246a82ad95b60438f25bb7dcbef9\",\"notesSha256\":\"ea2a46d64ddb24fe6f8bf63b7d77976480bff3f6413a8bec1bf7b4303859157c\",\"notesProofSha256\":\"b335a34dbd3ee69042df13475f708f557edf10fb5d51103bd0906337f7711333\",\"bodyRole\":\"source-issued-legal-forest\",\"creditRole\":\"two-publication-inert-credit\",\"notesRole\":\"editorial-amendments-wrapper\"}",
  "envelopePin": "42396c3b34635d491e21b69a6a2e038f4628ca46f2104db277a7e614f3663d3c",
  "receipt": "{\"schema\":\"usct.private-ordered-amendment-source/v1\",\"title\":\"17\",\"edition\":\"PL 119-9\",\"zipSha256\":\"1259fd5fd3e24bb1ff0a3f65078217a8e32df261f5c9804ba8b4f43ff525d426\",\"zipBytes\":1670,\"memberSha256\":\"d8158ab2270555fcab56aa710caaf7c4defd06ab06ae9e56acad90828e3fe317\",\"memberBytes\":1554,\"inventorySha256\":\"15a983f51810e5e7904cbde31cda9a65972356ace900a9ad10f2d390de83dcb3\",\"inventoryCount\":1,\"owner\":\"id00000003-0000-0000-0000-000000000000\",\"identifier\":\"/us/usc/t17/s1\",\"wrapper\":\"id00000005-0000-0000-0000-000000000000\",\"note\":\"id00000007-0000-0000-0000-000000000000\",\"ancestry\":[[\"chapter\",\"/us/usc/t17/ch7\"]],\"artifactSha256\":\"dfbc21f35b3db0ad62b6d3853f89135c73743a67a144b3b8483bf66c993918fe\"}",
  "receiptPin": "e26ef90161e14652b0d16f29413dad7b6dc10e4a4b9d3a4c352410d32cd93f20"
};
const sha=(data:string)=>createHash('sha256').update(data).digest('hex');
test('issues and prepares exactly one private complete editorial owner from pinned original XML',()=>{
  const d=mkdtempSync(join(tmpdir(),'usct-private-complete-owner-'));
  try{
    const original=Buffer.from(fixed.zip,'base64');
    const zip=join(d,'source.zip'),roster=join(d,'roster.json'),receipt=join(d,'receipt.json'),envelope=join(d,'owner.json');
    writeFileSync(zip,original);writeFileSync(roster,fixed.roster);writeFileSync(receipt,fixed.receipt);
    const cli=fileURLToPath(new URL('../prepare-private-editorial-owner.mjs',import.meta.url));
    const run=(raw:string= fixed.envelope,pin=sha(raw),edition='pl-119-9')=>{
      writeFileSync(envelope,raw);
      return spawnSync(process.execPath,['--import','tsx',cli,zip,roster,receipt,envelope,fixed.receiptPin,pin,edition],
          {encoding:'utf8',timeout:20000});
    };
    const ok=run(fixed.envelope,fixed.envelopePin);
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);
    const result=JSON.parse(ok.stdout);
    expect(result.releaseEligible).toBe(false);
    expect(Object.keys(result.bodies)).toEqual(['statute/title-17/chapter-7/section-1/']);
    const [record]=Object.values(result.bodies) as {edition:string;content:{attrs:Record<string,string>;children:unknown[]}[]}[];
    expect(record?.edition).toBe('pl-119-9');
    expect(record?.content.slice(2).map(n=>n.attrs['data-editorial-lane'])).toEqual(['credit','notes']);
    expect(record?.content.slice(2).map(n=>n.attrs['data-pagefind-ignore'])).toEqual(['all','all']);
    expect(ok.stdout).toContain('2021-01-02');
    expect(ok.stdout).toContain('Editorial Notes');
    expect(ok.stdout).not.toMatch(/href|data-pagefind-body|accepted-release/);
    const e=JSON.parse(fixed.envelope);
    const badGroup=JSON.stringify({...e,creditSha256:'f'.repeat(64)});
    const wrongCredit=run(badGroup);
    expect(wrongCredit.status).toBe(1);
    expect(wrongCredit.stdout).toBe('');
    expect(wrongCredit.stderr).toContain('original source role pins disagree');
    const wrongEdition=run(fixed.envelope,fixed.envelopePin,'pl-119-8');
    expect(wrongEdition.status).toBe(1);
    expect(wrongEdition.stdout).toBe('');
    expect(wrongEdition.stderr).toContain('scope edition');
    const missingPin=run(fixed.envelope,'0'.repeat(64));
    expect(missingPin.status).toBe(1);
    expect(missingPin.stdout).toBe('');
    expect(missingPin.stderr).toContain('independently pinned owner envelope');
    const stale=Buffer.from(original);
    stale[100]=(stale[100]??0)^1;
    writeFileSync(zip,stale);
    const wrongZip=run(fixed.envelope,fixed.envelopePin);
    expect(wrongZip.status).toBe(1);
    expect(wrongZip.stdout).toBe('');
    expect(wrongZip.stderr).toContain('origin archive');
  }finally{rmSync(d,{recursive:true,force:true});}
},40000);

test('withholds the selected owner when authenticated ZIP transport carries a late same-size XML edit',()=>{
  const d=mkdtempSync(join(tmpdir(),'usct-private-owner-late-eof-'));
  try{
    const expectedMember='0b1ca8f9167b8fa1da7a4fb308c2ee663da7e107bcbf0aea4de081b20c35846e';
    // The pinned test member is the original fixture plus LF after </uscDoc>.
    // Rebuild transport with exactly that final LF changed to ASCII space and fresh CRC.
    const late=spawnSync('python3',['-I','-B','-c',[
      'import hashlib,io,sys,zipfile',
      'src=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).read("usc17.xml")',
      'original=src+b"\\n"',
      'assert src.endswith(b"</main></uscDoc>") and len(original)==1555',
      'assert hashlib.sha256(original).hexdigest()==sys.argv[1]',
      'o=io.BytesIO()',
      'with zipfile.ZipFile(o,"w") as z: z.writestr(zipfile.ZipInfo("usc17.xml"),src+b" ")',
      'sys.stdout.buffer.write(o.getvalue())',
    ].join('\n'),expectedMember],{input:Buffer.from(fixed.zip,'base64'),timeout:10000,maxBuffer:8192});
    expect(late.status).toBe(0);
    expect(late.stderr.length).toBe(0);
    const zip=join(d,'late.zip'),roster=join(d,'roster.json'),receipt=join(d,'receipt.json'),envelope=join(d,'owner.json');
    const census=JSON.stringify({...JSON.parse(fixed.roster),sourceSha256:expectedMember});
    const outer=JSON.stringify({...JSON.parse(fixed.receipt),zipBytes:late.stdout.length,
      zipSha256:createHash('sha256').update(late.stdout).digest('hex'),memberSha256:expectedMember,
      memberBytes:1555,inventorySha256:sha(census)});
    // Both input authorities retain the original member pin; role packet pins are untouched.
    const expected=JSON.stringify({...JSON.parse(fixed.envelope),memberSha256:expectedMember});
    writeFileSync(zip,late.stdout);writeFileSync(roster,census);writeFileSync(receipt,outer);writeFileSync(envelope,expected);
    const cli=fileURLToPath(new URL('../prepare-private-editorial-owner.mjs',import.meta.url));
    const denied=spawnSync(process.execPath,['--import','tsx',cli,zip,roster,receipt,envelope,
      sha(outer),sha(expected),'pl-119-9'],{encoding:'utf8',timeout:20000});
    expect(denied.status).toBe(1);
    expect(denied.stdout).toBe('');
    expect(denied.stderr).toBe('Original source issuer refused: late original source mismatch\n\n');
  }finally{rmSync(d,{recursive:true,force:true});}
},40000);
