import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { projectObservedPlainCourtRule } from '../candidate-observed-court-rule.js';

// Independently fixed metadata only. It supplies the historical selected label,
// registry route and context disposition, never content, Credit or Notes fields.
const METADATA = "{\"route\":\"appendix/pl-119-154/title-18a/criminal-procedure/rule-2/\",\"label\":\"Rule 2. Interpretation\",\"context\":{\"heading\":\"FEDERAL RULES OF CRIMINAL PROCEDURE\",\"requiresSeparateShellAside\":false},\"edition\":\"Online@119-154\",\"memberName\":\"usc18a.xml\",\"memberSha256\":\"fcc5809f248e3b1cea51546bf65c2d961b2c5bf4ca567a76012f64aa38e6eda1\",\"owner\":\"id99d4d8a9-f24e-11f1-841c-9e54cabf3cf6\",\"contextOwner\":\"id99d4d877-f24e-11f1-841c-9e54cabf3cf6\"}";
const META_SHA = '6e0157613900c4a4d2c2b5d3f942f3d66fc0005666852af2be097235646a90cc';
const SOURCE_SHA = 'b702f973ca411c0b3c2d02eede3efc1bda7b4d7e90f747a09ba64ca950e89fd9';
const HISTORICAL_SHA = 'ecfabcf6c62ca8e7fcce4e55e0fc0db12022ee9a48384179b4a69277daf7e9d5';

const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

function composeRule2(native: string, detached: string, sourcePin = SOURCE_SHA): string {
  if (hash(detached) !== META_SHA) throw new Error('Wrong detached Rule 2 presentation metadata');
  const m = JSON.parse(detached) as {
    route: string; label: string; context: { heading: string; requiresSeparateShellAside: false };
    edition: 'Online@119-154'; memberName: 'usc18a.xml'; memberSha256: string;
    owner: string; contextOwner: string;
  };
  const material = projectObservedPlainCourtRule(native, {
    edition: m.edition, memberName: m.memberName, memberSha256: m.memberSha256, observationSha256: sourcePin,
  });
  const { source } = material;
  if (source.publisherId !== m.owner || source.contextOwner !== m.contextOwner ||
      source.memberSha256 !== m.memberSha256 || source.identifier !== '/us/usc/t18a/courtRules/Crim/rule2' ||
      material.candidateOnly !== true || material.releaseEligible !== false) {
    throw new Error('Wrong exact Rule 2 source scope');
  }
  // Match the historical insertion order. Do not read historical packet fields
  // in this function. Its raw bytes are an independent comparator only.
  return JSON.stringify({
    route: m.route,
    selected: {
      role: 'appendix-rule', owner: source.publisherId, identifier: source.identifier,
      memberSha256: source.memberSha256, label: m.label,
    },
    content: material.content,
    sourceNotesWrapper: source.notesWrapper,
    sourceNoteIds: source.noteIds,
    sourceContext: { owner: source.contextOwner, heading: m.context.heading,
      requiresSeparateShellAside: m.context.requiresSeparateShellAside },
  });
}

function requireHistorical(packet: string, literal: string) {
  if (Buffer.byteLength(literal) !== 2757 || hash(literal) !== HISTORICAL_SHA ||
      hash(packet) !== HISTORICAL_SHA || packet !== literal) {
    throw new Error('Whole historical Rule 2 wire differs');
  }
}

it('composes the exact whole historical Rule 2 packet from independent source and metadata', () => {
  const native = read('./fixtures/court-rule-native-observation.json');
  const literal = read('../../../../scripts/__tests__/fixtures/genuine-olrc/rule2-typed-evidence.json');
  expect(hash(native)).toBe(SOURCE_SHA);
  const actual = composeRule2(native, METADATA);
  requireHistorical(actual, literal);

  const date = JSON.parse(native);
  date.owner.children[3].children[0].attrs.date = '2002-04-28';
  const changed = JSON.stringify(date);
  expect(() => composeRule2(changed, METADATA)).toThrow('Unbound court-rule source observation');
  // Synthetic only: show the old packet itself refuses a same-visible changed
  // datetime even when the test locally relaxes the candidate source pin.
  const wrongPacket = composeRule2(changed, METADATA, hash(changed));
  expect(JSON.parse(wrongPacket).content[2].children[1].children)
    .toEqual(JSON.parse(actual).content[2].children[1].children);
  expect(() => requireHistorical(wrongPacket, literal)).toThrow('Whole historical Rule 2 wire differs');

  const tail = JSON.parse(native);
  tail.owner.children[3].children[0].tail = ', effective ';
  const changedTail = JSON.stringify(tail);
  expect(() => composeRule2(changedTail, METADATA, hash(changedTail)))
    .toThrow('Unsupported native court-rule date shape');
  expect(() => composeRule2(native, METADATA.replace('rule-2/', 'rule-8/')))
    .toThrow('Wrong detached Rule 2 presentation metadata');
  expect(() => composeRule2(native, METADATA.replace('CRIMINAL PROCEDURE', 'CIVIL PROCEDURE')))
    .toThrow('Wrong detached Rule 2 presentation metadata');
});
