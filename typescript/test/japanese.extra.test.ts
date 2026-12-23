// japanese の、共通テストケースに書きにくいものを TypeScript だけで確かめる
import { describe, expect, it } from "vitest";
import { UNICODE_VERSION, WIDTH_RANGES } from "../src/_eaw.js";
import {
  displayWidth,
  halfwidthKanaToFullwidth,
  hiraganaToKatakana,
  intToKanji,
  kanjiToInt,
  katakanaToHiragana,
  toFullwidth,
  toHalfwidth,
  truncateWidth,
} from "../src/japanese.js";

const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from }, (_, i) => String.fromCodePoint(from + i));

describe("halfwidthKanaToFullwidth", () => {
  it("濁点・半濁点を除く全文字が NFKC と同じ全角になる", () => {
    for (const ch of range(0xff61, 0xff9e)) {
      expect(halfwidthKanaToFullwidth(ch), ch).toBe(ch.normalize("NFKC"));
    }
  });

  it.each([
    ["ﾞ", "゛"],
    ["ﾟ", "゜"],
  ])("半角カナ + %s は NFC で 1 文字に合成できるときだけ合成する", (mark, standalone) => {
    const combining = mark.normalize("NFKC");
    for (const ch of range(0xff61, 0xff9e)) {
      const base = ch.normalize("NFKC");
      const composed = (base + combining).normalize("NFC");
      const expected = Array.from(composed).length === 1 ? composed : base + standalone;
      expect(halfwidthKanaToFullwidth(ch + mark), ch).toBe(expected);
    }
  });
});

describe("全角・半角とかな", () => {
  it("ASCII の全角化は半角化で戻り、NFKC とも一致する", () => {
    const ascii = range(0x20, 0x7f).join("");
    const full = toFullwidth(ascii);
    expect(toHalfwidth(full)).toBe(ascii);
    expect(full.normalize("NFKC")).toBe(ascii);
  });

  it("ひらがな → カタカナ → ひらがなで戻る", () => {
    const hira = range(0x3041, 0x3097).join("") + "ゝゞ";
    expect(katakanaToHiragana(hiraganaToKatakana(hira))).toBe(hira);
  });
});

describe("displayWidth", () => {
  it("表は始めの昇順で重なりがなく、幅は 0 か 2", () => {
    expect(UNICODE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(WIDTH_RANGES.length % 3).toBe(0);
    for (let i = 0; i < WIDTH_RANGES.length; i += 3) {
      expect(WIDTH_RANGES[i]).toBeLessThanOrEqual(WIDTH_RANGES[i + 1]);
      expect([0, 2]).toContain(WIDTH_RANGES[i + 2]);
      if (i > 0) expect(WIDTH_RANGES[i]).toBeGreaterThan(WIDTH_RANGES[i - 2]);
    }
  });

  it("表の各範囲の両端は表の幅、すぐ外側は隣の範囲か 1 になる", () => {
    const widthOf = (cp: number): number => displayWidth(String.fromCodePoint(cp));
    const lookup = (cp: number): number => {
      for (let i = 0; i < WIDTH_RANGES.length; i += 3) {
        if (cp >= WIDTH_RANGES[i] && cp <= WIDTH_RANGES[i + 1]) return WIDTH_RANGES[i + 2];
      }
      return 1;
    };
    for (let i = 0; i < WIDTH_RANGES.length; i += 3) {
      const [start, end] = [WIDTH_RANGES[i], WIDTH_RANGES[i + 1]];
      for (const cp of [start - 1, start, end, end + 1]) {
        if (cp >= 0 && cp <= 0x10ffff) expect(widthOf(cp), cp.toString(16)).toBe(lookup(cp));
      }
    }
  });

  it("サロゲートペアの文字を 1 文字として数える", () => {
    expect(displayWidth("😀😀")).toBe(4);
    expect(displayWidth("𠮷")).toBe(2);
  });

  it("Cf（ゼロ幅スペース・ZWJ）は spec の「それ以外」なので 1、異体字セレクタは Mn なので 0", () => {
    expect(displayWidth("\u200b")).toBe(1);
    expect(displayWidth("\u200d")).toBe(1);
    expect(displayWidth("❤\ufe0f")).toBe(1);
  });

  it("truncateWidth はサロゲートペアを割らない", () => {
    expect(truncateWidth("😀😀😀", 5)).toBe("😀😀…");
    expect(() => truncateWidth("abc", 1.5)).toThrow();
  });
});

describe("漢数字", () => {
  it("Number.MAX_SAFE_INTEGER を超える値は kanjiToInt がエラーにする", () => {
    expect(kanjiToInt("九千七兆千九百九十二億五千四百七十四万九百九十一")).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => kanjiToInt("一京")).toThrow();
    expect(() => kanjiToInt("一" + "〇".repeat(20))).toThrow();
  });

  it("intToKanji は bigint で 10^20 未満まで受け付ける", () => {
    const largest = "九千九百九十九京九千九百九十九兆九千九百九十九億九千九百九十九万九千九百九十九";
    expect(intToKanji(10n ** 20n - 1n)).toBe(largest);
    expect(intToKanji(10n ** 16n)).toBe("一京");
    expect(intToKanji(0n)).toBe("〇");
    expect(() => intToKanji(10n ** 20n)).toThrow();
    expect(() => intToKanji(-1n)).toThrow();
    expect(() => intToKanji(1e19)).toThrow(); // 安全な整数でない number は bigint で渡す
    expect(() => intToKanji(Number.NaN)).toThrow();
  });

  it("0〜2099 と安全な整数の乱数で intToKanji → kanjiToInt が戻る", () => {
    let seed = 20261223;
    // xorshift32 で 0〜2^32-1 を作る
    const next = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed >>> 0;
    };
    const numbers = Array.from({ length: 2100 }, (_, i) => i);
    // 上位 21 ビットと下位 32 ビットを合わせて 0〜2^53-1 にする
    for (let i = 0; i < 2000; i++) numbers.push((next() % 2 ** 21) * 2 ** 32 + next());
    for (const n of numbers) expect(kanjiToInt(intToKanji(n)), String(n)).toBe(n);
  });
});
