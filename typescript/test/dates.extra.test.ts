// dates の TypeScript だけのテスト（祝日の全日照合・タイムゾーン非依存・Date の入力・「今」を使う関数）
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  addBusinessDays,
  addMonths,
  age,
  dateRange,
  daysBetween,
  endOfMonth,
  formatDateJa,
  formatDatetimeJst,
  isJpHoliday,
  jpHolidayName,
  parseDate,
  relativeTimeJa,
  toJst,
  toWareki,
  weekdayJa,
} from "../src/dates.js";

const fixture = JSON.parse(
  readFileSync(new URL("../../cases/fixtures/jp_holidays.json", import.meta.url), "utf8"),
) as Array<[string, string]>;
const table = new Map(fixture);

/** UTC の年月日から 'YYYY-MM-DD' を作る（照合用。実装とは別の計算） */
const isoUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

describe("祝日を内閣府の表と照らす", () => {
  it("表は 1980-01-01 から始まり 700 件を超える", () => {
    expect(fixture.length).toBeGreaterThan(700);
    expect(fixture[0]?.[0]).toBe("1980-01-01");
  });

  it("1980-01-01 から表の最後の年の 12-31 まで毎日一致する", () => {
    const lastYear = Number([...table.keys()].sort().at(-1)?.slice(0, 4));
    const end = Date.UTC(lastYear, 11, 31);
    const mismatches: Array<[string, string | null, string | null]> = [];
    let checked = 0;
    for (let ms = Date.UTC(1980, 0, 1); ms <= end; ms += 86400000) {
      const key = isoUtc(ms);
      const expected = table.get(key) ?? null;
      const name = jpHolidayName(key);
      if (isJpHoliday(key) !== (expected !== null) || name !== expected) mismatches.push([key, expected, name]);
      checked += 1;
    }
    expect(checked).toBe(Math.round((end - Date.UTC(1980, 0, 1)) / 86400000) + 1);
    expect(mismatches.slice(0, 20)).toStrictEqual([]);
  });

  it("範囲の端", () => {
    expect(isJpHoliday("1980-01-01")).toBe(true);
    expect(jpHolidayName("2099-12-31")).toBeNull();
    expect(() => isJpHoliday(new Date(Date.UTC(1979, 11, 30, 15)))).toThrow();
    expect(() => jpHolidayName("2100-01-01")).toThrow();
  });

  it("表の外の年も法律の規則どおり", () => {
    expect(jpHolidayName("2030-01-14")).toBe("成人の日");
    expect(jpHolidayName("2030-03-20")).toBe("春分の日");
    expect(jpHolidayName("2030-05-06")).toBe("休日");
    expect(jpHolidayName("2032-09-21")).toBe("休日");
    expect(jpHolidayName("2099-12-23")).toBeNull();
  });
});

describe("Date を日本時間として読む", () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  const sample = (): unknown[] => {
    const d = new Date(Date.UTC(2026, 11, 22, 15, 0, 30)); // 日本時間 2026-12-23 00:00:30
    return [
      toJst(d),
      formatDateJa(d, { weekday: true }),
      weekdayJa(d),
      formatDatetimeJst(d, { seconds: true }),
      toWareki(new Date(Date.UTC(2019, 3, 30, 15))),
      parseDate(d),
      addMonths(new Date(Date.UTC(2026, 0, 30, 15)), 1),
      endOfMonth(new Date(Date.UTC(2024, 1, 1))),
      daysBetween(d, "2027-01-01"),
      isJpHoliday(new Date(Date.UTC(2026, 11, 31, 15))),
      addBusinessDays(new Date(Date.UTC(2026, 11, 25, 3)), 1),
      dateRange(new Date(Date.UTC(2026, 11, 29, 20)), "2027-01-01"),
    ];
  };

  const expected = [
    "2026-12-23T00:00:30+09:00",
    "2026年12月23日(水)",
    "水",
    "2026-12-23 00:00:30",
    "令和元年5月1日",
    "2026-12-23",
    "2026-02-28",
    "2024-02-29",
    9,
    true,
    "2026-12-28",
    ["2026-12-30", "2026-12-31", "2027-01-01"],
  ];

  for (const tz of ["UTC", "Asia/Tokyo", "America/Los_Angeles", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    it(`TZ=${tz} でも結果が同じ`, () => {
      process.env.TZ = tz;
      expect(sample()).toStrictEqual(expected);
    });
  }

  it("無効な Date はエラー", () => {
    expect(() => toJst(new Date(Number.NaN))).toThrow();
    expect(isJpHoliday(new Date(Number.NaN))).toBe(false);
  });
});

describe("範囲と型", () => {
  it("0001〜9999 年の外はエラー", () => {
    expect(() => toJst("9999-12-31T23:00:00Z")).toThrow();
    expect(() => toJst(1e20)).toThrow();
    expect(() => toJst(Number.POSITIVE_INFINITY)).toThrow();
    expect(toJst("0001-01-01T00:00:00+09:00")).toBe("0001-01-01T00:00:00+09:00");
  });

  it("想定外の型はエラー、isJpHoliday は false", () => {
    expect(() => toJst([2026, 12, 23] as unknown as string)).toThrow();
    expect(() => addMonths("2026-01-31", true as unknown as number)).toThrow();
    expect(isJpHoliday(null as unknown as string)).toBe(false);
    expect(isJpHoliday("2026-02-30")).toBe(false);
  });

  it("長い期間の一覧", () => {
    const days = dateRange("2024-01-01", "2024-12-31");
    expect(days.length).toBe(366);
    expect(days[59]).toBe("2024-02-29");
  });
});

describe("「今」を使う関数", () => {
  it("age は on を省くと日本時間の今日", () => {
    const todayJst = isoUtc(Date.now() + 9 * 3600 * 1000);
    const birth = `${Number(todayJst.slice(0, 4)) - 20}-01-01`;
    expect(age(birth)).toBe(age(birth, { on: todayJst }));
  });

  it("relativeTimeJa は now を省くと現在時刻", () => {
    expect(relativeTimeJa(new Date())).toBe("たった今");
    expect(relativeTimeJa(new Date(Date.now() - (5 * 60 + 10) * 1000))).toBe("5分前");
  });
});
