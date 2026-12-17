import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { XmlToMarkdownAdapter } from '../index.js';

const source = readFileSync(new URL('./fixtures/pl-119-149-section-1162.xml', import.meta.url), 'utf8');
function transform(xml: string) {
  const result = new XmlToMarkdownAdapter('PL 119-149').transformToFiles(xml);
  if (!result.ok) throw result.error;
  return result.value[0]!;
}

it('keeps each state label in its source table cell without appending a detached paragraph', () => {
  const file = transform(source);
  const states = ['Alaska', 'California', 'Minnesota', 'Nebraska', 'Oregon', 'Wisconsin'];
  expect(file.tables?.[0]?.headers).toEqual(['State or Territory of', 'Indian country affected']);
  const jurisdictions = [
    'All Indian country within the State, except that on Annette Islands, the Metlakatla Indian community may exercise jurisdiction over offenses committed by Indians in the same manner in which such jurisdiction may be exercised by Indian tribes in Indian country over which State jurisdiction has not been extended.',
    'All Indian country within the State.',
    'All Indian country within the State, except the Red Lake Reservation.',
    'All Indian country within the State.',
    'All Indian country within the State, except the Warm Springs Reservation.',
    'All Indian country within the State.',
  ];
  const rows = states.map((state, index) => [state, jurisdictions[index]]);
  expect(file.tables?.[0]?.rows).toEqual(rows);
  for (const row of rows) expect(file.content).toContain(`| ${row.join(' | ')} |`);
  expect(file.content).toContain('jurisdiction over those areas shall be concurrent among the Federal Government, State governments, and, where applicable, tribal governments.');
  expect(file.content).toContain('## Source Credit');
  expect(file.unsupportedStructures?.filter(node => node.elementName === 'span').map(node => node.fallbackText)).toEqual(states);
  for (const state of states) expect(file.content.split('\n')).not.toContain(state);
});

it('retains a separate unowned fallback even when its text equals a cell label', () => {
  const section = '<section identifier="/us/usc/t18/s1"><num value="1">1.</num><heading>Example</heading><content><table><tbody><tr><td><p><span>North</span></p></td></tr></tbody></table></content><unknown>North</unknown></section>';
  const file = transform(source.replace(/<section\b[\s\S]*<\/section>/, section));
  expect(file.content).toContain('| North |');
  expect(file.content.split('\n').filter(line => line === 'North')).toHaveLength(1);
  expect(file.unsupportedStructures?.map(node => node.elementName)).toContain('unknown');
});
