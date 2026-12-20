import { createHash } from 'node:crypto';

// Used only by the isolated static test host, never by a maintained route/launcher.
export function stagedRule2Layout(source: string): string {
  // These fixture transports are pinned to historical source bytes. Only the two
  // exactly reviewed maintained guard changes may be reversed in this test host.
  const historicalSha = '8b1b20dd141b3a05ccbb7394d54d4fcb6e52d2d07b2efc2065bdb70037b11cb8';
  const reviewedSha = '644b2a40a196e82c5c8de111bcf0143a5d419be5919821c9290b606ad8bd317a';
  const historicalEdition = '^pl-[1-9][0-9]*-[1-9][0-9]*$';
  const reviewedEdition = '^pl-[1-9][0-9]*-[1-9][0-9]*(?:not[1-9][0-9]*(?:and[1-9][0-9]*)*)?$';
  const reviewedRule27Sha = '42c73ac539438a31862930da29d1ebb2edaf1f752bce046090fdae63034b9372';
  const historicalAppendixGate = "          || (!/^appendix\\/pl-[0-9]+-[0-9]+\\/title-[a-z0-9]+\\/[a-z0-9-]+\\/rule-[a-z0-9-]+\\/$/.test(key) && !decimal)) {";
  const reviewedAppendixGate = "          || (!/^title-[a-z0-9]+\\/[a-z0-9-]+\\/rule-[a-z0-9-]+\\/$/.test(key.slice(('appendix/' + edition + '/').length)) && !decimal)) {";
  const digest = (raw: string) => createHash('sha256').update(raw).digest('hex');
  let staged = source;
  if (digest(staged) === reviewedRule27Sha) {
    if (staged.split(reviewedAppendixGate).length !== 2) throw new Error('Protected PrivateOwnerLayout drift');
    staged = staged.replace(reviewedAppendixGate, () => historicalAppendixGate);
    if (digest(staged) !== reviewedSha) throw new Error('Protected PrivateOwnerLayout drift');
  }
  if (digest(staged) === reviewedSha) {
    if (staged.split(reviewedEdition).length !== 2) throw new Error('Protected PrivateOwnerLayout drift');
    staged = staged.replace(reviewedEdition, () => historicalEdition);
  }
  if (createHash('sha256').update(staged).digest('hex') !== historicalSha) {
    throw new Error('Protected PrivateOwnerLayout drift');
  }
  const once = (at: string, to: string) => {
    if (staged.split(at).length !== 2) throw new Error('Private Rule 2 layout boundary drift');
    staged = staged.replace(at, () => to);
  };
  once('  sourceChapterSearchProof?:', [
    '  sourceAppendixOwnerProof?: Readonly<{ token: symbol; edition: string; route: string; selected: Entry;',
    '    approvedRoutes: Readonly<Record<string, ApprovedEntry>>; content: Content[] }>;',
    '  sourceChapterSearchProof?:',
  ].join('\n'));
  once('const normalKeys = singleFrame ?', [
    "const appendixOwnerProofRequested = Object.hasOwn(props, 'sourceAppendixOwnerProof');",
    'const normalKeys = (singleFrame || appendixOwnerProofRequested) ?',
  ].join('\n'));
  once('frameKeys + (sourceChapterSearchRequested ?', [
    "frameKeys + (appendixOwnerProofRequested ? ',sourceAppendixOwnerProof' : '')",
    '    + (sourceChapterSearchRequested ?',
  ].join('\n'));
  once('const chapterFrame = props.readerFrame', [
    'const appendixOwnerProof = props.sourceAppendixOwnerProof;',
    'if (appendixOwnerProofRequested && (hasReaderFrame || sourceNotesRequested || sourceDatedHeadingRequested',
    '    || sourceChapterSearchRequested || navigation !== undefined || peerRoute !== undefined',
    "    || !appendixOwnerProof || !safeKeys(appendixOwnerProof, 'approvedRoutes,content,edition,route,selected,token')",
    "    || appendixOwnerProof.token !== Symbol.for('usct.test-only-installed-appendix-owner/v1')",
    '    || appendixOwnerProof.route !== route || appendixOwnerProof.edition !== edition',
    '    || appendixOwnerProof.selected !== selected || appendixOwnerProof.content !== content',
    '    || appendixOwnerProof.approvedRoutes !== approvedRoutes || !safeKeys(approvedRoutes, route)',
    "    || selected?.role !== 'appendix-rule' || Astro.url.pathname !== base + route)) {",
    "  throw new Error('Invalid installed private appendix owner proof');",
    '}',
    'const chapterFrame = props.readerFrame',
  ].join('\n'));
  once('} else if (!singleFrame) {\n  if (typeof peerRoute',
    '} else if (!singleFrame && !appendixOwnerProofRequested) {\n  if (typeof peerRoute');
  once("if (sourceChapterSearchRequested && Object.hasOwn(node.attrs, 'data-pagefind-body'))",
    "if ((sourceChapterSearchRequested || appendixOwnerProofRequested) && Object.hasOwn(node.attrs, 'data-pagefind-body'))");
  once("    if (node.tag === 'a' && (lane.anchor", [
    "    if (appendixOwnerProofRequested && node.tag === 'a') throw new Error('Unexpected link in private appendix singleton');",
    "    if (node.tag === 'a' && (lane.anchor",
  ].join('\n'));
  once("<article data-pagefind-body={sourceChapterSearchRequested ? '' : undefined}", [
    "<article data-pagefind-body={sourceChapterSearchRequested ? '' : undefined}",
    "        data-pagefind-ignore={appendixOwnerProofRequested ? 'all' : undefined}",
  ].join('\n'));
  return staged;
}

