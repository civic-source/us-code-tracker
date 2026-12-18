import { createHash } from 'node:crypto';

// Used only by the isolated static test host, never by a maintained route/launcher.
export function stagedRule2Layout(source: string): string {
  if (createHash('sha256').update(source).digest('hex') !==
      '8b1b20dd141b3a05ccbb7394d54d4fcb6e52d2d07b2efc2065bdb70037b11cb8') {
    throw new Error('Protected PrivateOwnerLayout drift');
  }
  let staged = source;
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
