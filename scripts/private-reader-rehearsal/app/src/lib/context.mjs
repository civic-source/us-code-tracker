import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';

const EDITION = 'PL 119-154';
const REVIEWED_INPUT_SHA256 = '150de4606bcde2fd491c87033ecf2c3f36f1d08631774021889e3db8b3541d14';
const TARGET = 'statute/title-26/section-9500';
const sha = /^([0-9a-f]{64})$/;
const OWNERS = new Map([
  ['statute/title-2/chapter-45/section-4575', {
    kind:'statute', owner:'/us/usc/t2/s4575', id:'iddd19b935-3a6e-11f1-a0f3-db3efcbbb4ee',
    sourceSha:'9597fbec3ad28092b7ed17ff237857589db1dd1e2bc2f38ace99403d44ce09eb', state:'chapter', chapter:'/us/usc/t2/ch45',
  }],
  [TARGET, {
    kind:'statute', owner:'/us/usc/t26/s9500', id:'id024c4a87-df8e-11f1-b1d7-c57e5e20f994',
    sourceSha:'6f352050ca855d7ff28ffafdb5da3a3c5b6242b563946324660c16d06b348acf', state:'chapterless', chapter:null,
  }],
  ['appendix/pl-119-154/title-28a/supplemental-admiralty/rule-e', {
    kind:'appendix', owner:'/us/usc/t28a/courtRules/Civil/ruleE', id:'id9f9b45bf-f24e-11f1-9014-adf3bfa43731',
    sourceSha:'b53a496849bb81beb50d02a7052907a2b9858284c2fe26f68547f1424553dd16',
    contextOwner:'id9f98fb7a-f24e-11f1-9014-adf3bfa43731', appendixOwner:'id9efdf487-f24e-11f1-9014-adf3bfa43731',
  }],
]);
const NAV = new Set(['browse/title-26','citation/26/9500']);
function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function keys(value, allowed) { return record(value) && Object.keys(value).length === allowed.length && allowed.every(key => Object.hasOwn(value,key)); }
function plain(value) { return typeof value === 'string' && value.trim().length > 0 && value.length <= 200; }
function fragment(value) { return typeof value === 'string' && value.length > 0 && value.length <= 200_000; }

/** Only the independently pinned five-route rehearsal. Never a reader admission receipt. */
export function readContext(bytes, expectedSha) {
  if (!sha.test(expectedSha) || bytes.byteLength > 500_000 ||
      createHash('sha256').update(bytes).digest('hex') !== expectedSha) throw new Error('Private candidate input digest or size differs');
  const value = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if (!keys(value,['edition','pages']) || value.edition !== EDITION || !Array.isArray(value.pages) ||
      value.pages.length !== OWNERS.size+NAV.size) throw new Error('Unexpected private edition or route count');
  const seen = new Set();
  for (const page of value.pages) {
    if (!record(page) || !plain(page.title) || typeof page.route !== 'string' || seen.has(page.route)) throw new Error('Invalid or duplicate private route');
    seen.add(page.route);
    if (NAV.has(page.route)) {
      if (!keys(page,['kind','route','title','links']) || page.kind !== 'navigation' || !Array.isArray(page.links) ||
          page.links.length !== 1 || !keys(page.links[0],['route','label']) || !plain(page.links[0].label) ||
          page.links[0].route !== TARGET) throw new Error('Private navigation targets an unverified owner');
      continue;
    }
    const owner = OWNERS.get(page.route);
    if (!owner || !Object.entries(owner).every(([key,expected]) => page[key]===expected)) throw new Error('Private owner identity changed');
    const extra = owner.kind === 'appendix' ? ['contextHeading','creditHtml','editorialHtml'] : [];
    if (!keys(page,['route','title','html',...Object.keys(owner),...extra]) || !fragment(page.html) ||
        (extra.length && (!plain(page.contextHeading)||!fragment(page.creditHtml)||!fragment(page.editorialHtml)))) {
      throw new Error('Unexpected private owner payload');
    }
  }
  return value;
}

export function readBoundedRegular(path, maxBytes) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd, { bigint: true });
    if (!before.isFile() || before.size > BigInt(maxBytes)) throw new Error('Expected bounded private regular input');
    const bytes = Buffer.alloc(Number(before.size) + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    const after = fstatSync(fd, { bigint: true });
    if (BigInt(offset) !== before.size || after.size !== before.size ||
        after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs) throw new Error('Private input changed during read');
    return bytes.subarray(0, offset);
  } finally { closeSync(fd); }
}

export function loadContext() {
  const root = process.cwd();
  const sha256 = readBoundedRegular(resolve(root,'frozen.sha256'),65).toString('utf8').trim();
  if (sha256 !== REVIEWED_INPUT_SHA256) throw new Error('Private input pin is not the reviewed fixture');
  return readContext(readBoundedRegular(resolve(root,'frozen.json'),500_000),sha256);
}
