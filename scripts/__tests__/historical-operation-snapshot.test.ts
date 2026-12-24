import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, openSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProvisionVersionSchema, SourceReleaseSchema } from '@civic-source/types';
import { describe, expect, it, vi } from 'vitest';

const invented = vi.hoisted(() => {
  const recipe = 'e'.repeat(64);
  const sources = ['pl-119-73', 'pl-119-142'].map((releaseId, i) => ({
    releaseId, publisherEdition: 'invented '+releaseId, publisher: 'invented publisher',
    requestedUrl: 'https://example.invalid/'+releaseId, finalUrl: 'https://example.invalid/'+releaseId,
    retrievedAt: '2026-01-01T00:00:00.000Z', canonicalProvisionCount: 1399,
    archive: {sha256: (i ? 'a' : 'b').repeat(64), byteLength: 100},
    member: {sha256: (i ? 'c' : 'd').repeat(64), byteLength: 50},
  }));
  return { recipe, sources };
});
// These mocks prevent even importing real retained materializations/pins or
// reading actual recipe inputs. The registry parser, record schemas, witness
// hash validations and workbench admission below are the maintained code.
vi.mock('../../data/olrc-history-pilot/materializations.json', () => ({
  default: {records:[{version:{sourceQualification:{recipeSha256:invented.recipe}}}]},
}));
vi.mock('../lib/olrc-historical-sources.js', () => ({historicalSourcePins: invented.sources}));
vi.mock('../lib/olrc-history-materialize.js', () => ({historicalRecipeDigest: async()=>invented.recipe}));
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {...fs, openSync: vi.fn(fs.openSync)};
});

import { withHistoricalRegistry } from '../lib/historical-qualification.js';
import { CanonicalWorkbenchCatalog } from '../lib/workbench-catalog.js';
import { withGenuineHistoricalSources } from '../lib/genuine-history-catalog.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
function makeFixture() {
  const root=mkdtempSync(join(tmpdir(),'invented-history-operation-'));
  const directory=join(root,'data/olrc-history-pilot');
  mkdirSync(join(directory,'witnesses'),{recursive:true});
  writeFileSync(join(root,'pnpm-lock.yaml'),'invented');
  const rows = invented.sources.flatMap(source => ['1001','111','1114'].map(section => {
    const bodyMarkdown = 'Invented body '+source.releaseId+' '+section;
    const renderedHtml = '<p>'+bodyMarkdown+'</p>';
    const witness = JSON.stringify({accepted:true,source_xml_sha256:source.member.sha256,html_sha256:hash(renderedHtml)});
    const sourceQualification = {
      schemaVersion:'usct.historical-source-qualification/v1',releaseId:source.releaseId,
      archiveSha256:source.archive.sha256,memberName:'usc18.xml',memberSha256:source.member.sha256,
      sectionIdentifier:'/us/usc/t18/s'+section,recipeSha256:invented.recipe,
      markdownSha256:hash(bodyMarkdown),htmlSha256:hash(renderedHtml),witnessSha256:hash(witness),
      scope:'text-lanes-and-list-placement-v1',
    };
    const version=ProvisionVersionSchema.parse({
      provisionVersionId:'pv-olrc-pilot-'+hash(JSON.stringify(sourceQualification)),provisionId:'prov-18-'+section,
      normalizedContentHash:hash(bodyMarkdown),normalizationVersion:'invented-normalization',
      uslmIdentifier:sourceQualification.sectionIdentifier,uscTitle:'18',uscChapter:'1',uscSection:section,
      heading:'Invented heading',status:'active',bodyMarkdown,renderedHtml,sourceQualification,
    });
    writeFileSync(join(directory,'witnesses',source.releaseId+'-'+section+'-witness.json'),witness);
    return {version,recordSha256:hash(JSON.stringify(version))};
  }));
  const materializations=JSON.stringify({schemaVersion:'usct.historical-materializations/v1',records:rows});
  const qualifications=JSON.stringify({schemaVersion:'usct.reviewed-history-materializations/v1',
    records:rows.map(({version,recordSha256})=>({provisionVersionId:version.provisionVersionId,
      recordSha256,sourceQualification:version.sourceQualification}))});
  writeFileSync(join(directory,'materializations.json'),materializations);
  writeFileSync(join(directory,'qualification.json'),qualifications);
  writeFileSync(join(directory,'generations.json'), JSON.stringify({
    schemaVersion:'usct.historical-generations/v1',
    generations:[{recipeSha256:invented.recipe,materializationsSha256:hash(materializations),qualificationSha256:hash(qualifications)}],
    active:Object.fromEntries(invented.sources.map(s=>[s.releaseId,invented.recipe])),
  }));
  return {root,directory};
}
function opens(path: string) {
  return vi.mocked(openSync).mock.calls.filter(call=>String(call[0]).endsWith(path)).length;
}
async function withFixture(run: (directory:string)=>Promise<void>|void) {
  const {root,directory}=makeFixture();
  const cwd=vi.spyOn(process,'cwd').mockReturnValue(root);
  vi.mocked(openSync).mockClear();
  try {await run(directory);}
  finally {cwd.mockRestore();rmSync(root,{recursive:true,force:true});}
}

