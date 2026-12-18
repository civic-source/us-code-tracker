import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { projectOwnedAppendixNotice } from '../owned-appendix.js';

import { pin, source } from './fixtures/owned-appendix-50a.js';

const original = source.toString('utf8');

function rePin(xml: string) {
  const changed = Buffer.from(xml, 'utf8');
  expect(changed).not.toEqual(source);
  return () => projectOwnedAppendixNotice(changed, {
    ...pin, memberBytes: changed.byteLength, memberSha256: createHash('sha256').update(changed).digest('hex'),
  });
}

describe('owned 50A document notice', () => {
  it('matches the independently transcribed publisher notice, never a statute or release attestation', () => {
    expect(projectOwnedAppendixNotice(source, pin)).toEqual({
      schema: 'usct.appendix-candidate/v1',
      scope: '50a-document-notice-only',
      releaseEligible: false,
      source: { ...pin, documentNumber: '50a' },
      records: [{
        kind: 'document-notice',
        number: 'Title 50—APPENDIX',
        heading: 'WAR AND NATIONAL DEFENSE [ELIMINATED] Current\u2000through\u2000114–86u1',
        paragraphs: [
          'Current\u2000through\u2000115–442',
          'Title 50, Appendix, War and National Defense, has been eliminated. For disposition of provisions of former Title 50, Appendix, in Title 50, War and National Defense, and other titles, see Table II and editorial notes set out preceding section 1 of Title 50. Provisions that appeared under the heading “Proclamations, Executive Orders, Joint Resolutions and Treaties Respecting War, Neutrality and Peace” in material preceding section 1 of Title 50, Appendix, can be found under the same heading in material preceding section 1 of Title 50.',
        ],
      }],
    });
  });

  it('projects only explicit publisher pin fields', () => {
    const augmented = { ...pin, candidateFlag: true };
    expect(projectOwnedAppendixNotice(source, augmented).source).toEqual({ ...pin, documentNumber: '50a' });
  });

  it('rejects an independently pinned source mismatch before projection', () => {
    expect(() => projectOwnedAppendixNotice(source, { ...pin, memberSha256: '0'.repeat(64) })).toThrow(/source pin/);
    expect(() => projectOwnedAppendixNotice(source, { ...pin, memberBytes: 1626 })).toThrow(/source pin/);
  });

  it.each([
    ['main-title substitution', original.replace('<appendix>', '<main><title>').replace('</appendix>', '</title></main>'), /structure/],
    ['nested title inside metadata', original.replace('</meta>', '<main><title>Impostor</title></main></meta>'), /structure/],
    ['nested unexpected metadata field', original.replace('USCConverter 1.1', '<ref>USCConverter 1.1</ref>'), /plain/],
    ['foreign Dublin Core terms namespace', original.replace('http://purl.org/dc/terms/', 'urn:not-dcterms'), /namespace/],
    ['invalid editorial note topic', original.replace('<notes type="uscNote">\r\n<note topic="miscellaneous"', '<notes type="uscNote">\r\n<note topic="unknown"'), /identity or kind/],
    ['wrong edition', original.replace('Online@119-154', 'Online@119-142'), /metadata/],
    ['wrong numbered document', original.replace('<docNumber>50a', '<docNumber>50'), /metadata/],
    ['foreign appendix namespace', original.replace('<appendix>', '<appendix xmlns="urn:not-uslm">'), /namespace/],
    ['fabricated source owner', original.replace('<appendix>', '<appendix id="invention">'), /owner ID/],
    ['unexpected extra owner', original.replace('</appendix>', '<section><num>1</num></section></appendix>'), /structure/],
    ['duplicated appendix', original.replace('</uscDoc>', '<appendix/></uscDoc>'), /structure/],
    ['missing printed paragraph', original.replace('<p>Current\u2000through\u2000115–442</p>', ''), /structure/],
    ['DTD', original.replace('<uscDoc ', '<!DOCTYPE uscDoc><uscDoc '), /well formed/],
  ] as const)('rejects %s even with a fresh digest for modified bytes', (_label, changed, error) => {
    expect(rePin(changed)).toThrow(error);
  });
});
