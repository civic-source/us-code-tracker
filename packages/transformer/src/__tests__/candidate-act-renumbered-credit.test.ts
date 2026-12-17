import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { admitActRenumberedCredit, admitTwoPublicationCredit } from '../candidate-two-publication-credit.js';

const row = {
  schema: 'usct.source-credit-act-renumbered/v1', edition: 'pl-119-154',
  owner: 'id00000000-0000-0000-0000-000000000001', identifier: '/us/usc/t10/s3',
  memberSha256: 'a'.repeat(64), creditId: 'id00000000-0000-0000-0000-000000000002',
  runs: [
    { kind: 'text', text: '(' },
    { kind: 'locator', locator: '/us/act/1930-01-01/ch2', text: 'Original law' },
    { kind: 'text', text: ', title IV, §\u202f3, formerly §\u202f2, ' },
    { kind: 'locator', locator: '/us/stat/10/1', text: '10 Stat. 1' },
    { kind: 'text', text: '; renumbered title IV, §\u202f3, and amended ' },
    { kind: 'locator', locator: '/us/pl/100/20/tI/s5/a/1', text: 'Amendment' },
    { kind: 'text', text: ', (2), (b)(1), ' },
    { kind: 'date', iso: '1980-02-01', text: 'Feb. 1, 1980' },
    { kind: 'text', text: ', ' },
    { kind: 'locator', locator: '/us/stat/100/2', text: '100 Stat. 2' },
    { kind: 'text', text: ', 3.)' },
  ],
};
const { runs, edition } = row;
const identity = { owner: row.owner, identifier: row.identifier, memberSha256: row.memberSha256, creditId: row.creditId };
const wire = (value: unknown) => Buffer.from(JSON.stringify(value));
const pin = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const raw = wire(row);
const proof = { ...identity, edition, atomArtifactSha256: pin(raw) };

describe('candidate source Credit, exact inert Act and renumbered amendment profile', () => {
  it('preserves every ordered native occurrence without broadening the old profile', () => {
    expect(admitActRenumberedCredit(raw, proof)).toEqual(runs);
    const legacy = wire({ ...identity, runs });
    expect(() => admitTwoPublicationCredit(legacy, { ...identity, atomArtifactSha256: pin(legacy) }))
      .toThrow(/13 exact ordered runs/);
  });

  it('admits the exact retained source-issued §201 Credit atoms', () => {
    // Compact projection from the retained independently pinned whole legal source model
    // (958b9a5f…) and matched independent seven-role Credit witness (df203621…).
    const bytes = Buffer.from("{\"schema\":\"usct.source-credit-act-renumbered/v1\",\"edition\":\"pl-119-154\",\"owner\":\"idf17e15e4-d790-11f0-bdae-a8987afac842\",\"identifier\":\"/us/usc/t27/s201\",\"memberSha256\":\"3fb529fc14e35bc45fe4e80d7e3118434f435bb210acb45bc3ed2a6711b70d6e\",\"creditId\":\"idf17e15e5-d790-11f0-bdae-a8987afac842\",\"runs\":[{\"kind\":\"text\",\"text\":\"(\"},{\"kind\":\"locator\",\"locator\":\"/us/act/1935-08-29/ch814\",\"text\":\"Aug. 29, 1935, ch. 814\"},{\"kind\":\"text\",\"text\":\", title I, § 101, formerly § 1, \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/49/977\",\"text\":\"49 Stat. 977\"},{\"kind\":\"text\",\"text\":\"; renumbered title I, § 101, and amended \"},{\"kind\":\"locator\",\"locator\":\"/us/pl/100/690/tVIII/s8001/a/1\",\"text\":\"Pub. L. 100–690, title VIII, § 8001(a)(1)\"},{\"kind\":\"text\",\"text\":\", (2), (b)(1), \"},{\"kind\":\"date\",\"iso\":\"1988-11-18\",\"text\":\"Nov. 18, 1988\"},{\"kind\":\"text\",\"text\":\", \"},{\"kind\":\"locator\",\"locator\":\"/us/stat/102/4517\",\"text\":\"102 Stat. 4517\"},{\"kind\":\"text\",\"text\":\", 4521.)\"}]}");
    const trusted = {
      atomArtifactSha256: '34bcb565d5f7a1308cc0363e482cb6d9f74eb11f4e2f57853ef930edea28e710',
      edition: 'pl-119-154', owner: 'idf17e15e4-d790-11f0-bdae-a8987afac842', identifier: '/us/usc/t27/s201',
      creditId: 'idf17e15e5-d790-11f0-bdae-a8987afac842',
      memberSha256: '3fb529fc14e35bc45fe4e80d7e3118434f435bb210acb45bc3ed2a6711b70d6e',
    };
    const issued = admitActRenumberedCredit(bytes, trusted);
    expect(issued).toEqual(JSON.parse(bytes.toString('utf8')).runs);
    expect(issued.filter(atom => atom.kind !== 'text').map(atom => atom.kind))
      .toEqual(['locator', 'locator', 'locator', 'date', 'locator']);
  });

  it('refuses same-visible retarget/edition edits and malformed structure even under a new atom pin', () => {
    const retargeted = structuredClone(row);
    retargeted.runs[3]!.locator = '/us/stat/10/2';
    expect(() => admitActRenumberedCredit(wire(retargeted), proof)).toThrow(/independent compound/);
    const wrongEdition = wire({ ...row, edition: 'pl-119-142' });
    expect(() => admitActRenumberedCredit(wrongEdition, { ...proof, atomArtifactSha256: pin(wrongEdition) }))
      .toThrow(/identity edition/);
    const activated = structuredClone(row);
    Object.assign(activated.runs[1]!, { href: 'https://candidate.invalid/' });
    const activeWire = wire(activated);
    expect(() => admitActRenumberedCredit(activeWire, { ...proof, atomArtifactSha256: pin(activeWire) }))
      .toThrow(/ordered compound inert locator/);
    const swapped = structuredClone(row);
    [swapped.runs[5], swapped.runs[7]] = [swapped.runs[7]!, swapped.runs[5]!];
    const swappedWire = wire(swapped);
    expect(() => admitActRenumberedCredit(swappedWire, { ...proof, atomArtifactSha256: pin(swappedWire) }))
      .toThrow(/ordered compound inert locator/);
  });
});
