// Internal native court-rule role validator and Credit atom projection, not source admission.
const USLM = '{http://xml.house.gov/schemas/uslm/1.0}';
export type Attrs = Record<string, string>;
export type Native = { qname: string; attrs: Attrs; children: Native[]; text: string|null; tail: string|null };
export type Content = { text: string } | { tag: string; attrs: Attrs; children: Content[] };

function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const node = (tag: string, attrs: Attrs, ...children: Content[]): Content => ({ tag, attrs, children });
const text = (value: string): Content => ({ text: value });

export const checkCourtRuleNative = (n: Native | undefined, name: string, keys: string[], tail: string|null) => {
  need(n && n.qname === USLM + name &&
    Object.keys(n.attrs).sort().join(' ') === [...keys].sort().join(' ') && n.tail === tail &&
    Array.isArray(n.children), 'Unsupported native court-rule ' + name + ' shape');
  return n;
};
export const leafCourtRuleNative = (n: Native | undefined, name: string, keys: string[], tail: string|null) => {
  const item = checkCourtRuleNative(n, name, keys, tail);
  need(item.children.length === 0 && typeof item.text === 'string' && item.text.trim(),
    'Unsupported native court-rule leaf ' + name);
  return item.text as string;
};

export function projectCourtRuleCredit(credit: Native | undefined, repeatedCredit: boolean,
    addId: (id: string | undefined) => string) {
  const signature = checkCourtRuleNative(credit, 'sourceCredit', ['id'], '\n');
  const creditId = addId(signature.attrs.id);
  const dateCount = signature.children.length;
  need(typeof signature.text === 'string' && (repeatedCredit
    ? signature.text === '(As amended ' && dateCount >= 4 && dateCount <= 14 && dateCount % 2 === 0
    : signature.text.trim() && signature.children.length === 2), 'Unsupported native court-rule Credit atoms');
  const dates = signature.children.flatMap((item, i) => {
    const tail = repeatedCredit
      ? (i === dateCount - 1 ? '.)' : i % 2 === 0 ? ', eff. ' : '; ')
      : (i === 0 ? ', eff. ' : '.)');
    const literal = leafCourtRuleNative(item, 'date', ['date'], tail);
    const iso = item.attrs.date ?? '';
    const instant = new Date(iso);
    need(/^\d{4}-\d\d-\d\d$/.test(iso) && Number.isFinite(+instant) &&
      instant.toISOString().slice(0, 10) === iso, 'Invalid native court-rule Credit date');
    return [node('time', { datetime: iso }, text(literal)), text(tail)];
  });
  return { creditId, creditNode: node('p', { class: 'source-credit' }, text(signature.text), ...dates) };
}
