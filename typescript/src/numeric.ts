// 数値・金額・税・単位。丸めと税は 10 進の表記をもとに、BigInt の分数で誤差なく計算する

/** 円未満の丸め方 */
export type RoundYenMode = "floor" | "ceil" | "round";
/** 金額の書き方 */
export type YenStyle = "symbol" | "suffix";

/** 有理数 n / d（d は正。約分はしない） */
type Rat = { n: bigint; d: bigint };
/** half_up は 0.5 を 0 から遠い方へ、down は 0 に向けて、up は 0 から遠い方へ */
type RoundMode = "half_up" | "down" | "up";

// 無視する空白（言語ごとの \s の差をなくすため明示する）
const SPACES = " \t\n\r\f\v\u3000";

// ---- 入力の確認 ----

const opt = <T>(value: T | undefined, fallback: T): T => (value === undefined ? fallback : value);

function checkNumber(value: unknown, name = "value"): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${name} は有限の数値で渡す: ${String(value)}`);
  }
}

function checkNumeric(value: unknown, name = "value"): asserts value is number | bigint {
  if (typeof value !== "bigint") checkNumber(value, name);
}

/** 安全な範囲（Number.MAX_SAFE_INTEGER 以内）の整数を取り出す */
function asInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`${name} は安全な範囲の整数で渡す: ${String(value)}`);
  }
  return value;
}

/** 小数の桁数（0 以上の整数） */
function asDecimals(value: unknown, name = "decimals"): number {
  const d = asInt(value, name);
  if (d < 0) throw new Error(`${name} は 0 以上にする: ${d}`);
  return d;
}

/** 結果の整数を number にする。安全な範囲を超えたらエラー */
function safeInt(n: bigint): number {
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`結果が安全な整数の範囲を超える: ${n}`);
  }
  return Number(n);
}

// ---- 10 進の表記にもとづく有理数と丸め ----

const pow10 = (k: number): bigint => 10n ** BigInt(k);
const ratInt = (k: bigint): Rat => ({ n: k, d: 1n });
const ratAbs = (a: Rat): Rat => ({ n: a.n < 0n ? -a.n : a.n, d: a.d });
const ratMul = (a: Rat, b: Rat): Rat => ({ n: a.n * b.n, d: a.d * b.d });
const ratAdd = (a: Rat, b: Rat): Rat => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
/** a ≧ k（k は整数） */
const ratGe = (a: Rat, k: bigint): boolean => a.n >= k * a.d;

const NUMBER_TEXT = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

/** 数値を有理数にする。number は String() の最短の 10 進表記どおりの値として読む */
function toRat(value: number | bigint): Rat {
  if (typeof value === "bigint") return ratInt(value);
  const m = NUMBER_TEXT.exec(String(value));
  if (!m) throw new Error(`数値を読めない: ${value}`);
  const [, sign, intDigits, frac = "", exp = "0"] = m;
  const n = BigInt(intDigits + frac) * (sign ? -1n : 1n);
  const scale = frac.length - Number(exp);
  return scale <= 0 ? ratInt(n * pow10(-scale)) : { n, d: pow10(scale) };
}

/** r × 10^digits を整数に丸める */
function roundRat(r: Rat, digits: number, mode: RoundMode): bigint {
  let n = r.n;
  let d = r.d;
  if (digits >= 0) n *= pow10(digits);
  else d *= pow10(-digits);
  const negative = n < 0n;
  if (negative) n = -n;
  let q = n / d;
  const rest = n % d;
  if (mode === "half_up" ? 2n * rest >= d : mode === "up" && rest !== 0n) q += 1n;
  return negative ? -q : q;
}

/** 数字の並びを 3 桁ごとにカンマで区切る（'1234567' → '1,234,567'） */
function group3(digits: string): string {
  const head = digits.length % 3 || 3;
  const parts = [digits.slice(0, head)];
  for (let i = head; i < digits.length; i += 3) parts.push(digits.slice(i, i + 3));
  return parts.join(",");
}

/** n / 10^decimals を小数 decimals 桁の文字列にする。0 には符号を付けない */
function formatScaled(n: bigint, decimals: number, separate = true): string {
  const sign = n < 0n ? "-" : "";
  const s = (n < 0n ? -n : n).toString().padStart(decimals + 1, "0");
  const intPart = decimals > 0 ? s.slice(0, -decimals) : s;
  const frac = decimals > 0 ? s.slice(-decimals) : "";
  return sign + (separate ? group3(intPart) : intPart) + (frac ? `.${frac}` : "");
}

/** n / 10^decimals をいちばん近い number にする（10 進の文字列を経由する） */
const scaledToNumber = (n: bigint, decimals: number): number => Number(formatScaled(n, decimals, false));

/** 10 進で割り切れる有理数（分母が 2 と 5 だけでできている）を number にする */
function ratToNumber(r: Rat): number {
  let rest = r.d;
  let twos = 0;
  let fives = 0;
  while (rest % 2n === 0n) {
    rest /= 2n;
    twos += 1;
  }
  while (rest % 5n === 0n) {
    rest /= 5n;
    fives += 1;
  }
  if (rest !== 1n) throw new Error("10 進で割り切れない値");
  const k = Math.max(twos, fives);
  return scaledToNumber((r.n * pow10(k)) / r.d, k);
}

/** 小数部の末尾の 0 と、残らなければ小数点も落とす */
const stripZeros = (text: string): string => (text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text);

// ---- 書式 ----

/** 3 桁区切りの数値文字列にする（decimals 桁に四捨五入して 0 埋め） */
export function formatNumber(value: number | bigint, options: { decimals?: number } = {}): string {
  checkNumeric(value);
  const d = asDecimals(opt(options.decimals, 0));
  return formatScaled(roundRat(toRat(value), d, "half_up"), d);
}

/** 金額を「¥1,234」（symbol）か「1,234円」（suffix）にする。小数は四捨五入する */
export function formatYen(value: number | bigint, options: { style?: YenStyle } = {}): string {
  checkNumeric(value);
  const style = opt<unknown>(options.style, "symbol");
  if (style !== "symbol" && style !== "suffix") throw new Error(`style は 'symbol' か 'suffix': ${String(style)}`);
  const n = roundRat(toRat(value), 0, "half_up");
  const sign = n < 0n ? "-" : "";
  const body = group3((n < 0n ? -n : n).toString());
  return style === "symbol" ? `${sign}¥${body}` : `${sign}${body}円`;
}

/** 大きな整数を「1億2,345万6,789」のように万・億・兆・京で区切る（安全な範囲を超える数は bigint で渡す） */
export function formatKanjiUnits(value: number | bigint): string {
  let v = typeof value === "bigint" ? value : BigInt(asInt(value, "value"));
  if (v === 0n) return "0";
  const sign = v < 0n ? "-" : "";
  if (v < 0n) v = -v;
  const groups: [bigint, string][] = [];
  for (const unit of ["", "万", "億", "兆"]) {
    groups.push([v % 10000n, unit]);
    v /= 10000n;
  }
  // 京より上の単位は使わず、京の前に残りをすべて置く
  groups.push([v, "京"]);
  return (
    sign +
    groups
      .reverse()
      .filter(([g]) => g !== 0n)
      .map(([g, unit]) => group3(g.toString()) + unit)
      .join("")
  );
}

const COMPACT_UNITS: readonly [bigint, string][] = [
  [10n ** 4n, "万"],
  [10n ** 8n, "億"],
  [10n ** 12n, "兆"],
];

/** 「1.2万」「3.4億」のような短い表記にする。1 万未満は formatNumber と同じ */
export function formatCompactJa(value: number | bigint, options: { decimals?: number } = {}): string {
  checkNumeric(value);
  const d = asDecimals(opt(options.decimals, 1));
  const x = toRat(value);
  const sign = x.n < 0n ? "-" : "";
  const a = ratAbs(x);
  if (!ratGe(a, 10000n)) {
    const n = roundRat(a, 0, "half_up");
    if (n < 10000n) return (n !== 0n ? sign : "") + group3(n.toString());
    // 四捨五入で 1 万に達したら万で表す
  }
  let index = 0;
  while (index + 1 < COMPACT_UNITS.length && ratGe(a, COMPACT_UNITS[index + 1][0])) index += 1;
  for (;;) {
    const [base, name] = COMPACT_UNITS[index];
    const n = roundRat({ n: a.n, d: a.d * base }, d, "half_up");
    // 四捨五入で次の単位の 1 に達したら単位を上げる（兆が最大）
    if (n >= 10000n * pow10(d) && index + 1 < COMPACT_UNITS.length) {
      index += 1;
      continue;
    }
    return sign + stripZeros(formatScaled(n, d)) + name;
  }
}

/** 比率を「12.3%」にする（100 倍して decimals 桁に四捨五入） */
export function formatPercent(ratio: number, options: { decimals?: number } = {}): string {
  checkNumber(ratio, "ratio");
  const d = asDecimals(opt(options.decimals, 1));
  return formatScaled(roundRat(ratMul(toRat(ratio), ratInt(100n)), d, "half_up"), d) + "%";
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

/** バイト数を「1.5 MB」のように 1024 区切りの単位で表す */
export function formatBytes(value: number | bigint, options: { decimals?: number } = {}): string {
  checkNumeric(value);
  const d = asDecimals(opt(options.decimals, 1));
  const a = toRat(value);
  if (a.n < 0n) throw new Error(`value は 0 以上にする: ${value}`);
  let index = 0;
  while (index + 1 < BYTE_UNITS.length && ratGe(a, 1024n ** BigInt(index + 1))) index += 1;
  let n: bigint;
  for (;;) {
    n = roundRat({ n: a.n, d: a.d * 1024n ** BigInt(index) }, d, "half_up");
    // 四捨五入で 1024 に達したら次の単位に上げる
    if (n >= 1024n * pow10(d) && index + 1 < BYTE_UNITS.length) {
      index += 1;
      continue;
    }
    break;
  }
  let text = formatScaled(n, d, false);
  if (d > 0 && n % pow10(d) === 0n) text = text.split(".")[0];
  return `${text} ${BYTE_UNITS[index]}`;
}

const BYTES_TEXT = /^([0-9]+)(?:\.([0-9]+))?([A-Za-z]*)$/;
const BYTE_POWERS = new Map<string, number>([
  ["", 0],
  ["b", 0],
  ...[..."kmgtp"].flatMap((p, i) => ["", "b", "ib"].map((suffix): [string, number] => [p + suffix, i + 1])),
]);

/** 「1.5MB」などをバイト数（切り捨ての整数）にする。単位はどれも 1024 区切り */
export function parseBytes(text: string): number {
  if (typeof text !== "string") throw new Error(`text は文字列で渡す: ${String(text)}`);
  const s = [...text].filter((ch) => !SPACES.includes(ch)).join("");
  const m = BYTES_TEXT.exec(s);
  const power = m ? BYTE_POWERS.get(m[3].toLowerCase()) : undefined;
  if (!m || power === undefined) throw new Error(`バイト数として読めない: ${text}`);
  const frac = m[2] ?? "";
  return safeInt((BigInt(m[1] + frac) * 1024n ** BigInt(power)) / pow10(frac.length));
}

// ---- 丸め・金額・税 ----

/** 四捨五入する（0.5 は 0 から遠い方へ）。digits が負なら 10 の位などで丸める */
export function roundHalfUp(value: number, options: { digits?: number } = {}): number {
  checkNumber(value);
  const digits = asInt(opt(options.digits, 0), "digits");
  const n = roundRat(toRat(value), digits, "half_up");
  return digits <= 0 ? Number(n * pow10(-digits)) : scaledToNumber(n, digits);
}

const YEN_MODES: Record<RoundYenMode, RoundMode> = { floor: "down", ceil: "up", round: "half_up" };

function yenMode(mode: unknown): RoundMode {
  if (mode !== "floor" && mode !== "ceil" && mode !== "round") {
    throw new Error(`mode は 'floor' 'ceil' 'round' のどれか: ${String(mode)}`);
  }
  return YEN_MODES[mode];
}

function taxRate(rate: unknown): Rat {
  checkNumber(rate, "rate");
  if (rate < 0) throw new Error(`rate は 0 以上にする: ${rate}`);
  return toRat(rate);
}

/** 円未満を丸める。floor は 0 に向けて切り捨て、ceil は 0 から遠い方へ切り上げ、round は四捨五入 */
export function roundYen(value: number, options: { mode?: RoundYenMode } = {}): number {
  const mode = yenMode(opt<unknown>(options.mode, "floor"));
  checkNumber(value);
  return safeInt(roundRat(toRat(value), 0, mode));
}

/** 税抜価格から税込価格を出す（price × (100 + rate) / 100 を roundYen(mode) で丸める） */
export function taxIncluded(price: number, options: { rate?: number; mode?: RoundYenMode } = {}): number {
  const mode = yenMode(opt<unknown>(options.mode, "floor"));
  checkNumber(price, "price");
  const r = taxRate(opt(options.rate, 10));
  const factor: Rat = { n: 100n * r.d + r.n, d: 100n * r.d };
  return safeInt(roundRat(ratMul(toRat(price), factor), 0, mode));
}

/** 税込価格から税抜価格を出す（price × 100 / (100 + rate) を roundYen(mode) で丸める） */
export function taxExcluded(price: number, options: { rate?: number; mode?: RoundYenMode } = {}): number {
  const mode = yenMode(opt<unknown>(options.mode, "floor"));
  checkNumber(price, "price");
  const r = taxRate(opt(options.rate, 10));
  const factor: Rat = { n: 100n * r.d, d: 100n * r.d + r.n };
  return safeInt(roundRat(ratMul(toRat(price), factor), 0, mode));
}

/** 金額を count 人で割り、端数を先頭から 1 ずつ配る（合計は total に一致） */
export function splitAmount(total: number, count: number): number[] {
  const t = BigInt(asInt(total, "total"));
  const c = asInt(count, "count");
  if (c < 1) throw new Error(`count は 1 以上にする: ${c}`);
  const abs = t < 0n ? -t : t;
  const base = abs / BigInt(c);
  const rest = Number(abs % BigInt(c));
  const parts: number[] = [];
  for (let i = 0; i < c; i += 1) {
    const part = base + (i < rest ? 1n : 0n);
    parts.push(Number(t < 0n ? -part : part));
  }
  return parts;
}

// ---- 計算 ----

/** 増減率 (new − old) / |old| を返す。old が 0 なら null */
export function pctChange(oldValue: number, newValue: number): number | null {
  checkNumber(oldValue, "old");
  checkNumber(newValue, "new");
  if (oldValue === 0) return null;
  return (newValue - oldValue) / Math.abs(oldValue) + 0;
}

/** a / b を返す。b が 0 なら default（省略時は null） */
export function safeDivide<T = null>(a: number, b: number, options: { default?: T } = {}): number | T | null {
  checkNumber(a, "a");
  checkNumber(b, "b");
  if (b === 0) return options.default === undefined ? null : options.default;
  return a / b + 0;
}

/** value を low 以上 high 以下に収める。low > high はエラー */
export function clamp(value: number, low: number, high: number): number {
  checkNumber(value);
  checkNumber(low, "low");
  checkNumber(high, "high");
  if (low > high) throw new Error(`low が high より大きい: ${low} > ${high}`);
  return Math.min(Math.max(value, low), high);
}

/** パーセンタイル（Excel の PERCENTILE.INC と同じ線形補間）。p は 0〜100 */
export function percentile(values: readonly number[], p: number): number {
  if (!Array.isArray(values)) throw new Error("values は数値の配列で渡す");
  if (values.length === 0) throw new Error("values が空");
  for (const v of values) checkNumber(v, "values の要素");
  checkNumber(p, "p");
  if (p < 0 || p > 100) throw new Error(`p は 0〜100: ${p}`);
  const xs = [...values].sort((x, y) => x - y);
  const n = xs.length;
  const h = ((n - 1) * p) / 100;
  const lo = Math.floor(h);
  if (lo >= n - 1) return xs[n - 1] + 0;
  return xs[lo] + (h - lo) * (xs[lo + 1] - xs[lo]) + 0;
}

/** BigQuery のスキャン量からオンデマンド料金の目安（円・小数 2 桁に四捨五入）を出す */
export function bqQueryCostYen(
  bytesProcessed: number | bigint,
  options: { usdPerTib?: number; jpyPerUsd?: number } = {},
): number {
  checkNumeric(bytesProcessed, "bytesProcessed");
  const usd = opt(options.usdPerTib, 6.25);
  const jpy = opt(options.jpyPerUsd, 150);
  checkNumber(usd, "usdPerTib");
  checkNumber(jpy, "jpyPerUsd");
  const bytes = toRat(bytesProcessed);
  if (bytes.n < 0n || usd < 0 || jpy < 0) throw new Error("bytesProcessed・usdPerTib・jpyPerUsd は 0 以上にする");
  const cost = ratMul(ratMul(bytes, toRat(usd)), toRat(jpy));
  return scaledToNumber(roundRat({ n: cost.n, d: cost.d * 2n ** 40n }, 2, "half_up"), 2);
}

// ---- 日本語の数値表記を読む ----

const NEGATIVE_SIGNS = "-−－▲△";
const YEN_SIGNS = "¥￥";
const JA_TOKEN = /(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?|[千万億兆]/y;
const BIG_UNITS: Record<string, number> = { 万: 4, 億: 8, 兆: 12 };

function stripStart(s: string): string {
  let i = 0;
  while (i < s.length && SPACES.includes(s[i])) i += 1;
  return s.slice(i);
}

function stripEnd(s: string): string {
  let i = s.length;
  while (i > 0 && SPACES.includes(s[i - 1])) i -= 1;
  return s.slice(0, i);
}

/** 小数の表記（カンマ入り可）を有理数にする */
function decimalTextToRat(text: string): Rat {
  const [intDigits, frac = ""] = text.replace(/,/g, "").split(".");
  return { n: BigInt(intDigits + frac), d: pow10(frac.length) };
}

/** 「3億5000万」「1.2万」「2千」のような本体を有理数にする */
function parseJaBody(body: string, text: string): Rat {
  const tokens: string[] = [];
  JA_TOKEN.lastIndex = 0;
  while (JA_TOKEN.lastIndex < body.length) {
    const m = JA_TOKEN.exec(body);
    if (!m) throw new Error(`数値として読めない: ${text}`);
    tokens.push(m[0]);
  }
  let total = ratInt(0n);
  let group = ratInt(0n); // 万未満のまとまり
  let hasGroup = false; // group に数が入ったか
  let usedSen = false; // group の中で千を使ったか
  let pending: Rat | null = null; // 単位がまだ付いていない数
  let lastBig = 99;
  let seenNumber = false;
  for (const tok of tokens) {
    if (tok === "千") {
      if (pending === null || usedSen) throw new Error(`千の前に数が無いか、千が重なっている: ${text}`);
      group = ratAdd(group, ratMul(pending, ratInt(1000n)));
      pending = null;
      usedSen = true;
      hasGroup = true;
    } else if (tok in BIG_UNITS) {
      const power = BIG_UNITS[tok];
      if (power >= lastBig) throw new Error(`単位の順番がおかしい: ${text}`);
      if (pending !== null) {
        group = ratAdd(group, pending);
        pending = null;
        hasGroup = true;
      }
      if (!hasGroup) throw new Error(`${tok}の前に数が無い: ${text}`);
      total = ratAdd(total, ratMul(group, ratInt(pow10(power))));
      group = ratInt(0n);
      hasGroup = false;
      usedSen = false;
      lastBig = power;
    } else {
      if (pending !== null) throw new Error(`数値として読めない: ${text}`);
      pending = decimalTextToRat(tok);
      seenNumber = true;
    }
  }
  if (pending !== null) group = ratAdd(group, pending);
  if (!seenNumber) throw new Error(`数が無い: ${text}`);
  return ratAdd(total, group);
}

/** 「¥1,234」「1.2万」「△500」「3億5000万」などを数値にする */
export function parseNumberJa(text: string): number {
  if (typeof text !== "string") throw new Error(`text は文字列で渡す: ${String(text)}`);
  // 全角の数字・カンマ・ピリオドを半角に
  let s = stripEnd(stripStart(text.replace(/[０-９，．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))));
  let negative = false;
  if (s !== "" && NEGATIVE_SIGNS.includes(s[0])) {
    negative = true;
    s = stripStart(s.slice(1));
  }
  if (s !== "" && YEN_SIGNS.includes(s[0])) {
    s = stripStart(s.slice(1));
    if (s !== "" && NEGATIVE_SIGNS.includes(s[0])) {
      if (negative) throw new Error(`符号が重なっている: ${text}`);
      negative = true;
      s = stripStart(s.slice(1));
    }
  }
  if (s.endsWith("円")) s = stripEnd(s.slice(0, -1));
  if (s === "") throw new Error(`数が無い: ${text}`);
  const value = parseJaBody(s, text);
  const signed: Rat = { n: negative ? -value.n : value.n, d: value.d };
  if (signed.n % signed.d === 0n) return safeInt(signed.n / signed.d);
  return ratToNumber(signed);
}
