import { readFileSync } from "node:fs";
import { configDefaults, defineConfig } from "vitest/config";

// UTILS_CATEGORY で絞ったとき、ほかのカテゴリの追加テスト（test/<カテゴリ>.extra.test.ts）を集めない。
const catalog = JSON.parse(readFileSync(new URL("../catalog.json", import.meta.url), "utf8")) as {
  categories: Record<string, unknown>;
};
const only = (process.env.UTILS_CATEGORY ?? "").split(",").filter(Boolean);
const skipped = only.length === 0 ? [] : Object.keys(catalog.categories).filter((c) => !only.includes(c));

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...skipped.map((c) => `test/${c}.extra.test.ts`)],
  },
});
