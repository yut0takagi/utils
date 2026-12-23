// numeric の TypeScript だけのテスト（bigint・安全でない number・-0・整数演算との突き合わせ）
import { describe, expect, it } from "vitest";
import {
  bqQueryCostYen,
  clamp,
  formatBytes,
  formatCompactJa,
  formatKanjiUnits,
  formatNumber,
  formatYen,
  parseBytes,
  parseNumberJa,
  pctChange,
  percentile,
  roundHalfUp,
  roundYen,
  safeDivide,
  splitAmount,
  taxExcluded,
  taxIncluded,
} from "../src/numeric.js";

describe("bigint を受け付ける", () => {
  it("formatKanjiUnits は京とその上も書ける", () => {
    expect(formatKanjiUnits(10n ** 16n)).toBe("1京");
    expect(formatKanjiUnits(12345678901234567890n)).toBe("1,234京5,678兆9,012億3,456万7,890");
    expect(formatKanjiUnits(10n ** 20n)).toBe("10,000京");
    expect(formatKanjiUnits(-(10n ** 16n) - 1n)).toBe("-1京1");
  });

  it("書式の関数は bigint をそのまま桁どおりに書く", () => {
    expect(formatNumber(10n ** 30n)).toBe("1,000,000,000,000,000,000,000,000,000,000");
    expect(formatYen(-(10n ** 18n), { style: "suffix" })).toBe("-1,000,000,000,000,000,000円");
    expect(formatCompactJa(10n ** 17n)).toBe("100,000兆");
    expect(formatBytes(2n ** 60n)).toBe("1024 PB");
    expect(bqQueryCostYen(2n ** 40n)).toBe(937.5);
  });
});

describe("安全でない整数の number はエラー", () => {
  it("整数を求める引数", () => {
    expect(() => formatKanjiUnits(2 ** 53)).toThrow();
    expect(() => formatKanjiUnits(1e16)).toThrow();
    expect(() => splitAmount(2 ** 53, 2)).toThrow();
    expect(() => splitAmount(1000, 2 ** 53)).toThrow();
  });

  it("結果の整数が安全な範囲を超える", () => {
    expect(() => parseBytes("8PB")).toThrow();
    expect(parseBytes("7PB")).toBe(7 * 2 ** 50);
    expect(() => parseNumberJa("10000兆")).toThrow();
    expect(() => roundYen(1e20)).toThrow();
    expect(() => taxIncluded(2 ** 53)).toThrow();
  });
});

describe("-0 を返さない", () => {
  it("丸めて 0 になる・0 を割る", () => {
    expect(Object.is(roundHalfUp(-0.4), 0)).toBe(true);
    expect(Object.is(roundHalfUp(-0.004, { digits: 2 }), 0)).toBe(true);
    expect(Object.is(roundYen(-0.3), 0)).toBe(true);
    expect(Object.is(safeDivide(0, -5), 0)).toBe(true);
    expect(Object.is(pctChange(-100, -100), 0)).toBe(true);
    expect(Object.is(percentile([-0, -0], 50), 0)).toBe(true);
    expect(splitAmount(-2, 5).every((x) => !Object.is(x, -0))).toBe(true);
    expect(Object.is(parseNumberJa("-0"), 0)).toBe(true);
    expect(formatNumber(-0)).toBe("0");
  });
});

describe("受け付けない入力", () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("%s", (bad) => {
    expect(() => formatNumber(bad)).toThrow();
    expect(() => roundHalfUp(bad)).toThrow();
    expect(() => clamp(bad, 0, 1)).toThrow();
    expect(() => percentile([1, bad], 50)).toThrow();
  });

  it("省略できる引数の null は既定値にしない", () => {
    expect(() => formatNumber(1, { decimals: null as unknown as number })).toThrow();
    expect(() => roundYen(1, { mode: null as unknown as "floor" })).toThrow();
  });
});

describe("指数表記の number", () => {
  it("String() の 10 進表記どおりに丸める", () => {
    expect(roundHalfUp(1.5e-7, { digits: 7 })).toBe(2e-7);
    expect(formatNumber(1.5e-7, { decimals: 7 })).toBe("0.0000002");
    expect(formatNumber(1.2345e21)).toBe("1,234,500,000,000,000,000,000");
    expect(roundHalfUp(1.5e21, { digits: -21 })).toBe(2e21);
  });
});

describe("safeDivide の既定値", () => {
  it("default を省くと null、指定すればその値", () => {
    expect(safeDivide(1, 0)).toBeNull();
    expect(safeDivide(1, 0, { default: Number.NaN })).toBeNaN();
  });
});

describe("整数演算との突き合わせ", () => {
  it("税込・税抜（8% と 10%、0〜2999 円）", () => {
    for (const rate of [8, 10]) {
      for (let price = 0; price < 3000; price += 1) {
        const inc = price * (100 + rate);
        const q1 = Math.floor(inc / 100);
        const r1 = inc - q1 * 100;
        expect(taxIncluded(price, { rate })).toBe(q1);
        expect(taxIncluded(price, { rate, mode: "ceil" })).toBe(q1 + (r1 ? 1 : 0));
        expect(taxIncluded(price, { rate, mode: "round" })).toBe(q1 + (2 * r1 >= 100 ? 1 : 0));
        const exc = price * 100;
        const q2 = Math.floor(exc / (100 + rate));
        const r2 = exc - q2 * (100 + rate);
        expect(taxExcluded(price, { rate })).toBe(q2);
        expect(taxExcluded(price, { rate, mode: "ceil" })).toBe(q2 + (r2 ? 1 : 0));
        expect(taxExcluded(price, { rate, mode: "round" })).toBe(q2 + (2 * r2 >= 100 + rate ? 1 : 0));
      }
    }
  });

  it("splitAmount の合計は total に一致し、差は 1 以内", () => {
    for (let total = -50; total <= 50; total += 1) {
      for (let count = 1; count < 8; count += 1) {
        const parts = splitAmount(total, count);
        expect(parts.reduce((s, x) => s + x, 0)).toBe(total);
        expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
      }
    }
  });
});
