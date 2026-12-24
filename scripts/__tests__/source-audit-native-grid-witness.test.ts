import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyPrivateNativeGrid } from "../lib/source-audit-native-grid-witness.js";

// Independent ET reference from invented XHTML: one caption, colgroup span 2,
// one thead colspan 2, and tbody rowspan 2. Exact Python extractor wire.
const reference = Buffer.from("{\"schema\":\"usct.private-xhtml-table-geometry/v1\",\"captionPresent\":true,\"explicitColumnGroups\":[2],\"grid\":{\"schema\":\"usct.private-native-table-grid/v1\",\"width\":2,\"rows\":3,\"placements\":[{\"ordinal\":0,\"group\":0,\"row\":0,\"cell\":0,\"kind\":\"th\",\"column\":0,\"rowSpan\":1,\"colSpan\":2},{\"ordinal\":1,\"group\":1,\"row\":0,\"cell\":0,\"kind\":\"td\",\"column\":0,\"rowSpan\":2,\"colSpan\":1},{\"ordinal\":2,\"group\":1,\"row\":0,\"cell\":1,\"kind\":\"td\",\"column\":1,\"rowSpan\":1,\"colSpan\":1},{\"ordinal\":3,\"group\":1,\"row\":1,\"cell\":0,\"kind\":\"td\",\"column\":1,\"rowSpan\":1,\"colSpan\":1}],\"occupancy\":[[0,0],[1,2],[1,3]],\"geometryOnly\":true,\"candidateOnly\":true,\"acquisitionAuthority\":false,\"censusAuthority\":false,\"roleAuthority\":false,\"releaseAuthority\":false},\"geometryOnly\":true,\"candidateOnly\":true,\"acquisitionAuthority\":false,\"censusAuthority\":false,\"roleAuthority\":false,\"releaseAuthority\":false}");
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pin = "3da0f4a3e34d93af16044593d0f77d3b44c9c750611742ba9de6e0b1d1c072c3";
const fixture = () => ({
  captionPresent: true, explicitColumnGroups: [2],
  groups: [
    { kind: "thead", rows: [[{ kind: "th", rowSpan: 1, colSpan: 2 }]] },
    { kind: "tbody", rows: [
      [{ kind: "td", rowSpan: 2, colSpan: 1 }, { kind: "td", rowSpan: 1, colSpan: 1 }],
      [{ kind: "td", rowSpan: 1, colSpan: 1 }],
    ] },
  ],
});
const verify = (value: unknown) => verifyPrivateNativeGrid(value, reference, pin);
describe("private native grid candidate witness", () => {
  it("matches the independent ET rectangle and grants no authority", () => {
    expect(hash(reference)).toEqual(pin);
    expect(verify(fixture())).toEqual({
      schema: "usct.private-native-grid-witness/v1", matched: true,
      geometryOnly: true, candidateOnly: true, acquisitionAuthority: false,
      censusAuthority: false, roleAuthority: false, releaseAuthority: false,
    });
  });
  it("holds a different valid grid, caption or explicit width", () => {
    const role = fixture(); role.groups[0]!.rows[0]![0]!.kind = "td";
    const caption = fixture(); caption.captionPresent = false;
    const groups = fixture(); groups.explicitColumnGroups = [1, 1];
    for (const row of [role, caption, groups]) expect(() => verify(row)).toThrow();
  });
  it("holds holes, overlaps, group-crossing spans and reordered groups", () => {
    const hole = fixture(); hole.groups[1]!.rows[0]![0]!.rowSpan = 1;
    const overlap = fixture(); overlap.groups[1]!.rows[1]![0]!.colSpan = 2;
    const crossing = fixture(); crossing.groups[0]!.rows[0]![0]!.rowSpan = 2;
    const reorder = fixture(); reorder.groups.reverse();
    for (const row of [hole, overlap, crossing, reorder]) expect(() => verify(row)).toThrow();
  });
  it("holds malformed spans, extra fields, caps and omitted groups", () => {
    const bad = fixture(); bad.groups[1]!.rows[0]![0]!.rowSpan = 0;
    const excess = fixture(); excess.groups[1]!.rows[0]![0]!.colSpan = 17;
    const omitted = fixture(); omitted.groups.pop();
    const tooMany = fixture(); tooMany.groups = Array(17).fill(tooMany.groups[1]);
    for (const row of [bad, excess, omitted, tooMany, { ...fixture(), style: "c2" },
      { ...fixture(), captionPresent: 1 }]) expect(() => verify(row)).toThrow();
  });
  it("holds altered external pins and coherently repinned incorrect packets", () => {
    expect(() => verifyPrivateNativeGrid(fixture(), reference, "0".repeat(64))).toThrow();
    const wrong = JSON.parse(reference.toString("utf8"));
    wrong.grid.occupancy[1][1] = 1;
    const raw = Buffer.from(JSON.stringify(wrong));
    expect(() => verifyPrivateNativeGrid(fixture(), raw, hash(raw))).toThrow();
    expect(() => verifyPrivateNativeGrid(fixture(), Buffer.alloc(262145), pin)).toThrow();
    const duplicate = Buffer.from(reference.toString("utf8").replace('{"schema":', '{"schema":"shadow","schema":'));
    expect(() => verifyPrivateNativeGrid(fixture(), duplicate, hash(duplicate))).toThrow();
    const malformed = Buffer.from("{");
    expect(() => verifyPrivateNativeGrid(fixture(), malformed, hash(malformed))).toThrow();
  });
});
