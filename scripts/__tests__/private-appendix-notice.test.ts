import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { projectOwnedAppendixNotice } from '../../packages/transformer/src/owned-appendix.js';
import { pin, source as xml } from '../../packages/transformer/src/__tests__/fixtures/owned-appendix-50a.js';
import { check, expected, path } from './private-appendix-notice-witness.js';
import { auditCandidateSourceMembers } from '../lib/candidate-source-member-coverage.mjs';

const web = new URL('../../apps/web/', import.meta.url);
const source = readFileSync(new URL('src/components/candidate/PrivateAppendixNotice.astro', web), 'utf8');
const worker = String.raw`
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const a = JSON.parse(readFileSync(0, 'utf8'));
const req = createRequire(a.web);
const from = name => pathToFileURL(req.resolve(name));
const astroRequire = createRequire(req.resolve('astro/package.json'));
const { transform } = await import(pathToFileURL(astroRequire.resolve('@astrojs/compiler-rs')));
const { experimental_AstroContainer } = await import(from('astro/container'));
const result = await transform(a.source, {filename:'PrivateAppendixNotice.astro', internalURL:from('astro/runtime/server/index.js').href});
if (result.diagnostics?.length) throw Error('Astro compile diagnostics');
const empty = /export const \$\$metadata = \$\$createMetadata\("[^"]+", \{\s*modules: \[\],\s*hydratedComponents: \[\],\s*clientOnlyComponents: \[\],\s*hydrationDirectives: new Set\(\[\]\),\s*hoisted: \[\]\s*\}\);\n/;
if (!empty.test(result.code)) throw Error('Expected assetless component with empty compiler metadata');
const code=result.code.replace(empty,'').replace(/,\s*createMetadata as \$\$createMetadata/,'');
const {default: Layout} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const c=await experimental_AstroContainer.create();
const out=[];
for(const props of a.cases) {
 try {out.push({html:await c.renderToString(Layout,{props, partial:false, request:new Request('https://candidate.invalid'+'/us-code-tracker/'+props.path)})});}
 catch(e){out.push({error:e.message});}
}
console.log(JSON.stringify(out));
`;
const cwd = fileURLToPath(new URL('../../', import.meta.url));
function run(command: string, args: string[], input: unknown) {
  return spawnSync(command, args, { cwd, input: JSON.stringify(input), maxBuffer: 128 * 1024, timeout: 4000, encoding: 'utf8' });
}
it('renders the exact ownerless, non-indexed publisher notice through Astro and the archive checker', () => {
  const candidate = projectOwnedAppendixNotice(xml, pin);
  const cases = [{ path, candidate }, { path: path.replace('50a', '50'), candidate }];
  const rendered = run(process.execPath, ['--input-type=module', '-e', worker], { web: new URL('package.json',web).href, source, cases });
  expect(rendered.error).toBeUndefined();
  expect(rendered.status, rendered.stderr).toBe(0);
  const [actual, wrong] = JSON.parse(rendered.stdout) as [{ html: string }, { error: string }];
  expect(wrong.error).toMatch(/identity or destination/);
  expect(actual.html).toMatch(/^<!doctype html>/i);
  const notice = { memberSha256: pin.memberSha256, notice: { displayLabel: expected.number, heading: expected.heading, paragraphs: expected.paragraphs } };
  const inspect = (html: string, location = path) => run('python3', ['-B', '-c', check], { path: location, html, expected: notice });
  const passed = inspect(actual.html);
  expect(passed.status, passed.stderr).toBe(0);
  const normalized = inspect(actual.html.replaceAll('\u2000', ' '));
  expect(normalized.status).toBe(1);
  expect(normalized.stderr).toContain('literal decoded notice differs');
  expect(inspect(actual.html, path.replace('50a', '50')).stderr).toContain('wrong notice path');
  expect(inspect(actual.html.replace(pin.memberSha256, '0'.repeat(64))).status).toBe(1);
}, 14000);