/** One current retained fixture; never a maintained app or generic edition grant. */
export function stagedLatestRule2Layout(source: string): string {
  let staged = stagedRule2Layout(source);
  if (createHash('sha256').update(staged).digest('hex') !==
      '2bc1d94eb2cfaa00a3c9404577c6bc383819fa29bdfcadacbae05e848e852cb1') {
    throw new Error('Historical staged Rule 2 layout drift');
  }
  const once = (at: string, to: string) => {
    if (staged.split(at).length !== 2) throw new Error('Latest Rule 2 staged layout boundary drift');
    staged = staged.replace(at, () => to);
  };
  const edition = "if (!/^pl-[1-9][0-9]*-[1-9][0-9]*$/.test(edition)) throw new Error('Invalid candidate edition');";
  const allowed = "const latestRule2Route = 'appendix/pl-119-162not155/title-18a/criminal-procedure/rule-2/';\nconst latestRule2 = appendixOwnerProofRequested && edition === 'pl-119-162not155' && route === latestRule2Route\n  && selected?.identifier === '/us/usc/t18a/courtRules/Crim/rule2'\n  && selected?.memberSha256 === '06bbd4cf1ce9b567d85a5a34a723fd00d2f94c2b8830750b9ab1af7b52bde388';";
  once(edition, allowed + '\n' + edition.replace('if (!', 'if (!latestRule2 && !'));
  const bound = "          || (!/^appendix\\/pl-[0-9]+-[0-9]+\\/title-[a-z0-9]+\\/[a-z0-9-]+\\/rule-[a-z0-9-]+\\/$/.test(key) && !decimal)) {";
  once(bound, bound.replace('&& !decimal))', '&& !decimal && !(latestRule2 && key === latestRule2Route)))'));
  if (createHash('sha256').update(staged).digest('hex') !==
      'f8edad73cccf6bd22f36c5564a355dc5f12075fa1f83d2894f107a499a9817d6') {
    throw new Error('Latest staged Rule 2 layout drift');
  }
  return staged;
}

/** Closed, test-only stage for the two reviewed current Appendix packets. */
export function stagedLatestAppendixPairLayout(source: string): string {
  let staged = stagedLatestRule2Layout(source);
  const once = (at: string, to: string) => {
    if (staged.split(at).length !== 2) throw new Error('Latest Appendix pair layout boundary drift');
    staged = staged.replace(at, () => to);
  };
  once("const latestRule2Route = 'appendix/pl-119-162not155/title-18a/criminal-procedure/rule-2/';", [
    "const latestRule8Route = 'appendix/pl-119-162not155/title-18a/criminal-procedure/rule-8/';",
    "const isLatestRule8 = route === latestRule8Route;",
    "const latestRule2Route = isLatestRule8 ? latestRule8Route : 'appendix/pl-119-162not155/title-18a/criminal-procedure/rule-2/';",
  ].join('\n'));
  once("  && selected?.identifier === '/us/usc/t18a/courtRules/Crim/rule2'", [
    "  && selected?.identifier === (isLatestRule8 ? '/us/usc/t18a/courtRules/Crim/rule8' : '/us/usc/t18a/courtRules/Crim/rule2')",
    "  && selected?.owner === (isLatestRule8 ? 'id976a10d3-f306-11f1-9eac-8d1822c3cc36' : 'id975e29e2-f306-11f1-9eac-8d1822c3cc36')",
  ].join('\n'));
  if (createHash('sha256').update(staged).digest('hex') !== '156b236143dbb0dd2a1856233fb3d6d03e598d8e8049700ce667e6be2a3e079b') {
    throw new Error('Latest staged Appendix pair layout drift');
  }
  return staged;
}
