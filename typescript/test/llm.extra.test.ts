// llm の TypeScript だけのテスト（chunkText の性質・サロゲートペア・引数の誤り）
import { describe, expect, it } from "vitest";
import { chunkText, estimateTokens, extractJson, llmCostUsd, stripCodeFence } from "../src/llm.js";

const PIECES = ["あ", "い", "漢", "a", "b", "Z", "😀", "🎉", " ", "\n", "\n\n", "。", "！", "？", ".", ". ", "!", "?", "\t", "\u3000"];

/** シードから決まる疑似乱数で文章を作る（毎回同じ） */
function randomTexts(seed: number, count: number): string[] {
  let state = seed >>> 0 || 1;
  const next = (n: number): number => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state % n;
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: next(121) }, () => PIECES[next(PIECES.length)]!).join(""),
  );
}

const cpLength = (s: string): number => Array.from(s).length;
const noSpace = (s: string): string => s.replace(/\s/g, "");
// サロゲートペアの片方だけが残っていないか
const hasLoneSurrogate = (s: string): boolean => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

describe("llm (TypeScript)", () => {
  it.each([1, 2, 3, 5, 8, 13, 40])("chunkText は文字を落とさず maxChars=%i 以下に分ける", (maxChars) => {
    for (const text of randomTexts(maxChars, 200)) {
      const chunks = chunkText(text, { maxChars });
      for (const c of chunks) {
        expect(cpLength(c)).toBeGreaterThan(0);
        expect(cpLength(c)).toBeLessThanOrEqual(maxChars);
        expect(c).toBe(c.trim());
        expect(hasLoneSurrogate(c)).toBe(false);
      }
      expect(noSpace(chunks.join(""))).toBe(noSpace(text));
    }
  });

  it.each([
    [2, 1],
    [5, 2],
    [8, 7],
    [20, 5],
  ])("overlap を付けても maxChars=%i（overlap=%i）を超えない", (maxChars, overlap) => {
    for (const text of randomTexts(maxChars * 100 + overlap, 200)) {
      const base = chunkText(text, { maxChars: maxChars - overlap });
      const chunks = chunkText(text, { maxChars, overlap });
      expect(chunks.length).toBe(base.length);
      chunks.forEach((c, i) => {
        expect(cpLength(c)).toBeGreaterThan(0);
        expect(cpLength(c)).toBeLessThanOrEqual(maxChars);
        expect(hasLoneSurrogate(c)).toBe(false);
        expect(c.endsWith(base[i]!)).toBe(true);
        const expected = i === 0 ? base[0] : (Array.from(chunks[i - 1]!).slice(-overlap).join("") + base[i]).trim();
        expect(c).toBe(expected);
      });
    }
  });

  it("extractJson は入れ子の深い JSON も文中から取り出す", () => {
    const nested = "[".repeat(50) + "]".repeat(50);
    expect(extractJson(`結果: ${nested} 以上`)).toStrictEqual(extractJson(nested));
    expect(extractJson('"\\u3042"')).toBe("あ");
  });

  it("stripCodeFence は内側の短いフェンスを中身として残す", () => {
    expect(stripCodeFence("~~~~markdown\n~~~\ninner\n~~~\n~~~~\nafter")).toBe("~~~\ninner\n~~~");
    expect(stripCodeFence('```json title="a.json"\n[]\n```')).toBe("[]");
  });

  it("estimateTokens は UTF-16 の長さではなくコードポイントで数える", () => {
    expect("😀".length).toBe(2);
    expect(estimateTokens("😀😀")).toBe(2);
    expect(estimateTokens("a".repeat(4001))).toBe(1001);
  });

  it("llmCostUsd は単価が無い・型が違うと投げる", () => {
    const call = (...args: unknown[]) => (llmCostUsd as (...a: unknown[]) => number)(...args);
    expect(() => call(1, 1)).toThrow();
    expect(() => call(1, 1, {})).toThrow();
    expect(() => call(1, 1, { inputPerMtok: 1 })).toThrow();
    expect(() => call(1, 1, { inputPerMtok: Number.NaN, outputPerMtok: 1 })).toThrow();
    expect(() => call(1, 1, { inputPerMtok: "3", outputPerMtok: 1 })).toThrow();
    expect(() => call(true, 1, { inputPerMtok: 1, outputPerMtok: 1 })).toThrow();
  });

  it("llmCostUsd は浮動小数の誤差で四捨五入の向きを変えない", () => {
    expect(llmCostUsd(7, 0, { inputPerMtok: 0.15, outputPerMtok: 0 })).toBe(0.000001);
    expect(llmCostUsd(1, 1, { inputPerMtok: 0.1, outputPerMtok: 0.4 })).toBe(0.000001);
    expect(llmCostUsd(0, 0, { inputPerMtok: 3, outputPerMtok: 15, cacheReadTokens: 10, cacheReadPerMtok: null })).toBe(
      0.000003,
    );
  });
});