const inventoryFixtures = new URL('./fixtures/genuine-olrc/', import.meta.url);
const measuredInventory = readFileSync(new URL('all-title-119-162not155-measured-zip.json', inventoryFixtures), 'utf8');
const detachedPolicy = readFileSync(new URL('all-title-119-162not155-candidate-policy.json', inventoryFixtures), 'utf8');
const detachedPolicySha256 = 'c80362743844965cd72ecd9d9fc64dc21cca65fb05c6ec94899be0ba7799e1f7';

function dispatchNotice(
  members: ReadonlyMap<string, Uint8Array>, officialRaw = measuredInventory, policyRaw = detachedPolicy,
) {
  const coverage = auditCandidateSourceMembers({ officialRaw, policyRaw, expectedPolicySha256: detachedPolicySha256,
    samples: [] });
  expect(coverage).toMatchObject({ edition: '119-162not155', sourceMembers: 58, reservedTitles: ['53'],
    archiveCustody: 'not-checked', ownerCompleteness: 'held', physicalCompleteness: 'held', releaseEligible: false });
  const [noticeLane, extraNoticeLane] = coverage.members.filter((row: { lane: string }) => row.lane === 'notice');
  if (!noticeLane?.noticePath || noticeLane.name !== 'usc50A.xml' || extraNoticeLane) throw Error('Missing scoped notice lane');
  const source = members.get(noticeLane.name);
  if (!source?.byteLength) throw Error('Missing exact notice member bytes');
  // auditCandidateSourceMembers has already bound these immutable manifest bytes to the detached pin.
  const measured = JSON.parse(officialRaw) as { members: Array<{ name: string; bytes: number; sha256: string }> };
  const row = measured.members.find(({ name }) => name === noticeLane.name);
  if (!row) throw Error('Missing measured notice member');
  const memberPin = { edition: `Online@${coverage.edition}` as typeof pin.edition,
    memberName: noticeLane.name as 'usc50A.xml', memberBytes: row.bytes, memberSha256: row.sha256 };
  return { candidate: projectOwnedAppendixNotice(source, memberPin), expectedPath: noticeLane.noticePath };
}

// Source-only edition change verified byte-for-byte against the exact all-title ZIP fixture member.
const current = Buffer.from(xml.toString('utf8').replace(pin.edition, 'Online@119-162not155'));
const noticeMember = (bytes: Uint8Array) => new Map([['usc50A.xml', bytes]]);

it('refuses missing, empty, older, and misrouted notice inputs before render', () => {
  expect(() => dispatchNotice(new Map([['usc53.xml', current]]))).toThrow(/Missing exact notice member bytes/);
  expect(() => dispatchNotice(noticeMember(Buffer.alloc(0)))).toThrow(/Missing exact notice member bytes/);
  expect(() => dispatchNotice(noticeMember(xml))).toThrow(/source pin/);
  const sameWidthAlteration = Buffer.from(current);
  sameWidthAlteration[0] ^= 1;
  expect(() => dispatchNotice(noticeMember(sameWidthAlteration))).toThrow(/source pin/);
  expect(() => dispatchNotice(noticeMember(current), measuredInventory.replace('usc50A.xml', 'usc53.xml')))
    .toThrow(/Unbound measured ZIP member receipt/);
  expect(() => dispatchNotice(noticeMember(current), measuredInventory, detachedPolicy.replace('title-50a/', 'title-50/')))
    .toThrow(/Unbound detached inventory policy/);
});

