import { GOVINFO_BASE_URL } from '@civic-source/shared';

interface ScannedPageSeries {
  pdf: string;
  firstNumberedSheet: number;
  lastSuffix: number;
}

/** Only individual series whose printed labels were verified against the actual GovInfo scan. */
const scannedPageSeries = new Map<string, ScannedPageSeries>([
  ['100/3207', {
    pdf: `${GOVINFO_BASE_URL}/content/pkg/STATUTE-100/pdf/STATUTE-100-Pg3207.pdf`,
    firstNumberedSheet: 2,
    lastSuffix: 192,
  }],
]);

function verifiedPdfPage(volume: string, page: string, suffix: string): string | null {
  const series = scannedPageSeries.get(`${volume}/${page}`);
  const number = Number(suffix);
  if (!series || !/^[1-9]\d*$/.test(suffix) || number > series.lastSuffix) return null;
  return `${series.pdf}#page=${series.firstNumberedSheet + number - 1}`;
}

/** Upgrade old GovInfo law routes and only narrow a Statutes link when the printed label agrees. */
export function repairGovInfoSourceCreditHref(href: string, label: string): string {
  if (!href.startsWith(`${GOVINFO_BASE_URL}/link/`)) return href;
  const path = href.slice(GOVINFO_BASE_URL.length);
  const law = /^\/link\/plaw\/([1-9]\d*)\/public\/([1-9]\d*)$/.exec(path);
  if (law?.[1] && law[2] && Number(law[1]) < 104) {
    return `${GOVINFO_BASE_URL}/link/statute/${law[1]}/public/${law[2]}`;
  }

  const page = /^\/link\/statute\/([1-9]\d*)\/([1-9]\d*)$/.exec(path);
  const cite = /^\s*([1-9]\d*)\s+Stat\.\s+([1-9]\d*)[-–]([1-9]\d*)\s*$/i.exec(label);
  if (!page || !cite?.[1] || !cite[2] || !cite[3] || page[1] !== cite[1] || page[2] !== cite[2]) return href;
  return verifiedPdfPage(cite[1], cite[2], cite[3]) ?? href;
}

interface TreeNode {
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: TreeNode[];
}

function text(node: TreeNode): string {
  return node.value ?? node.children?.map(text).join('') ?? '';
}

function rewrite(node: TreeNode): void {
  const props = node.properties;
  if (node.tagName === 'a' && props && typeof props.href === 'string') {
    props.href = repairGovInfoSourceCreditHref(props.href, text(node));
  }
  node.children?.forEach(rewrite);
}

/** Repair link destinations for accepted releases without rewriting stored statutory text. */
export default function sourceCreditLinks() {
  return (tree: TreeNode): void => {
    let inCredit = false;
    for (const node of tree.children ?? []) {
      if (/^h[1-6]$/.test(node.tagName ?? '')) {
        inCredit = text(node).trim().toLowerCase() === 'source credit';
      } else if (inCredit) {
        rewrite(node);
      }
    }
  };
}
