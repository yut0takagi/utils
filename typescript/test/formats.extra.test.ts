// formats の TypeScript だけのテスト（Uint8Array・JSON に書けない値・往復・プロトタイプ汚染）
import { describe, expect, it } from "vitest";
import {
  base64urlDecode,
  base64urlEncode,
  parseCsv,
  parseJsonl,
  parseQueryString,
  safeFilename,
  toCsv,
  toJsonl,
  toQueryString,
} from "../src/formats.js";

/** 再現できる乱数（mulberry32） */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POOL = [..."ab ,\"'\n\r\t=&?#%+~-_.!*()/日本語😀é\u3000"];
function randomText(next: () => number, size: number): string {
  let out = "";
  for (let i = 0; i < size; i++) out += POOL[Math.floor(next() * POOL.length)]!;
  return out;
}

const TRICKY = ["", "a", 'say "hi"', "a,b", "x\ny", "x\r\ny", "日本語", " 前後に空白 ", '"', ",", "\r"];

describe("CSV", () => {
  it("toCsv の出力を parseCsv で読み戻せる", () => {
    const rows = [TRICKY, [...TRICKY].reverse()];
    expect(parseCsv(toCsv(rows), { header: false })).toStrictEqual(rows);
  });

  it("NaN と Infinity は String(数値) と同じ表記", () => {
    expect(toCsv([[Number.NaN, Infinity, -Infinity]], { bom: false })).toBe("NaN,Infinity,-Infinity\r\n");
  });

  it("見出しの __proto__ もふつうの列として読む", () => {
    const [row] = parseCsv("__proto__,a\nx,y\n");
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
    expect(Object.keys(row!)).toStrictEqual(["__proto__", "a"]);
    expect(row!["a"]).toBe("y");
  });
});

describe("JSON Lines", () => {
  it.each([[[Number.NaN]], [[Infinity]], [[undefined]], [[() => 1]], [[1n]], [[{ a: undefined }]]])(
    "JSON に書けない値はエラー（%s）",
    (items) => {
      expect(() => toJsonl(items as unknown[])).toThrow();
    },
  );

  it("往復できる", () => {
    const items = [{ 日本: [1, 2.5, null, true] }, "x\ny", [], {}];
    expect(parseJsonl(toJsonl(items))).toStrictEqual(items);
  });

  it("対になっていないサロゲートは \\uXXXX で書く", () => {
    expect(toJsonl(["\ud800"])).toBe('"\\ud800"\n');
  });

  it("壊れた行は行番号付きのエラー", () => {
    expect(() => parseJsonl('{"a":1}\n\n{bad}\n')).toThrow(/3 行目/);
  });
});

describe("クエリ文字列", () => {
  const unreserved = /^[A-Za-z0-9\-_.~]$/;
  const manual = (text: string): string =>
    [...text]
      .map((c) =>
        unreserved.test(c)
          ? c
          : [...new TextEncoder().encode(c)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, "0")}`).join(""),
      )
      .join("");

  it("英数字と - _ . ~ 以外はすべてエンコードし、読み戻せる", () => {
    const next = rng(1);
    for (let i = 0; i < 200; i++) {
      const key = randomText(next, 5);
      const value = randomText(next, 10);
      expect(toQueryString({ [key]: value })).toBe(`${manual(key)}=${manual(value)}`);
      expect(parseQueryString(toQueryString({ [key]: value }))).toStrictEqual({ [key]: value });
    }
  });

  it("undefined も null と同じく飛ばす", () => {
    expect(toQueryString({ a: undefined, b: [undefined, 1] })).toBe("b=1");
  });

  it("対になっていないサロゲートはエラー", () => {
    expect(() => toQueryString({ a: "\ud800" })).toThrow();
  });

  it("__proto__ もふつうのキーとして読む", () => {
    const parsed = parseQueryString("__proto__=x&a=1");
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.keys(parsed)).toStrictEqual(["__proto__", "a"]);
  });
});

describe("base64url", () => {
  it("Uint8Array を受け付ける", () => {
    expect(base64urlEncode(new Uint8Array([0xfb, 0xff]))).toBe("-_8");
    expect(base64urlEncode(new Uint8Array([0, 1, 2]))).toBe("AAEC");
    expect(base64urlEncode(new Uint8Array())).toBe("");
  });

  it("Node の Buffer の base64url と同じ（テストでだけ使う）", () => {
    const next = rng(2);
    for (let size = 0; size < 40; size++) {
      const text = randomText(next, size);
      const expected = Buffer.from(text, "utf8").toString("base64url");
      expect(base64urlEncode(text)).toBe(expected);
      expect(base64urlDecode(expected)).toBe(text);
      expect(base64urlDecode(Buffer.from(text, "utf8").toString("base64").replaceAll("+", "-").replaceAll("/", "_"))).toBe(text);
    }
  });
});

describe("safeFilename", () => {
  it("max_bytes を超えず、前後に空白と '.' が残らず、禁止文字も残らない", () => {
    const next = rng(3);
    const exts = ["", ".txt", ".tar.gz", ".日本"];
    for (let i = 0; i < 300; i++) {
      const text = randomText(next, Math.floor(next() * 41)) + exts[Math.floor(next() * exts.length)]!;
      const limit = 1 + Math.floor(next() * 30);
      const name = safeFilename(text, { maxBytes: limit });
      expect(new TextEncoder().encode(name).length, JSON.stringify([text, limit, name])).toBeLessThanOrEqual(limit);
      expect(name).not.toBe("");
      expect(" .").not.toContain(name[0]);
      expect(" .").not.toContain(name[name.length - 1]);
      expect(name).not.toMatch(/[\\/:*?"<>|\n\r\t]/);
    }
  });

  it("サロゲートペアの途中で切らない", () => {
    expect(safeFilename("😀😀😀", { maxBytes: 6 })).toBe("😀");
  });
});
