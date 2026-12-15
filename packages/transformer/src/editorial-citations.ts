import { buildGovInfoPublicLawUrl, buildGovInfoStatuteUrl } from '@civic-source/shared';
import { findElements, getElementName, normalizedSourceText } from './xml-utils.js';

const ALLOWED = /^\/us\/(?:usc|pl|stat|act)(?:\/[A-Za-z0-9.\-–]+)+\/?$/;
const PUBLIC_LAW = /^\/us\/pl\/(\d+)\/(\d+)$/;
const STATUTE = /^\/us\/stat\/(\d+)\/(\d+)$/;
const TOKEN = /\uE000(\d+)\uE001/g;

function targetFor(href: string): string {
  if (!ALLOWED.test(href) || href.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('Unqualified editorial citation destination');
  }
  const law = PUBLIC_LAW.exec(href);
  if (law?.[1] && law[2]) return buildGovInfoPublicLawUrl(law[1], law[2]);
  const statute = STATUTE.exec(href);
  if (statute?.[1] && statute[2]) return buildGovInfoStatuteUrl(statute[1], statute[2]);
  return 'https://uscode.house.gov' + href.split('/').map(encodeURIComponent).join('/');
}

function literal(text: string): string {
  return text.replace(/[!-/:-@[-`{-~]/g, (char) => `&#${char.charCodeAt(0)};`);
}

function bindReferences(nodes: unknown[], links: string[]): unknown[] {
  return nodes.map((node) => {
    const name = getElementName(node);
    if (!name) return node;
    const el = findElements([node], name)[0];
    if (!el) return node;
    if (name === 'ref') {
      const text = normalizedSourceText(el.children);
      if (!text) throw new Error('Unqualified editorial citation label');
      const href = targetFor(el.attrs['@_href'] ?? '');
      const index = links.push(`[${literal(text)}](${href})`) - 1;
      return { '#text': `\uE000${index}\uE001` };
    }
    return { ...(node as Record<string, unknown>), [name]: bindReferences(el.children, links) };
  });
}

/** Render editorial text with narrowly validated official citation links. */
export function renderEditorialCitations(nodes: unknown[]): string {
  if (/[\uE000\uE001]/.test(normalizedSourceText(nodes))) throw new Error('Unqualified editorial citation source');
  const links: string[] = [];
  const projected = normalizedSourceText(bindReferences(nodes, links));
  const chunks: string[] = [];
  let pos = 0;
  for (const match of projected.matchAll(TOKEN)) {
    const start = match.index;
    const link = links[Number(match[1])];
    if (start === undefined || !link) throw new Error('Unqualified editorial citation binding');
    chunks.push(literal(projected.slice(pos, start)), link);
    pos = start + match[0].length;
  }
  chunks.push(literal(projected.slice(pos)));
  return chunks.join('');
}
