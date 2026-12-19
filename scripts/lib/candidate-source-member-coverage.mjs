import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

const HEX = /^[a-f0-9]{64}$/;
const CRC = /^[a-f0-9]{8}$/;
const EDITION = /^[1-9][0-9]{0,2}-[1-9][0-9]{0,4}(?:not[1-9][0-9]{0,4}(?:and[1-9][0-9]{0,4})*)?$/;
const MEMBER = /^usc(0[1-9]|[1-9][0-9])([aA]?)\.xml$/;
const sha = (value) => createHash('sha256').update(value).digest('hex');
const isHex = (value) => typeof value === 'string' && HEX.test(value);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const own = (value, keys) => Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key)));
function need(ok, reason) { if (!ok) throw new Error(reason); }
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
function titleFor(name) {
  const m = typeof name === 'string' && MEMBER.exec(name);
  need(m, 'Unexpected exact ZIP member name');
  return String(Number(m[1])) + m[2].toLowerCase();
}
function parsePinned(raw, digest, max, reason) {
  need(typeof raw === 'string' && Buffer.byteLength(raw) <= max && isHex(digest) && sha(raw) === digest, reason);
  return JSON.parse(raw);
}

/**
 * Diagnostic source roster only. The caller must obtain expectedPolicySha256
 * outside candidate transport, e.g. an exact trusted checkout blob. Neither
 * the source manifest nor diagnostic receipts confer owner/physical admission.
 */
export function auditCandidateSourceMembers({ officialRaw, policyRaw, expectedPolicySha256, samples }) {
  const policy = parsePinned(policyRaw, expectedPolicySha256, 64 * 1024, 'Unbound detached inventory policy');
  need(own(policy, ['schema','edition','manifestSha256','reservedTitles','members','releaseEligible'])
    && canonical(policy) === policyRaw && policy.schema === 'usct.private-source-member-policy/v1'
    && typeof policy.edition === 'string' && EDITION.test(policy.edition) && policy.releaseEligible === false
    && Array.isArray(policy.reservedTitles) && policy.reservedTitles.length <= 128
    && policy.reservedTitles.every((v, i, a) => typeof v === 'string' && /^[1-9][0-9]?$/.test(v)
      && (i === 0 || Number(a[i - 1]) < Number(v)))
    && Array.isArray(policy.members) && policy.members.length > 0 && policy.members.length <= 128,
  'Invalid complete detached inventory policy');
  const source = parsePinned(officialRaw, policy.manifestSha256, 64 * 1024, 'Unbound measured ZIP member receipt');
  need(source.schema === 'usct.all-title-measured-source-members/v1'
    && canonical(source) + '\n' === officialRaw && source.edition === policy.edition
    && source.sourceManifestOnly === true && source.releaseEligible === false
    && source.xmlEditionAndMemberMetadataVerified === true && isHex(source.archiveSha256)
    && positive(source.archiveBytes) && positive(source.uncompressedBytes)
    && Array.isArray(source.members) && source.members.length === policy.members.length,
  'Wrong or incomplete measured ZIP member receipt');

  const identities = new Set(), entries = new Map();
  let width = 0;
  for (const [i, member] of source.members.entries()) {
    need(own(member, ['name','filenameFamily','bytes','crc32','sha256'])
      && isHex(member.sha256) && positive(member.bytes) && typeof member.crc32 === 'string' && CRC.test(member.crc32),
    'Invalid measured ZIP row');
    const title = titleFor(member.name), expected = policy.members[i];
    need(!identities.has(title) && !policy.reservedTitles.includes(title)
      && member.filenameFamily === (title.endsWith('a') ? 'appendix' : 'regular'),
    'Duplicate, reserved, or misclassified ZIP member');
    need(own(expected, ['name','memberSha256','lane','noticePath','sampleReceiptSha256'])
      && expected.name === member.name && expected.memberSha256 === member.sha256,
    'Detached policy member order or identity differs');
    if (expected.lane === 'notice') {
      need(member.filenameFamily === 'appendix' && expected.sampleReceiptSha256 === null
        && expected.noticePath === `appendix/pl-${source.edition}/title-${title}/index.html`,
      'Invalid detached notice lane');
    } else {
      need(expected.lane === 'owner' && expected.noticePath === null
        && (expected.sampleReceiptSha256 === null || isHex(expected.sampleReceiptSha256)),
      'Invalid detached owner lane');
    }
    identities.add(title);
    width += member.bytes;
    entries.set(member.name, { title, member, expected, sampleFrameCount: 0 });
  }
  need(width === source.uncompressedBytes, 'Incomplete measured ZIP member widths');

  need(Array.isArray(samples) && samples.length <= entries.size, 'Unbounded diagnostic sample inputs');
  const used = new Set();
  for (const item of samples) {
    need(own(item, ['name','receiptRaw']) && typeof item.name === 'string'
      && !used.has(item.name), 'Invalid or duplicate diagnostic sample envelope');
    const entry = entries.get(item.name);
    need(entry?.expected.lane === 'owner' && isHex(entry.expected.sampleReceiptSha256), 'No detached sample receipt authorized');
    const r = parsePinned(item.receiptRaw, entry.expected.sampleReceiptSha256, 16 * 1024, 'Unbound frame sample receipt');
    need(own(r, ['frameSha256','memberBytes','memberSha256','schema'])
      && canonical(r) === item.receiptRaw && r.schema === 'usct.private-owner-frame-test/v1'
      && r.memberSha256 === entry.member.sha256 && r.memberBytes === entry.member.bytes
      && Array.isArray(r.frameSha256) && r.frameSha256.length > 0 && r.frameSha256.length <= 64
      && r.frameSha256.every(isHex) && new Set(r.frameSha256).size === r.frameSha256.length,
    'Incorrect frame sample member or shape');
    used.add(item.name);
    entry.sampleFrameCount = r.frameSha256.length;
  }

  return { edition: source.edition, sourceMembers: entries.size, reservedTitles: [...policy.reservedTitles],
    memberReceipt: 'bound-measured-zip-receipt', archiveCustody: 'not-checked', ownerCompleteness: 'held', physicalCompleteness: 'held',
    members: [...entries.values()].map(({ member, expected, sampleFrameCount }) => ({
      name: member.name, lane: expected.lane, noticePath: expected.noticePath, sampleFrameCount,
      ownerCompleteness: expected.lane === 'notice' ? 'not-applicable' : 'held',
      noticeCompleteness: expected.lane === 'notice' ? 'held' : 'not-applicable', physicalCompleteness: 'held',
    })),
    sourceInventoryOnly: true, releaseEligible: false };
}
