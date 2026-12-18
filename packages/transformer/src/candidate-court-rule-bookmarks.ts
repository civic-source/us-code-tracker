import { createHash } from 'node:crypto';
import { projectObservedPlainCourtRule } from './candidate-observed-court-rule.js';

type SourcePin = Parameters<typeof projectObservedPlainCourtRule>[1];
type Result = ReturnType<typeof projectObservedPlainCourtRule>;
type Content = Result['content'][number];
type Element = Exclude<Content, { text: string }>;
type Anchor = { slot: number; owner: string; identifier: string; label: string; id: string };
type Policy = {
  schema: 'usct.appendix-native-candidate-bookmarks/v1'; edition: string; memberSha256: string;
  observationSha256: string; route: string; owner: string; identifier: string; contextOwner: string;
  ordinal: number[]; bookmarks: Anchor[];
};
function need(ok: unknown, msg: string): asserts ok { if (!ok) throw new Error(msg); }
function exact(x: unknown, keys: string): boolean {
  return typeof x === 'object' && x !== null && !Array.isArray(x) && Object.keys(x).sort().join(',') === keys;
}
function element(n: Content | undefined, tag: string): Element {
  need(n && 'tag' in n && n.tag === tag, 'Wrong candidate native bookmark element');
  return n;
}

/** Isolated candidate-only path. Expected digest and plain route must come from separately trusted scope. */
export function projectCourtRuleWithCandidateBookmarks(
  native: string, sourcePin: SourcePin, selectedRoute: string,
  detachedPolicy: string, independentlyExpectedPolicySha256: string,
): Result {
  need(/^[a-f0-9]{64}$/.test(independentlyExpectedPolicySha256) && Buffer.byteLength(detachedPolicy) <= 4096 &&
    createHash('sha256').update(detachedPolicy).digest('hex') === independentlyExpectedPolicySha256,
    'Wrong detached candidate bookmark policy pin');
  const policy = JSON.parse(detachedPolicy) as Policy;
  need(JSON.stringify(policy) === detachedPolicy &&
    exact(policy, 'bookmarks,contextOwner,edition,identifier,memberSha256,observationSha256,ordinal,owner,route,schema') &&
    policy.schema === 'usct.appendix-native-candidate-bookmarks/v1' &&
    /^appendix\/pl-[1-9][0-9]*-[1-9][0-9]*\/title-18a\/criminal-procedure\/rule-[0-9]+\/$/.test(selectedRoute) &&
    policy.route === selectedRoute && selectedRoute.startsWith('appendix/' + sourcePin.edition.replace('Online@', 'pl-') + '/') &&
    sourcePin.shape === 'ordered-direct-subsections-and-inline-notes-v1' &&
    policy.edition === sourcePin.edition && policy.memberSha256 === sourcePin.memberSha256 &&
    policy.observationSha256 === sourcePin.observationSha256 && Array.isArray(policy.bookmarks) &&
    policy.bookmarks.length === 2, 'Wrong candidate bookmark scope');

  // No raw caller-supplied Content tree can be modified/approved here.
  const result = projectObservedPlainCourtRule(native, sourcePin);
  const source = result.source;
  const law = element(result.content[1], 'div');
  const coordinate = /^\/us\/usc\/t18a\/courtRules\/Crim\/rule([0-9]+)$/.exec(source.identifier);
  need(coordinate && selectedRoute.endsWith('/rule-' + coordinate[1] + '/') &&
    source.publisherId === policy.owner && source.identifier === policy.identifier &&
    source.contextOwner === policy.contextOwner && JSON.stringify(source.ordinal) === JSON.stringify(policy.ordinal) &&
    source.subsections?.length === 2 && law.attrs.class === 'operative' && law.children.length === 2 &&
    result.candidateOnly === true && result.releaseEligible === false,
    'Wrong candidate bookmark owner or native subsection census');

  const existing = new Set<string>();
  function examine(n: Content) {
    if ('text' in n) return;
    need(n.tag !== 'a' && !Object.hasOwn(n.attrs, 'href'), 'Candidate bookmarks cannot admit links');
    if (Object.hasOwn(n.attrs, 'id')) {
      const id = n.attrs.id;
      need(id && !existing.has(id), 'Duplicate existing candidate bookmark');
      existing.add(id);
    }
    n.children.forEach(examine);
  }
  result.content.forEach(examine);
  const members = source.subsections;
  const destinations = new Set<string>();
  const sections = law.children.map((item, index) => {
    const sourceChild = members[index];
    const expected = policy.bookmarks[index];
    const letter = index === 0 ? 'a' : 'b';
    need(expected && sourceChild && exact(expected, 'id,identifier,label,owner,slot') &&
      expected.slot === index + 3 && expected.owner === sourceChild.publisherId &&
      expected.identifier === sourceChild.identifier && expected.identifier === source.identifier + '/' + letter &&
      expected.label === sourceChild.label && expected.label === '(' + letter + ')' && expected.id === 'subsec-' + letter &&
      !existing.has(expected.id) && !destinations.has(expected.id), 'Wrong candidate bookmark slot or destination');
    const section = element(item, 'section');
    const head = element(section.children[0], 'h2');
    const token = head.children[0];
    const body = element(section.children[1], 'p');
    need(section.children.length === 2 && Object.keys(head.attrs).length === 0 && token && 'text' in token && token.text === expected.label,
      'Wrong candidate bookmark heading placement');
    destinations.add(expected.id);
    return { ...section, children: [{ ...head, attrs: { id: expected.id } }, body] };
  });
  return { ...result, content: result.content.map((item, index) => index === 1 ? { ...law, children: sections } : item) };
}
