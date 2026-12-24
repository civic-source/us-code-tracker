/** Private, geometry-only comparison. The candidate must be independently
 * extracted from an already owner-bound XHTML table, never from the ET packet.
 * This function does not establish source/owner identity, cell content or roles.
 * No default caller or admission decision.
 */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const MAX_COLUMNS = 16;
const MAX_ROWS = 128;
const MAX_GROUPS = 16;
const MAX_SLOTS = 2048;
const MAX_PACKET = 262144;
const RANK = ["thead", "tbody", "tfoot"];
const flags = {
  geometryOnly: true, candidateOnly: true, acquisitionAuthority: false,
  censusAuthority: false, roleAuthority: false, releaseAuthority: false,
} as const;

function need(value: unknown): asserts value {
  if (!value) throw new Error("private-native-grid-witness-held");
}

function fields(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  need(value !== null && typeof value === "object" && !Array.isArray(value));
  const proto = Object.getPrototypeOf(value);
  need(proto === Object.prototype || proto === null);
  need(isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort()));
}

function integer(value: unknown, lower: number, upper: number): asserts value is number {
  need(typeof value === "number" && Number.isSafeInteger(value) && value >= lower && value <= upper);
}

/** Recompute the geometry from candidate order/spans. Do not trust declared
 * placements or occupancy. Strictly compare with the externally pinned ET wire.
 */
export function verifyPrivateNativeGrid(
  candidate: unknown, expectedRaw: Uint8Array, expectedSha256: string,
) {
  need(expectedRaw.byteLength > 0 && expectedRaw.byteLength <= MAX_PACKET);
  need(/^[0-9a-f]{64}$/.test(expectedSha256));
  const raw = Buffer.from(expectedRaw);
  need(createHash("sha256").update(raw).digest("hex") === expectedSha256);
  let expected: unknown;
  try {
    const wire = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    expected = JSON.parse(wire);
    // The reference packet is ASCII-only compact JSON, no LF. Refuse
    // duplicate keys and any alternate serialization rather than normalizing.
    need(JSON.stringify(expected) === wire);
  } catch {
    throw new Error("private-native-grid-witness-held");
  }
  fields(candidate, ["captionPresent", "explicitColumnGroups", "groups"]);
  need(typeof candidate.captionPresent === "boolean");
  const widths = candidate.explicitColumnGroups;
  need(Array.isArray(widths) && widths.length <= MAX_COLUMNS);
  let explicitWidth = 0;
  for (const width of widths) {
    integer(width, 1, MAX_COLUMNS);
    explicitWidth += width;
    need(explicitWidth <= MAX_COLUMNS);
  }
  const groups = candidate.groups;
  need(Array.isArray(groups) && groups.length >= 1 && groups.length <= MAX_GROUPS);
  const seen = new Set<string>();
  let last = -1;
  const placements: {
    ordinal: number; group: number; row: number; cell: number; kind: string;
    column: number; rowSpan: number; colSpan: number;
  }[] = [];
  const grid: number[][] = [];
  for (const [gi, group] of groups.entries()) {
    fields(group, ["kind", "rows"]);
    need(typeof group.kind === "string");
    const rank = RANK.indexOf(group.kind);
    need(rank >= 0 && rank >= last && (group.kind === "tbody" || !seen.has(group.kind)));
    seen.add(group.kind);
    last = rank;
    const rows = group.rows;
    need(Array.isArray(rows) && rows.length >= 1 && grid.length + rows.length <= MAX_ROWS);
    const slots = Array.from({ length: rows.length }, () => Array<number>(MAX_COLUMNS).fill(-1));
    for (const [ri, row] of rows.entries()) {
      need(Array.isArray(row) && row.length >= 1 && row.length <= MAX_COLUMNS);
      let cursor = 0;
      for (const [ci, cell] of row.entries()) {
        fields(cell, ["kind", "rowSpan", "colSpan"]);
        need(cell.kind === "td" || cell.kind === "th");
        integer(cell.rowSpan, 1, MAX_COLUMNS);
        integer(cell.colSpan, 1, MAX_COLUMNS);
        while (cursor < MAX_COLUMNS && slots[ri]![cursor] !== -1) cursor++;
        need(cursor + cell.colSpan <= MAX_COLUMNS && ri + cell.rowSpan <= rows.length);
        need(placements.length < MAX_SLOTS);
        for (let y = ri; y < ri + cell.rowSpan; y++) {
          for (let x = cursor; x < cursor + cell.colSpan; x++) {
            need(slots[y]![x] === -1);
            slots[y]![x] = placements.length;
          }
        }
        placements.push({ ordinal: placements.length, group: gi, row: ri, cell: ci,
          kind: cell.kind, column: cursor, rowSpan: cell.rowSpan, colSpan: cell.colSpan });
        cursor += cell.colSpan;
      }
    }
    grid.push(...slots);
  }
  need(seen.has("tbody"));
  const occupiedWidth = (row: number[]) => {
    let lastColumn = 0;
    for (const [index, value] of row.entries()) if (value !== -1) lastColumn = index + 1;
    return lastColumn;
  };
  const width = occupiedWidth(grid[0]!);
  need(width >= 1 && width * grid.length <= MAX_SLOTS);
  need(widths.length === 0 || explicitWidth === width);
  for (const row of grid) {
    need(occupiedWidth(row) === width);
    need(row.slice(0, width).every((n) => n >= 0));
  }
  const actual = {
    schema: "usct.private-xhtml-table-geometry/v1",
    captionPresent: candidate.captionPresent, explicitColumnGroups: widths,
    grid: {
      schema: "usct.private-native-table-grid/v1", width, rows: grid.length,
      placements, occupancy: grid.map((row) => row.slice(0, width)), ...flags,
    },
    ...flags,
  };
  need(isDeepStrictEqual(expected, actual));
  return { schema: "usct.private-native-grid-witness/v1", matched: true, ...flags };
}
