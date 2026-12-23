// 日本語の文字の変換・幅・漢数字
import { WIDTH_RANGES } from "./_eaw.js";

// ---- 全角・半角 ----

/** 全角の英数字・記号（U+FF01〜FF5E）と全角空白を半角にする */
export function toHalfwidth(text: string): string {
  return text
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ");
}

/** 半角の英数字・記号（U+0021〜007E）と半角空白を全角にする */
export function toFullwidth(text: string): string {
  return text.replace(/[\x21-\x7E]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "\u3000");
}

// U+FF61〜FF9F を順に全角にした文字。最後の 2 つは単独の濁点・半濁点
const HALF_KANA = Array.from(
  "。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜",
);
const shift = (chars: string, by: number): [string, string][] =>
  Array.from(chars, (c) => [c, String.fromCharCode(c.charCodeAt(0) + by)]);
// 濁点・半濁点と合成できる文字（Unicode の正準合成があるもの）
const DAKUTEN = new Map<string, string>([
  ...shift("カキクケコサシスセソタチツテトハヒフヘホ", 1),
  ["ウ", "ヴ"],
  ["ワ", "ヷ"],
  ["ヲ", "ヺ"],
]);
const HANDAKUTEN = new Map<string, string>(shift("ハヒフヘホ", 2));

/** 半角カタカナを全角にし、直前の半角カナと濁点・半濁点を合成する */
export function halfwidthKanaToFullwidth(text: string): string {
  const out: string[] = [];
  let canCompose = false; // 直前の文字が半角カナから来て、まだ合成していないか
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0xff61 || cp > 0xff9f) {
      out.push(ch);
      canCompose = false;
      continue;
    }
    const full = HALF_KANA[cp - 0xff61] as string;
    if (full === "゛" || full === "゜") {
      const table = full === "゛" ? DAKUTEN : HANDAKUTEN;
      const composed = canCompose ? table.get(out[out.length - 1] as string) : undefined;
      if (composed !== undefined) out[out.length - 1] = composed;
      else out.push(full);
      canCompose = false;
      continue;
    }
    out.push(full);
    canCompose = true;
  }
  return out.join("");
}

// ---- ひらがな・カタカナ ----

/** ひらがな（U+3041〜3096・ゝゞ）をカタカナにする */
export function hiraganaToKatakana(text: string): string {
  return text.replace(/[\u3041-\u3096\u309D\u309E]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/** カタカナ（U+30A1〜30F6・ヽヾ）をひらがなにする */
export function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30A1-\u30F6\u30FD\u30FE]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// ---- 正規化・判定 ----

/** NFKC・ハイフンの統一・空白の圧縮で、検索や比較に向く形にそろえる */
export function normalizeJa(text: string): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .normalize("NFKC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").replace(/^ | $/g, ""));
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start] === "") start++;
  while (end > start && lines[end - 1] === "") end--;
  return lines.slice(start, end).join("\n");
}

const isJapaneseChar = (cp: number): boolean =>
  (cp >= 0x3040 && cp <= 0x309f) ||
  (cp >= 0x30a0 && cp <= 0x30ff) ||
  (cp >= 0x31f0 && cp <= 0x31ff) ||
  (cp >= 0xff66 && cp <= 0xff9f) ||
  (cp >= 0x4e00 && cp <= 0x9fff) ||
  (cp >= 0x3400 && cp <= 0x4dbf) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  cp === 0x3005 ||
  cp === 0x3006;

/** ひらがな・カタカナ・漢字・々〆ヶ のどれかを含むか */
export function containsJapanese(text: string): boolean {
  for (const ch of text) {
    if (isJapaneseChar(ch.codePointAt(0) as number)) return true;
  }
  return false;
}

// ---- 幅と文字数 ----

/** 1 文字の幅。_eaw.ts の範囲の表を二分探索する */
function charWidth(cp: number): number {
  let lo = 0;
  let hi = WIDTH_RANGES.length / 3 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < WIDTH_RANGES[mid * 3]) hi = mid - 1;
    else if (cp > WIDTH_RANGES[mid * 3 + 1]) lo = mid + 1;
    else return WIDTH_RANGES[mid * 3 + 2];
  }
  return 1;
}

/** 等幅表示での幅（W・F は 2、結合文字と制御文字は 0、ほかは 1） */
export function displayWidth(text: string): number {
  let total = 0;
  for (const ch of text) total += charWidth(ch.codePointAt(0) as number);
  return total;
}

function checkInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${name} は整数で指定する: ${String(value)}`);
  return value;
}

/** 表示幅が width を超えるなら、ellipsis を含めて width 以下に切り詰める */
export function truncateWidth(text: string, width: number, options: { ellipsis?: string } = {}): string {
  const { ellipsis = "…" } = options;
  checkInt(width, "width");
  const ellipsisWidth = displayWidth(ellipsis);
  if (width < ellipsisWidth) throw new Error(`width（${width}）が ellipsis の幅（${ellipsisWidth}）より小さい`);
  if (displayWidth(text) <= width) return text;
  const limit = width - ellipsisWidth;
  let used = 0;
  let out = "";
  for (const ch of text) {
    used += charWidth(ch.codePointAt(0) as number);
    if (used > limit) break;
    out += ch;
  }
  return out + ellipsis;
}

const WHITESPACE = new Set([" ", "\u3000", "\t", "\n", "\r"]);

/** コードポイントで文字数を数える（\r\n は 1 文字） */
export function countChars(text: string, options: { ignoreWhitespace?: boolean } = {}): number {
  const { ignoreWhitespace = false } = options;
  let count = 0;
  for (const ch of text.replace(/\r\n/g, "\n")) {
    if (!ignoreWhitespace || !WHITESPACE.has(ch)) count++;
  }
  return count;
}

// ---- 漢数字 ----

const DIGITS = new Map<string, number>([
  ["〇", 0], ["一", 1], ["二", 2], ["三", 3], ["四", 4], ["五", 5], ["六", 6], ["七", 7], ["八", 8], ["九", 9],
  ["壱", 1], ["弐", 2], ["参", 3],
]);
const SMALL_UNITS = new Map<string, number>([["十", 10], ["拾", 10], ["百", 100], ["千", 1000]]);
const BIG_UNITS = new Map<string, number>([["万", 1e4], ["萬", 1e4], ["億", 1e8], ["兆", 1e12], ["京", 1e16]]);

type Token = { kind: "d" | "s"; value: number };

/** 大きい単位で区切った 1 区切り（0〜9999 か、位取りの並び）を読む */
function parseSection(tokens: Token[], fail: () => never): number {
  if (tokens.every((t) => t.kind === "d")) {
    return tokens.reduce((acc, t) => acc * 10 + t.value, 0);
  }
  let total = 0;
  let lastUnit = 1e4;
  let pending: number | null = null;
  for (const t of tokens) {
    if (t.kind === "d") {
      if (pending !== null || t.value === 0) fail();
      pending = t.value;
      continue;
    }
    if (t.value >= lastUnit) fail();
    total += (pending ?? 1) * t.value;
    lastUnit = t.value;
    pending = null;
  }
  return total + (pending ?? 0);
}

/**
 * 漢数字（位取りの並び・大字を含む）を整数にする。
 * Number.MAX_SAFE_INTEGER を超える値はエラーにする（Python 版は 10^20 未満まで返す）
 */
export function kanjiToInt(text: string): number {
  const fail = (): never => {
    throw new Error(`漢数字として読めない: ${JSON.stringify(text)}`);
  };
  if (typeof text !== "string" || text === "") fail();
  let total = 0;
  let lastBig = Infinity;
  let usedBig = false;
  let section: Token[] = [];
  for (const ch of text) {
    const digit = DIGITS.get(ch);
    const small = SMALL_UNITS.get(ch);
    const big = BIG_UNITS.get(ch);
    if (digit !== undefined) section.push({ kind: "d", value: digit });
    else if (small !== undefined) section.push({ kind: "s", value: small });
    else if (big !== undefined) {
      if (section.length === 0 || big >= lastBig) fail();
      const value = parseSection(section, fail);
      if (!(value > 0 && value < 1e4)) fail();
      total += value * big;
      lastBig = big;
      usedBig = true;
      section = [];
    } else fail();
  }
  if (section.length > 0) {
    const value = parseSection(section, fail);
    if (usedBig && value >= 1e4) fail();
    total += value;
  }
  if (total >= 1e20) throw new Error(`10^20 以上は扱わない: ${JSON.stringify(text)}`);
  if (!Number.isSafeInteger(total)) throw new Error(`Number で正確に表せない大きさ: ${JSON.stringify(text)}`);
  return total;
}

const KANJI_DIGITS = Array.from("〇一二三四五六七八九");
const LIMIT = 10n ** 20n;

function sectionToKanji(n: number): string {
  let out = "";
  for (const [unit, name] of [[1000, "千"], [100, "百"], [10, "十"]] as const) {
    const d = Math.floor(n / unit) % 10;
    if (d) out += (d === 1 ? "" : KANJI_DIGITS[d]) + name;
  }
  if (n % 10) out += KANJI_DIGITS[n % 10];
  return out;
}

/**
 * 0 以上 10^20 未満の整数を漢数字にする（十百千の前の一は付けず、万以上の前には付ける）。
 * Number.MAX_SAFE_INTEGER を超える値は bigint で渡す
 */
export function intToKanji(n: number | bigint): string {
  let v: bigint;
  if (typeof n === "bigint") v = n;
  else if (typeof n === "number" && Number.isSafeInteger(n)) v = BigInt(n);
  else throw new Error(`安全な整数か bigint で指定する: ${String(n)}`);
  if (v < 0n || v >= LIMIT) throw new Error(`0 以上 10^20 未満の整数だけを扱う: ${v}`);
  if (v === 0n) return "〇";
  let out = "";
  for (const [unit, name] of [[10n ** 16n, "京"], [10n ** 12n, "兆"], [10n ** 8n, "億"], [10n ** 4n, "万"], [1n, ""]] as const) {
    const section = Number((v / unit) % 10000n);
    if (section) out += sectionToKanji(section) + name;
  }
  return out;
}
