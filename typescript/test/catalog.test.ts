// catalog.json と実装・共通テストケースが食い違っていないかを確かめる
import { describe, expect, it } from "vitest";
import { camel, catalog, isFiltered, loadCases, loadCategory, selectedCategories } from "./_shared.js";

describe("catalog", () => {
  for (const category of selectedCategories()) {
    const fns = catalog.functions.filter((f) => f.category === category);

    it(`${category} に全関数がある`, async () => {
      const mod = await loadCategory(category);
      const missing = fns.filter((f) => typeof mod[camel(f.name)] !== "function").map((f) => camel(f.name));
      expect(missing).toStrictEqual([]);
    });

    it(`${category} の共通テストケースが各 3 件以上`, () => {
      const counts = new Map<string, number>();
      for (const c of loadCases(category)) counts.set(c.fn, (counts.get(c.fn) ?? 0) + 1);
      const names = new Set(fns.map((f) => f.name));
      expect([...counts.keys()].filter((n) => !names.has(n))).toStrictEqual([]);
      const short = fns.filter((f) => f.shared_cases !== false && (counts.get(f.name) ?? 0) < 3).map((f) => f.name);
      expect(short).toStrictEqual([]);
    });
  }

  it.skipIf(isFiltered())("index から全関数を読める", async () => {
    const index = (await import("../src/index.js")) as Record<string, unknown>;
    const missing = catalog.functions.filter((f) => typeof index[camel(f.name)] !== "function").map((f) => f.name);
    expect(missing).toStrictEqual([]);
  });
});
