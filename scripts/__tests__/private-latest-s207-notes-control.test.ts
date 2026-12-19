import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// Independent ElementTree projection of the exact OLRC PL 119-162 except 155 usc09.xml
// member. This is public source evidence, not a route/Notes grant or a capsule.
const model = "{\"owner\":\"id7ca58200-76cd-11f0-b8ae-e369934592a4\",\"identifier\":\"/us/usc/t9/s207\",\"edition\":\"PL 119-162not155\",\"memberSha256\":\"3745b8ab3e76a6e7626c9000abd8c2471954fb62f75da80b06eaa231640e6b58\",\"chapterIdentifier\":\"/us/usc/t9/ch2\",\"chapterId\":\"id7ca310dd-76cd-11f0-b8ae-e369934592a4\",\"wrapper\":\"id7ca58202-76cd-11f0-b8ae-e369934592a4\",\"notes\":[{\"id\":\"id7ca58203-76cd-11f0-b8ae-e369934592a4\",\"topic\":\"statutoryNotes\",\"publisherRole\":\"crossHeading\",\"heading\":{\"level\":3,\"text\":\"Statutory Notes and Related Subsidiaries\",\"strong\":true},\"paragraph\":null},{\"id\":\"id7ca58204-76cd-11f0-b8ae-e369934592a4\",\"topic\":\"effectiveDate\",\"publisherRole\":null,\"heading\":{\"level\":4,\"text\":\"Effective Date\",\"strong\":false},\"paragraph\":[{\"kind\":\"text\",\"text\":\"Section effective upon the entry into force of the Convention on Recognition and Enforcement of Foreign Arbitral Awards with respect to the United States (\"},{\"kind\":\"date\",\"iso\":\"1970-12-29\",\"text\":\"Dec. 29, 1970\"},{\"kind\":\"text\",\"text\":\"), see \"},{\"kind\":\"locator\",\"locator\":\"/us/pl/91/368/s4\",\"text\":\"section 4 of Pub. L. 91–368\"},{\"kind\":\"text\",\"text\":\", set out as a note under \"},{\"kind\":\"locator\",\"locator\":\"/us/usc/t9/s201\",\"text\":\"section 201 of this title\"},{\"kind\":\"text\",\"text\":\".\"}]}],\"titleId\":\"id7c9e5670-76cd-11f0-b8ae-e369934592a4\",\"wrapperSlot\":4}";
const modelSha = 'ee5fdf2092c16254b3eeb2e980d9ceb5cf8ca568326514398aa59b064cecf8e3';

it('preserves the exact OLRC suffix through source Notes identity checks without issuing a grant', () => {
  expect(createHash('sha256').update(model).digest('hex')).toBe(modelSha);
  const launcher = fileURLToPath(new URL('../render-private-reader-capsule.py', import.meta.url));
  const py = `
import json, runpy, sys
f = runpy.run_path(sys.argv[1])
m = sys.stdin.buffer.read(8193)
model = json.loads(m)
sha = f['digest']
wire = f['source_notes_model_wire']
r = wire(dict(schema='usct.owned-complete-ordered-notes/v1',memberSha256=model['memberSha256'],
 inventorySha256='232ee88c9f231db8696cbbd2e8d764eaa39b79fb2d1ba4006c0db77f1e23a5bb',
 title='9',edition=model['edition'],owners=[dict(owner=model['owner'],projectionSha256=sha(m))]))
k = ('owner','identifier','memberSha256')
route = 'statute/title-9/chapter-2/section-207/'
ctx = {x:model[x] for x in ('memberSha256','chapterIdentifier','chapterId','titleId')}
ctx.update(edition='pl-119-162not155',owners=[dict(owner=model['owner'],route=route,
 identifier=model['identifier'],bodySha256='0'*64)])
cap = dict(schema=f['CHAPTER_SCHEMA'],bodies={route:dict(route=route,base=f['BASE'],edition=ctx['edition'],
 selected={x:model[x] for x in k},content=[])})
for candidate in (r,b''):
 try:
  f['admitted_source_notes'](cap,ctx,candidate,sha(r),m)
 except ValueError as e:
  print(str(e))
 else:
  raise AssertionError('No independently verified body means no Notes grant')
`;
  const result = spawnSync('python3', ['-I', '-S', '-BO', '-c', py, launcher],
    { input: model, encoding: 'utf8', timeout: 3000, maxBuffer: 16384 });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.trim().split('\n')).toEqual([
    'source Notes rendered owner differs',
    'independent source Notes receipt or chapter frame differs',
  ]);
});
