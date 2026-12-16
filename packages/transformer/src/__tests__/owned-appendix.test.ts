import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { projectOwnedAppendixNotice, type AppendixNoticePin } from '../owned-appendix.js';

// Exact bytes of OLRC PL119-154 all-title ZIP member usc50A.xml, including line endings.
// Keep encoded so a Git checkout cannot normalize independently pinned publisher bytes.
const source = Buffer.from('PD94bWwtc3R5bGVzaGVldCB0eXBlPSJ0ZXh0L2NzcyIgaHJlZj0idXNjdGl0bGUuY3NzIj8+DQo8dXNjRG9jIHhzaTpzY2hlbWFMb2NhdGlvbj0iaHR0cDovL3htbC5ob3VzZS5nb3Yvc2NoZW1hcy91c2xtLzEuMCBVU0xNLTEuMC4xNS54c2QiIHhtbG5zPSJodHRwOi8veG1sLmhvdXNlLmdvdi9zY2hlbWFzL3VzbG0vMS4wIiAgeG1sbnM6eHNpPSJodHRwOi8vd3d3LnczLm9yZy8yMDAxL1hNTFNjaGVtYS1pbnN0YW5jZSIgIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyIgeG1sbnM6ZGN0ZXJtcz0iaHR0cDovL3B1cmwub3JnL2RjL3Rlcm1zLyIgeG1sOmxhbmc9ImVuIiA+DQo8bWV0YT4NCiAgPGRjOnRpdGxlPlRpdGxlIDUwIEFwcGVuZGl4PC9kYzp0aXRsZT4NCiAgPGRjOnR5cGU+VVNDVGl0bGVBcHBlbmRpeDwvZGM6dHlwZT4NCiAgPGRvY051bWJlcj41MGE8L2RvY051bWJlcj4NCiAgPGRvY1B1YmxpY2F0aW9uTmFtZT5PbmxpbmVAMTE5LTE1NDwvZG9jUHVibGljYXRpb25OYW1lPgogIDxwcm9wZXJ0eSByb2xlPSJpcy1wb3NpdGl2ZS1sYXciPm5vPC9wcm9wZXJ0eT4NCiAgPGRjOnB1Ymxpc2hlcj5PTFJDPC9kYzpwdWJsaXNoZXI+DQogIDxkY3Rlcm1zOmNyZWF0ZWQ+MjAxNS0xMS0zMFQxMTozMjo0ODwvZGN0ZXJtczpjcmVhdGVkPg0KICA8ZGM6Y3JlYXRvcj5VU0NDb252ZXJ0ZXIgMS4xPC9kYzpjcmVhdG9yPg0KPC9tZXRhPg0KPGFwcGVuZGl4PjxudW0gdmFsdWU9IjUwYSI+VGl0bGUgNTDigJRBUFBFTkRJWDwvbnVtPjxoZWFkaW5nPldBUiBBTkQgTkFUSU9OQUwgREVGRU5TRSBbRUxJTUlOQVRFRF0gQ3VycmVudOKAgHRocm91Z2jigIAxMTTigJM4NnUxPC9oZWFkaW5nPg0KPG5vdGUgdG9waWM9Im1pc2NlbGxhbmVvdXMiPjxwPkN1cnJlbnTigIB0aHJvdWdo4oCAMTE14oCTNDQyPC9wPjwvbm90ZT4NCjxub3RlcyB0eXBlPSJ1c2NOb3RlIj4NCjxub3RlIHRvcGljPSJtaXNjZWxsYW5lb3VzIg0KIGNsYXNzPSIiPjxwIHN0eWxlPSItdXNsbS1sYzpJMjEiIGNsYXNzPSJpbmRlbnQwIj5UaXRsZSA1MCwgQXBwZW5kaXgsIFdhciBhbmQgTmF0aW9uYWwgRGVmZW5zZSwgaGFzIGJlZW4gZWxpbWluYXRlZC4gRm9yIGRpc3Bvc2l0aW9uIG9mIHByb3Zpc2lvbnMgb2YgZm9ybWVyIFRpdGxlIDUwLCBBcHBlbmRpeCwgaW4gVGl0bGUgNTAsIFdhciBhbmQgTmF0aW9uYWwgRGVmZW5zZSwgYW5kIG90aGVyIHRpdGxlcywgc2VlIFRhYmxlIElJIGFuZCBlZGl0b3JpYWwgbm90ZXMgc2V0IG91dCBwcmVjZWRpbmcgc2VjdGlvbiAxIG9mIFRpdGxlIDUwLiBQcm92aXNpb25zIHRoYXQgYXBwZWFyZWQgdW5kZXIgdGhlIGhlYWRpbmcg4oCcUHJvY2xhbWF0aW9ucywgRXhlY3V0aXZlIE9yZGVycywgSm9pbnQgUmVzb2x1dGlvbnMgYW5kIFRyZWF0aWVzIFJlc3BlY3RpbmcgV2FyLCBOZXV0cmFsaXR5IGFuZCBQZWFjZeKAnSBpbiBtYXRlcmlhbCBwcmVjZWRpbmcgc2VjdGlvbiAxIG9mIFRpdGxlIDUwLCBBcHBlbmRpeCwgY2FuIGJlIGZvdW5kIHVuZGVyIHRoZSBzYW1lIGhlYWRpbmcgaW4gbWF0ZXJpYWwgcHJlY2VkaW5nIHNlY3Rpb24gMSBvZiBUaXRsZSA1MC48L3A+DQo8L25vdGU+DQo8L25vdGVzPg0KPC9hcHBlbmRpeD4NCjwvdXNjRG9jPg==', 'base64');
const pin: AppendixNoticePin = {
  edition: 'Online@119-154',
  memberName: 'usc50A.xml',
  memberBytes: 1627,
  memberSha256: 'bd9b68af0fcc8d90752ab1c7a7792fdccb3fddaec4e89f3e9672e36c5624c62b',
};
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
