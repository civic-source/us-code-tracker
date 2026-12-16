import { describe, expect, it } from 'vitest';
import { generateSectionBody } from '../markdown-generator.js';
import { generateEditorialSignatureScopedBody } from '../editorial-signature-adapter.js';
import { parseUslmXml } from '../parser.js';
import { findElements } from '../xml-utils.js';

const source=(operative:string,note:string)=>`<section><num>§ 1.</num><heading>Example</heading>
<content><p>${operative}</p></content><notes><note topic="executiveMemo" id="editorial">
${note}</note></notes></section>`;
function parse(xml:string){
 const r=parseUslmXml('<title>'+xml+'</title>');
 if(!r.ok)throw r.error;
 return findElements(findElements(r.value.root,'title')[0]!.children,'section')[0]!.children;
}
const witness=[{notePublisherId:'editorial',signatures:['Repeated name.']}];
describe('source-laned signature fallback',()=>{
 it('keeps real operative words and the separately owned signature while not leaking the editorial signature',()=>{
  const parsed=parse(source('A name remains operative: Repeated name.', '<p>Memo text.</p><signature><name>Repeated name.</name></signature>'));
  const base=generateSectionBody(parsed), scoped=generateEditorialSignatureScopedBody(parsed,witness);
  const [legal,editorial]=scoped.split('## Notes');
  expect(legal).toContain('A name remains operative: Repeated name.');
  expect(legal?.match(/Repeated name\./g)).toHaveLength(1);
  expect(editorial).toBe(base.split('## Notes')[1]);
  expect(base.split('## Notes')[0]?.match(/Repeated name\./g)).toHaveLength(2);
 });
 it('never filters an operative signature just because its name looks editorial',()=>{
  const parsed=parse(source('Operative signing. <signature><name>Repeated name.</name></signature>','<p>Memo text.</p>'));
  expect(generateEditorialSignatureScopedBody(parsed,[])).toBe(generateSectionBody(parsed));
  expect(generateSectionBody(parsed)).toContain('Operative signing. Repeated name.');
 });
 it('holds an authored Notes heading colliding with the generated editorial boundary',()=>{
  const parsed=parse(source('## Notes','<signature><name>Repeated name.</name></signature>'));
  const baseline=generateSectionBody(parsed);
  expect(baseline.split('\n## Notes\n')).toHaveLength(3);
  expect(()=>generateEditorialSignatureScopedBody(parsed,witness)).toThrow(/ambiguous rendered editorial notes boundary/i);
 });
 it.each([
  [source('Law.','<quotedContent><signature><name>Repeated name.</name></signature></quotedContent>'),witness,/missing editorial signature/i],
  [source('Law.','<signature><inline>Repeated name.</inline></signature>'),witness,/shape/i],
  [source('Law.','<signature><name>Other name.</name></signature>'),witness,/witness/i],
  [source('Law.','<signature><name>Repeated name.</name></signature>'),[],/count/i],
 ])('holds unproved source topology or note witness', (xml,evidence,reason)=>{
  expect(()=>generateEditorialSignatureScopedBody(parse(xml),evidence)).toThrow(reason);
 });
});