describe('invented operation-local verified historical registry',()=>{
  it('loads and validates once per compose and once per fresh atomic admission',async()=>{
    await withFixture(async()=>{
      const catalog=new CanonicalWorkbenchCatalog();
      const legacy = {releaseId:'pl-119-73',publisherReleaseLabel:'legacy invented',
        releaseSegment:'partial invented cohort',congress:119,lawIdentifier:'73',snapshotIds:[],
        coverageId:'legacy-coverage',manifestDigest:'1'.repeat(64),observedAt:'2026-01-01T00:00:00.000Z',legacyDerived:true};
      expect(catalog.ingestBundle({releases:[SourceReleaseSchema.parse(legacy)]}).ok).toBe(true);
      const legacyAccepted=catalog.getSnapshot().releases[0];
      expect(opens('/generations.json')).toBe(1);
      const snapshot=catalog.getSnapshot();
      const pending=withGenuineHistoricalSources(snapshot);
      snapshot.releases[0]!.publisherReleaseLabel='invented post-invocation mutation';
      const composed=await pending;
      if(!composed.ok)throw composed.error;
      expect(composed.value.releases.find(r=>r.releaseId===legacy.releaseId)).toEqual(legacyAccepted);
      expect(opens('/generations.json')).toBe(2);
      expect(composed.value.provisionVersions).toHaveLength(6);
      expect(catalog.ingestBundle(composed.value).ok).toBe(true);
      expect(opens('/generations.json')).toBe(3);
      expect(opens('/qualification.json')).toBe(3);
      expect(catalog.getSnapshot().releases.find(r=>r.releaseId===legacy.releaseId)).toEqual(legacyAccepted);
      // Cross-collection membership still fails without partial state.
      const altered=structuredClone(composed.value);
      altered.memberships[0]!.sourceReleaseId=altered.memberships[3]!.sourceReleaseId;
      const rejected=new CanonicalWorkbenchCatalog();
      expect(rejected.ingestBundle(altered).ok).toBe(false);
      expect(rejected.getSnapshot().provisionVersions).toHaveLength(0);
      expect(opens('/generations.json')).toBe(4);
    });
  });
  it('private snapshot cannot be mutated, escaped, or reused after corrupt new ingress',async()=>{
    await withFixture(async directory=>{
      let escaped:(()=>unknown)|undefined;
      withHistoricalRegistry(review=>{
        const v=review.versions()[0]!;
        v.bodyMarkdown='invented tampered';
        expect(()=>review.requireQualification(v)).toThrow();
        expect(()=>review.requireQualification(review.versions()[0]!)).not.toThrow();
        const collection=review.collectionIdentity(invented.sources[0]!.releaseId);
        collection.releaseId='invented fake';
        expect(review.collectionIdentity(invented.sources[0]!.releaseId).releaseId).not.toBe(collection.releaseId);
        escaped=()=>review.versions();
      });
      expect(escaped).toBeDefined();
      expect(escaped!).toThrow('Historical registry operation ended');
      expect(opens('/generations.json')).toBe(1);
      const composed=await withGenuineHistoricalSources(new CanonicalWorkbenchCatalog().getSnapshot());
      if(!composed.ok)throw composed.error;
      writeFileSync(join(directory,'witnesses/pl-119-73-111-witness.json'),'{}');
      const rejected=new CanonicalWorkbenchCatalog();
      expect(rejected.ingestBundle(composed.value).ok).toBe(false);
      expect(rejected.getSnapshot().provisionVersions).toHaveLength(0);
      expect(opens('/generations.json')).toBe(3);
    });
  });
});
