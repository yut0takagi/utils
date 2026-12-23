// validate の TypeScript だけのテスト（共通ケースに書けない型・投げないことの確認）
import { describe, expect, it } from "vitest";
import {
  isValidCorporateNumber,
  isValidEmail,
  isValidJan,
  isValidUrl,
  isValidUuid,
  janCheckDigit,
  parseBool,
} from "../src/validate.js";

const ODD_INPUTS: unknown[] = [undefined, null, 0, 1.5, true, [], {}, Symbol("x"), () => "user@example.com", 10n];

describe("validate (TypeScript)", () => {
  it.each(ODD_INPUTS.map((v) => [v]))("is_ の関数は投げない: %s", (value) => {
    expect(isValidEmail(value)).toBe(false);
    expect(isValidUrl(value)).toBe(false);
    expect(isValidJan(value)).toBe(false);
    expect(isValidCorporateNumber(value)).toBe(false);
    expect(isValidUuid(value)).toBe(false);
  });

  it("schemes が配列でなければ false", () => {
    expect(isValidUrl("https://example.com", { schemes: "https" as unknown as string[] })).toBe(false);
    expect(isValidUrl("https://example.com", { schemes: [1] as unknown as string[] })).toBe(false);
    expect(isValidUrl("https://example.com", { schemes: ["https"] })).toBe(true);
  });

  it("version が整数でなければ false", () => {
    const v4 = "550e8400-e29b-41d4-a716-446655440000";
    expect(isValidUuid(v4, { version: 4.5 })).toBe(false);
    expect(isValidUuid(v4, { version: "4" as unknown as number })).toBe(false);
    expect(isValidUuid(v4, { version: 4 })).toBe(true);
    expect(isValidUuid(v4, { version: null })).toBe(true);
  });

  it("12 桁から求めたチェックデジットを付けると必ず正しい JAN になる", () => {
    for (const body of ["456995111617", "490130135016", "000000000000", "999999999999"]) {
      expect(isValidJan(body + String(janCheckDigit(body)))).toBe(true);
    }
  });

  it("法人番号の基礎番号を 1 桁変えると合わなくなる（0 と 9 の入れ替えだけは mod 9 で見分けられない）", () => {
    const base = "7000012050002";
    for (let i = 1; i < 13; i++) {
      for (const d of "0123456789") {
        if (d === base[i]) continue;
        const changed = base.slice(0, i) + d + base.slice(i + 1);
        const swap09 = new Set([d, base[i]]).has("0") && new Set([d, base[i]]).has("9");
        expect(isValidCorporateNumber(changed)).toBe(swap09);
      }
    }
  });

  it("parseBool は NaN を読めない", () => {
    expect(() => parseBool(Number.NaN)).toThrow();
    expect(parseBool(Number.NaN, { default: false })).toBe(false);
    expect(() => parseBool(undefined)).toThrow();
    expect(parseBool(undefined, { default: true })).toBe(true);
  });
});
