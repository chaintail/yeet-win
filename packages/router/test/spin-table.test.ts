import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertSpinTable, spinTableProblems, type ServerSpinTable, type SpinSpec } from "../src/index.js";

const contract = JSON.parse(readFileSync(new URL("../../../contracts/yeet-tools.json", import.meta.url), "utf8"));
const spec: SpinSpec = contract["x-yeet-spin"];

// The server's table as it is written today: {xp, weight} rows whose weights sum to 100.
const WEIGHTS = [23, 21, 15, 10, 8, 6, 5, 4, 2, 2, 4];
const serverTable = (): ServerSpinTable => ({
  base_xp: spec.base_xp,
  streak_bonus_xp: spec.streak_bonus_xp,
  bonus: spec.bonus_xp.map((xp, i) => ({ xp, weight: WEIGHTS[i] ?? 0 })),
});

describe("spin table check against x-yeet-spin", () => {
  it("accepts the matching table, as rows with weights or as plain values", () => {
    expect(spinTableProblems(serverTable(), spec)).toEqual([]);
    expect(() => assertSpinTable(serverTable(), spec)).not.toThrow();
    expect(spinTableProblems({ ...serverTable(), bonus: [...spec.bonus_xp] }, spec)).toEqual([]);
  });

  it("names every difference", () => {
    const t = serverTable();
    expect(spinTableProblems({ ...t, base_xp: spec.base_xp + 1 }, spec)).toEqual([expect.stringMatching(/^base_xp: server/)]);
    expect(spinTableProblems({ ...t, streak_bonus_xp: 0 }, spec)).toEqual([expect.stringMatching(/^streak_bonus_xp: server 0/)]);
    // One value changed, one dropped, two swapped: each is a different wheel.
    const changed = t.bonus.map((r, i) => (i === 3 ? { xp: 8, weight: 10 } : r));
    expect(spinTableProblems({ ...t, bonus: changed }, spec)).toEqual([expect.stringMatching(/^bonus xp: server \[0, 2, 5, 8,/)]);
    expect(spinTableProblems({ ...t, bonus: t.bonus.slice(1) }, spec)).toHaveLength(2);
    const swapped = [...spec.bonus_xp]; [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
    expect(spinTableProblems({ ...t, bonus: swapped }, spec)).toHaveLength(1);
  });

  it("checks weights when the table carries them", () => {
    const t = serverTable();
    expect(spinTableProblems({ ...t, bonus: t.bonus.map((r, i) => (i === 0 ? { xp: 0, weight: 22 } : r)) }, spec)).toEqual(["bonus: weights sum to 99, not 100"]);
    expect(spinTableProblems({ ...t, bonus: t.bonus.map((r, i) => (i === 0 ? { xp: 0 } : r)) }, spec)).toEqual(["bonus: every row needs a weight, or none"]);
    expect(spinTableProblems({ ...t, bonus: t.bonus.map((r, i) => (i === 0 ? { xp: 0, weight: 0 } : r)) }, spec)).toContain("bonus[0]: weight must be above 0");
  });

  it("throws one message listing every problem", () => {
    expect(() => assertSpinTable({ ...serverTable(), base_xp: 6, streak_bonus_xp: 20 }, spec)).toThrow(/x-yeet-spin: base_xp: .*; streak_bonus_xp: /);
  });

  it("refuses a broken contract block instead of passing it", () => {
    expect(spinTableProblems(serverTable(), { ...spec, bonus_xp: [0, 1.5] })).toHaveLength(1);
  });
});
