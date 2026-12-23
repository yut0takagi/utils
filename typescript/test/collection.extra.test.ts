// collection の TypeScript だけのテスト（関数の key・入力を変えないこと・__proto__ のキー）
import { describe, expect, it } from "vitest";
import {
  chunk,
  countBy,
  deepMerge,
  getPath,
  groupBy,
  indexBy,
  omit,
  pick,
  sortBy,
  uniqBy,
} from "../src/collection.js";

type Person = { name: string; age: number | null; team: { id: number } };
const PEOPLE: Person[] = [
  { name: "Sato", age: 30, team: { id: 2 } },
  { name: "suzuki", age: 25, team: { id: 1 } },
  { name: "SATO", age: 41, team: { id: 2 } },
  { name: "Tanaka", age: null, team: { id: 1 } },
];

describe("collection (TypeScript)", () => {
  it("key に関数を渡せる", () => {
    const lower = (p: Person) => p.name.toLowerCase();
    expect(uniqBy(PEOPLE, lower)).toStrictEqual([PEOPLE[0], PEOPLE[1], PEOPLE[3]]);
    expect(groupBy([1, 2, 3, 4, 5], (n) => n % 2 === 0)).toStrictEqual({ false: [1, 3, 5], true: [2, 4] });
    expect(countBy(PEOPLE, (p) => p.team)).toStrictEqual({ '{"id":2}': 2, '{"id":1}': 2 });
    expect(indexBy(PEOPLE, lower)).toStrictEqual({ sato: PEOPLE[2], suzuki: PEOPLE[1], tanaka: PEOPLE[3] });
    expect(sortBy(PEOPLE, (p) => p.age, { reverse: true })).toStrictEqual([PEOPLE[2], PEOPLE[0], PEOPLE[1], PEOPLE[3]]);
  });

  it("関数が undefined を返したら null と同じに扱う", () => {
    expect(groupBy([{ a: 1 }, {}], (o: { a?: number }) => o.a)).toStrictEqual({ "1": [{ a: 1 }], null: [{}] });
    expect(sortBy([{}, { a: 1 }], (o: { a?: number }) => o.a)).toStrictEqual([{ a: 1 }, {}]);
  });

  it("toJSON を持つ値（Date）は toJSON の結果で比べる", () => {
    expect(uniqBy([new Date(0), new Date(0), new Date(1000)], null)).toHaveLength(2);
  });

  it("JSON にできない値は投げる", () => {
    expect(() => uniqBy([1n, 2n], null)).toThrow();
  });

  it("入力を変えない", () => {
    const people = structuredClone(PEOPLE);
    sortBy(people, "age");
    groupBy(people, "team.id");
    pick(people[0]!, ["name"]);
    omit(people[0]!, ["name"]);
    expect(people).toStrictEqual(PEOPLE);

    const base = { a: { b: [1, 2] }, c: 1 };
    const override = { a: { d: { e: 1 } } };
    const merged = deepMerge(base, override) as { a: { b: number[]; d: { e: number } } };
    merged.a.b.push(3);
    merged.a.d.e = 99;
    expect(base).toStrictEqual({ a: { b: [1, 2] }, c: 1 });
    expect(override).toStrictEqual({ a: { d: { e: 1 } } });
  });

  it("新しい配列・オブジェクトを返す", () => {
    const items = [1, 2, 3];
    chunk(items, 3)[0]!.push(4);
    expect(items).toStrictEqual([1, 2, 3]);
    const obj = { a: 1 };
    expect(pick(obj, ["a"])).not.toBe(obj);
    expect(omit(obj, [])).not.toBe(obj);
    expect(sortBy(items, null)).not.toBe(items);
  });

  it("__proto__ のキーもふつうのキーとして扱う", () => {
    const grouped = groupBy([{ k: "__proto__" }, { k: "x" }], "k");
    expect(Object.getPrototypeOf(grouped)).toBe(Object.prototype);
    expect(Object.keys(grouped)).toStrictEqual(["__proto__", "x"]);
    expect(Object.hasOwn(countBy(["__proto__"], null), "__proto__")).toBe(true);

    const parsed = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}') as Record<string, unknown>;
    const merged = deepMerge({}, parsed);
    expect(Object.hasOwn(merged, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.hasOwn(pick(parsed, ["__proto__"]), "__proto__")).toBe(true);
  });

  it("getPath は継承したプロパティを読まない", () => {
    expect(getPath({}, "constructor")).toBeNull();
    expect(getPath({}, "toString", { default: "none" })).toBe("none");
    expect(getPath({ a: undefined }, "a", { default: 0 })).toBe(0);
    expect(getPath({ a: [{ b: 1 }], "1": "one" }, [1])).toBe("one");
    expect(getPath({ a: [{ b: 1 }] }, ["a", -1, "b"])).toBeNull();
    expect(() => getPath({ a: [1] }, ["a", 1.5])).toThrow();
  });

  it("並べ替えのキーが NaN なら投げる", () => {
    expect(() => sortBy([1, Number.NaN], null)).toThrow();
  });

  it("key に数値を渡すと投げる", () => {
    expect(() => uniqBy([1], 0 as unknown as null)).toThrow();
  });
});
