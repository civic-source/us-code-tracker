/** Source-free bridge from the maintained preserveOrder XML parser's *validated*
 * unprefixed standalone XHTML table record. The caller must bind the original
 * owner/source and table path separately. Never use the prefix-stripped parser.
 * No CSS, arbitrary markup, namespace rebinding, text entity or role inference.
 * The small HTML projection is private evidence only, not the reader renderer.
 */
import { verifyPrivateNativeGrid } from './source-audit-native-grid-witness.js';

type RecordValue = Record<string, unknown>;
type Cell = { kind: 'td' | 'th'; rowSpan: number; colSpan: number };
type Group = { kind: 'thead' | 'tbody' | 'tfoot'; rows: Cell[][] };

const XHTML = 'http://www.w3.org/1999/xhtml';
const gap = /^[ \t\r\n]*$/;
const inline = new Set(['p', 'span', 'b', 'i', 'em', 'strong', 'sub', 'sup', 'br']);
const MAX_NODES = 4096;
const MAX_TEXT_BYTES = 32768;
function need(ok: unknown): asserts ok { if (!ok) throw new Error('private-xhtml-candidate-held'); }
function object(value: unknown): RecordValue {
  need(value && typeof value === 'object' && !Array.isArray(value));
  return value as RecordValue;
}
function element(value: unknown) {
  const node = object(value);
  const names = Object.keys(node).filter(k => k !== ':@');
  need(names.length === 1 && names[0] !== '#text');
  const kind = names[0]!;
  need(Array.isArray(node[kind]));
  const attrs = Object.hasOwn(node, ':@') ? object(node[':@']) : {};
  return { kind, children: node[kind] as unknown[], attrs };
}
function attributes(attrs: RecordValue, allowed: string[]) {
  need(Object.keys(attrs).every(k => allowed.includes(k)));
}
function span(attrs: RecordValue, key: string) {
  if (!Object.hasOwn(attrs, key)) return 1;
  const value = attrs[key];
  need(typeof value === 'string' && /^[1-9][0-9]?$/.exec(value)?.[0] === value);
  const n = Number(value);
  need(n <= 16);
  return n;
}
function lexicalText(node: unknown): string | undefined {
  const value = object(node);
  if (!Object.hasOwn(value, '#text')) return undefined;
  need(Object.keys(value).length === 1 && typeof value['#text'] === 'string');
  return value['#text'];
}
function tag(name: string, attrs: string, content: string) {
  return '<'+name+attrs+'>'+content+'</'+name+'>';
}

/** Narrow unprefixed XHTML geometry + private literal HTML, after the external
 * ET geometry pin matches. Attributes are exact native spans only. Text
 * containing entity syntax is held; cell content is NOT independently qualified.
 */
export function projectPrivateXhtmlCandidate(
  parsed: unknown, expectedRaw: Uint8Array, expectedSha256: string,
) {
  need(Array.isArray(parsed) && parsed.length === 1);
  let nodes = 0, bytes = 0;
  const tick = () => need(++nodes <= MAX_NODES);
  const readText = (value: string) => {
    bytes += Buffer.byteLength(value);
    // No XML entity normalization or escaped markup in this narrow profile.
    need(bytes <= MAX_TEXT_BYTES && !/[&<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value));
    return value;
  };
  function structures(children: unknown[]) {
    const result: ReturnType<typeof element>[] = [];
    for (const child of children) {
      tick();
      const text = lexicalText(child);
      if (text !== undefined) need(gap.test(readText(text)));
      else result.push(element(child));
    }
    return result;
  }
  function content(children: unknown[], depth = 0): string {
    need(depth <= 16);
    let html = '';
    for (const child of children) {
      tick();
      const text = lexicalText(child);
      if (text !== undefined) html += readText(text);
      else {
        const e = element(child);
        need(inline.has(e.kind));
        attributes(e.attrs, []);
        if (e.kind === 'br') {
          need(e.children.length === 0); html += '<br>';
        } else html += tag(e.kind, '', content(e.children, depth+1));
      }
    }
    return html;
  }
  const table = element(parsed[0]); tick();
  need(table.kind === 'table' && table.attrs['@_xmlns'] === XHTML);
  attributes(table.attrs, ['@_xmlns']);
  const groups: Group[] = [];
  const explicitColumnGroups: number[] = [];
  let captionPresent = false, html = '';
  for (const child of structures(table.children)) {
    if (child.kind === 'caption') {
      need(!captionPresent && !explicitColumnGroups.length && !groups.length);
      attributes(child.attrs, []); captionPresent = true;
      html += tag('caption', '', content(child.children));
    } else if (child.kind === 'colgroup') {
      need(!groups.length);
      attributes(child.attrs, ['@_span']);
      const cols = structures(child.children);
      let width = 0;
      if (cols.length) {
        need(!Object.hasOwn(child.attrs, '@_span'));
        let columns = '';
        for (const col of cols) {
          need(col.kind === 'col' && structures(col.children).length === 0);
          attributes(col.attrs, ['@_span']);
          const n = span(col.attrs, '@_span'); width += n;
          columns += '<col'+(Object.hasOwn(col.attrs, '@_span')?' span="'+n+'"':'')+'>';
        }
        html += tag('colgroup', '', columns);
      } else {
        width = span(child.attrs, '@_span');
        html += tag('colgroup', Object.hasOwn(child.attrs, '@_span')?' span="'+width+'"':'', '');
      }
      explicitColumnGroups.push(width);
    } else {
      need(child.kind === 'thead' || child.kind === 'tbody' || child.kind === 'tfoot');
      attributes(child.attrs, []);
      const rows: Cell[][] = [];
      let rowHtml = '';
      for (const row of structures(child.children)) {
        need(row.kind === 'tr'); attributes(row.attrs, []);
        const cells: Cell[] = [];
        let cellHtml = '';
        for (const cell of structures(row.children)) {
          need(cell.kind === 'td' || cell.kind === 'th');
          attributes(cell.attrs, ['@_rowspan','@_colspan']);
          const rowSpan = span(cell.attrs, '@_rowspan'), colSpan = span(cell.attrs, '@_colspan');
          cells.push({kind:cell.kind,rowSpan,colSpan});
          const attrs = (Object.hasOwn(cell.attrs,'@_rowspan')?' rowspan="'+rowSpan+'"':'')+
            (Object.hasOwn(cell.attrs,'@_colspan')?' colspan="'+colSpan+'"':'');
          cellHtml += tag(cell.kind, attrs, content(cell.children));
        }
        rows.push(cells); rowHtml += tag('tr','',cellHtml);
      }
      groups.push({kind:child.kind,rows}); html += tag(child.kind,'',rowHtml);
    }
  }
  const candidate = { captionPresent, explicitColumnGroups, groups };
  const witness = verifyPrivateNativeGrid(candidate, expectedRaw, expectedSha256);
  return { candidate, privateHtml: tag('table','',html), witness, contentQualified: false, roleQualified: false };
}
