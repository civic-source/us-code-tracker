#!/usr/bin/env npx tsx
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { prepareSourceCorrection } from './lib/source-correction-candidate.js';

function required(values: Record<string, unknown>, key: string): string {
  const value = values[key];
  if (typeof value !== 'string' || !value.length) throw new Error(`Missing --${key}; use --help`);
  return value;
}

export async function main(args = process.argv.slice(2)): Promise<number> {
  const { values } = parseArgs({ args, strict: true, options: {
    xml: { type: 'string' }, sha256: { type: 'string' }, title: { type: 'string' },
    sections: { type: 'string' }, release: { type: 'string' },
    'generated-at': { type: 'string' }, output: { type: 'string' }, purpose: { type: 'string' }, footnotes: { type: 'string' }, 'footnotes-sha256': { type: 'string' }, tables: {type:'string'}, 'tables-sha256':{type:'string'}, 'native-subdivision-sections': {type:'string'}, 'deep-items':{type:'string'}, 'deep-items-sha256':{type:'string'}, 'operative-blanks': {type:'string'}, 'operative-blanks-sha256': {type:'string'}, help: { type: 'boolean' },
  } });
  if (values.help) {
    console.log('Usage: tsx scripts/prepare-source-correction.ts --xml <retained.xml> --sha256 <digest> --title <18> --sections <19,111,1001> --release "PL 119-142" --generated-at <canonical ISO timestamp> --output <new directory>');
    return 0;
  }
  if (values.purpose !== undefined && values.purpose !== 'bounded-audit' && values.purpose !== 'bounded-audit-aggregate-v2') throw new Error('Unknown source-correction purpose');
  if ((values.footnotes === undefined) !== (values['footnotes-sha256'] === undefined) ||
      values.footnotes !== undefined && values.purpose !== 'bounded-audit-aggregate-v2') throw new Error('Footnote plan requires an explicit aggregate audit and digest');
  if ((values.tables===undefined)!==(values['tables-sha256']===undefined)||values.tables!==undefined&&values.purpose!=='bounded-audit-aggregate-v2')throw new Error('Table plan requires explicit aggregate audit and digest');
  if ((values['deep-items']===undefined)!==(values['deep-items-sha256']===undefined)||values['deep-items']!==undefined&&values.purpose!=='bounded-audit-aggregate-v2')throw new Error('Deep item plan requires explicit aggregate audit and digest');
  if ((values['operative-blanks']===undefined)!==(values['operative-blanks-sha256']===undefined)||values['operative-blanks']!==undefined&&values.purpose!=='bounded-audit-aggregate-v2')throw new Error('Operative blank plan requires explicit aggregate audit and digest');
  const result = await prepareSourceCorrection({ sourceXml: required(values, 'xml'),
    expectedSha256: required(values, 'sha256'), title: required(values, 'title'),
    sections: required(values, 'sections').split(','), releaseLabel: required(values, 'release'),
    generatedAt: required(values, 'generated-at'), outputDirectory: required(values, 'output'),
    ...(values.purpose ? { purpose: values.purpose } : {}),
    ...(values['native-subdivision-sections'] === undefined ? {} : { nativeSubdivisionSections: required(values,'native-subdivision-sections').split(',') }),
    ...(values.footnotes !== undefined ? { footnotePlan: { path: required(values, 'footnotes'), sha256: required(values, 'footnotes-sha256') } } : {}),
    ...(values['deep-items']!==undefined?{deepItemPlan:{path:required(values,'deep-items'),sha256:required(values,'deep-items-sha256')}}:{}),
    ...(values['operative-blanks']!==undefined?{operativeBlankPlan:{path:required(values,'operative-blanks'),sha256:required(values,'operative-blanks-sha256')}}:{}),
    ...(values.tables!==undefined?{tablePlan:{path:required(values,'tables'),sha256:required(values,'tables-sha256')}}:{}) });
  if (!result.ok) {
    console.error(result.error.message);
    return 1;
  }
  console.log(JSON.stringify(result.value, null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  });
}