it('dispatches the latest exact inventory 50A notice through the private renderer, off statute routes and search', () => {
  const { candidate, expectedPath } = dispatchNotice(noticeMember(current));
  const currentPin = candidate.source;
  expect(expectedPath).toBe('appendix/pl-119-162not155/title-50a/index.html');
  expect(candidate).toMatchObject({ releaseEligible: false, records: [{ kind: 'document-notice' }] });
  expect(candidate.records).toHaveLength(1);
  const wrongPaths = [expectedPath.replace('not155', ''), expectedPath.replace('not155', 'not154'),
    expectedPath.replace('title-50a', 'title-50'), 'statute/title-50/section-1/index.html'];
  const cases = [expectedPath, ...wrongPaths].map(path => ({path, candidate}));
  const rendered = run(process.execPath, ['--input-type=module', '-e', worker],
    { web: new URL('package.json', web).href, source, cases });
  expect(rendered.error).toBeUndefined();
  expect(rendered.status, rendered.stderr).toBe(0);
  const [actual, ...rejected] = JSON.parse(rendered.stdout) as [{ html: string }, ...Array<{ error: string }>];
  expect(rejected).toHaveLength(wrongPaths.length);
  for (const item of rejected) expect(item.error).toMatch(/identity or destination/);
  const notice = { memberSha256: currentPin.memberSha256,
    notice: { displayLabel: expected.number, heading: expected.heading, paragraphs: expected.paragraphs } };
  const inspect = (html: string, location = expectedPath) =>
    run('python3', ['-B', '-c', check, '--latest-50a'], { path: location, html, expected: notice });
  const passed = inspect(actual.html);
  expect(passed.status, passed.stderr).toBe(0);
  expect(inspect(actual.html, wrongPaths[0]).stderr).toContain('wrong notice path');
  expect(inspect(actual.html.replace('PL 119-162not155', 'PL 119-162')).stderr).toContain('data-appendix-edition');
  expect(inspect(actual.html.replaceAll('\u2000', ' ')).stderr).toContain('literal decoded notice differs');
  expect(inspect(actual.html.replace('data-pagefind-ignore="all"', 'data-pagefind-body')).stderr)
    .toContain('notice has unauthorized markup');
  expect(inspect(actual.html.replace(' data-pagefind-ignore="all"', '')).stderr)
    .toContain('notice is not inside its Pagefind exclusion');
  expect(inspect(actual.html.replace('noindex,nofollow', 'index,follow')).stderr).toContain('wrong robots exclusion');
  const sourceDtoJson = JSON.stringify(candidate);
  const receipt = (html = actual.html, location = expectedPath, dto = sourceDtoJson) =>
    run('python3', ['-B', '-c', check, '--latest-50a-receipt'],
      { path: location, html, expected: notice, sourceDtoJson: dto });
  const issued = receipt();
  expect(issued.status, issued.stderr).toBe(0);
  expect(issued.stdout).toBe('{"candidateOnly":true,"edition":"Online@119-162not155","htmlBytes":1136,"htmlSha256":"8788591508f20871ed458ed7923dede8d8a7ff57e74721aab9db5ae661b5ccc7","memberName":"usc50A.xml","memberSha256":"4afb2ab12164c7a94a446142a9df56a2911c06f6c0f3cb84902bdbec84b78806","path":"appendix/pl-119-162not155/title-50a/index.html","releaseEligible":false,"schema":"usct.private-notice-render-receipt/v1","sourceDtoSha256":"580a11a5b0f094a7f14cc1f3998187a38341164d7212bf1066de39cbc9d02a1c","wholeArchiveVerified":false}\n');
  for (const [bad, reason] of [
    [receipt(actual.html, wrongPaths[0]), 'wrong notice path'],
    [receipt(actual.html.replace('PL 119-162not155', 'PL 119-162')), 'data-appendix-edition'],
    [receipt(actual.html.replace('<head>', '<head><!--same visible notice-->')), 'HTML bytes differ'],
    [receipt(actual.html, expectedPath, sourceDtoJson + ' '), 'source DTO differs'],
    [receipt(actual.html + ' '.repeat(16384)), 'receipt input exceeds bound'],
  ] as const) {
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain(reason);
    expect(bad.stdout).toBe('');
  }
}, 14000);
