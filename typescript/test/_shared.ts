/// <reference types="vite/client" />
// 共通テストケース（../../cases）とカタログ（../../catalog.json）を読む補助
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);

export type Case = {
  fn: string;
  args?: unknown[];
  kwargs?: Record<string, unknown>;
  expected?: unknown;
  raises?: boolean;
  approx?: number;
  note?: string;
};

export type CatalogFunction = {
  name: string;
  category: string;
  summary: string;
  spec: string;
  shared_cases?: boolean;
};

export const catalog = JSON.parse(readFileSync(new URL("catalog.json", root), "utf8")) as {
  categories: Record<string, string>;
  functions: CatalogFunction[];
};

/** snake_case を機械的に camelCase にする（to_jst → toJst） */
export const camel = (name: string): string => name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** 環境変数 UTILS_CATEGORY（カンマ区切り）で絞ったカテゴリ。無ければ全部 */
export function selectedCategories(): string[] {
  const only = (process.env.UTILS_CATEGORY ?? "").split(",").filter(Boolean);
  const all = Object.keys(catalog.categories);
  const unknown = only.filter((c) => !all.includes(c));
  if (unknown.length > 0) throw new Error(`UTILS_CATEGORY に知らないカテゴリがある: ${unknown.join(",")}`);
  return all.filter((c) => only.length === 0 || only.includes(c));
}

export const isFiltered = (): boolean => Boolean(process.env.UTILS_CATEGORY);

export function loadCases(category: string): Case[] {
  const url = new URL(`cases/${category}.json`, root);
  if (!existsSync(url)) return [];
  const data = JSON.parse(readFileSync(url, "utf8")) as { category: string; cases: Case[] };
  if (data.category !== category) throw new Error(`${category}.json の category が ${category} ではない`);
  return data.cases;
}

const modules = import.meta.glob<Record<string, unknown>>("../src/*.ts");

/** カテゴリのモジュールを読み込む（壊れたカテゴリがあってもほかのカテゴリのテストは動くよう、遅延で読む） */
export async function loadCategory(category: string): Promise<Record<string, unknown>> {
  const load = modules[`../src/${category}.ts`];
  if (!load) throw new Error(`src/${category}.ts が無い`);
  return load();
}
