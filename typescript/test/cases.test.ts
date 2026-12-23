// cases/<カテゴリ>.json の共通テストケースを TypeScript の実装に流す
import { describe, expect, it } from "vitest";
import { camel, loadCases, loadCategory, selectedCategories } from "./_shared.js";

for (const category of selectedCategories()) {
  const cases = loadCases(category);
  if (cases.length === 0) continue;
  describe(category, () => {
    cases.forEach((c, i) => {
      it(`${c.fn}:${i}`, async () => {
        const mod = await loadCategory(category);
        const fn = mod[camel(c.fn)];
        expect(typeof fn, `${category} に ${camel(c.fn)} が無い`).toBe("function");
        const args = [...(c.args ?? [])];
        if (c.kwargs) {
          args.push(Object.fromEntries(Object.entries(c.kwargs).map(([k, v]) => [camel(k), v])));
        }
        const call = () => (fn as (...a: unknown[]) => unknown)(...args);
        if (c.raises) {
          expect(call).toThrow();
          return;
        }
        const actual = call();
        if (c.approx !== undefined) {
          expect(typeof actual).toBe("number");
          expect(Math.abs((actual as number) - (c.expected as number))).toBeLessThanOrEqual(c.approx);
        } else {
          expect(actual).toStrictEqual(c.expected);
        }
      });
    });
  });
}
