import { createHash } from 'node:crypto';

const withdrawnBodies: Readonly<Record<string, string>> = {
  '19': 'cf04aa1fc998cdc29a9c104cdf8ed6c4a8a8060168e725960fb76a78791aee8c',
  '111': 'd4389429bc09fe0de204a8593059176e6b25073cb6a6c24be2280b4e01efff37',
  '1001': '761c9c6ba676a4b5dd95855ef46cbf3caefa70733fef724aad9aa351d2065898',
};

const normalizeBody = (body: string) => body.replace(/\r\n/g, '\n')
  .replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '').trim();
const normalizedBodySha256 = (body: string) => createHash('sha256').update(normalizeBody(body)).digest('hex');

/** Withhold reproduced faulty bodies even after metadata-only publications; see ADR0002. */
export function requiresCurrentSourceFallback(options: {
  dataCommit: string; title: string; section: string; body: string;
}): boolean {
  const withdrawnDigest = withdrawnBodies[options.section];
  if (options.title !== '18' || !withdrawnDigest) return false;
  if (options.dataCommit === '7297bf86fe00c0f850e1da9df5af5a03383fea70') return true;
  return normalizedBodySha256(options.body) === withdrawnDigest;
}

const incomplete521 = {
  reason: 'The rendering omitted the lead definition of “criminal street gang” and the definition of “State” in subsection (a).',
  officialUrl: 'https://uscode.house.gov/us/usc/119-142/t18/s521/',
  // Preserve the actual accepted page's old anchors as notice targets, not statute text.
  bookmarks: [
    "-521-criminal-street-gangs",
    "subsec-a",
    "subsec-a-A",
    "subsec-a-B",
    "subsec-a-C",
    "subsec-b",
    "subsec-c",
    "subsec-c-1",
    "subsec-c-2",
    "subsec-c-3",
    "subsec-c-4",
    "subsec-d",
    "subsec-d-1",
    "subsec-d-2",
    "subsec-d-3",
    "subsec-d-3-A",
    "subsec-d-3-B",
    "subsec-d-3-B-i",
    "subsec-d-3-B-ii",
    "subsec-d-3-C",
    "subsec-d-3-D",
    "source-credit"
  ],
} as const;

/** This same-edition mitigation is not source repair or a new publication. */
export function editionBoundSourceWithdrawal(options: {
  dataCommit: string; acceptedTag: string; edition: string; sourcePath: string;
  title: string; section: string; body: string;
}) {
  if (options.dataCommit === '7297bf86fe00c0f850e1da9df5af5a03383fea70'
      && options.acceptedTag === 'pl-119-142' && options.edition === 'PL 119-142'
      && options.title === '18' && options.section === '521'
      && options.sourcePath === 'statutes/title-18/chapter-26/section-521.md'
      && normalizedBodySha256(options.body) === '551de28c197fa2f31738d1bc554375c6e9a5ec02b4b84efc2cfdf390d0acc2e7') {
    return incomplete521;
  }
  return null;
}
