// 日付と時刻の関数。タイムゾーンは日本時間の固定 +09:00 とする。
// Date は時点としてだけ使い、実行環境のタイムゾーンに左右される取得（getDate など）はしない。

/** 日付・日時として受け付ける値（ISO 8601 文字列・エポック秒・Date） */
export type DateInput = string | number | Date;

const JST_OFFSET = 9 * 3600;
const DAY = 86400;
const WEEKDAYS = "月火水木金土日";
const MIN_DAYS = daysFromCivil(1, 1, 1);
const MAX_DAYS = daysFromCivil(9999, 12, 31);

// ISO 8601 の日付（と時刻・オフセット）
const ISO_RE =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})(?:[T ]([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:[.,]([0-9]+))?)?(Z|z|[+-][0-9]{2}(?::?[0-9]{2})?)?)?$/;

// ---- 内部: 日数と日付の変換（1970-01-01 からの日数。グレゴリオ暦を過去にも延ばす） ----

/** 年月日を 1970-01-01 からの日数にする（範囲は確かめない） */
function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

type Ymd = { y: number; m: number; d: number };

/** 1970-01-01 からの日数を年月日にする */
function civilFromDays(days: number): Ymd {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeap(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** 年月日を日数にする。存在しない日付・0001〜9999 年の外はエラー */
function daysOf(y: number, m: number, d: number): number {
  if (!(y >= 1 && y <= 9999) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= daysInMonth(y, m))) {
    throw new Error(`存在しない日付: ${y}-${m}-${d}`);
  }
  return daysFromCivil(y, m, d);
}

/** 日数が 0001〜9999 年に収まるか確かめる */
function checkDays(days: number): number {
  if (!(days >= MIN_DAYS && days <= MAX_DAYS)) throw new Error("扱える日付の範囲（0001〜9999 年）を超えている");
  return days;
}

/** 月曜 0 〜 日曜 6 の曜日 */
function weekdayOf(days: number): number {
  return (((days + 3) % 7) + 7) % 7;
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

function fmt(days: number): string {
  const { y, m, d } = civilFromDays(days);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

function toInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${name} は整数で渡す`);
  return value;
}

// ---- 内部: 入力の読み取り ----

/** ISO 8601 の文字列をエポック秒にする（秒未満は切り捨て、オフセットが無ければ日本時間） */
function parseIso(text: string): number {
  const m = ISO_RE.exec(text);
  if (!m) throw new Error(`日時として読めない: ${JSON.stringify(text)}`);
  const days = daysOf(Number(m[1]), Number(m[2]), Number(m[3]));
  const h = m[4] ? Number(m[4]) : 0;
  const minute = m[5] ? Number(m[5]) : 0;
  const sec = m[6] ? Number(m[6]) : 0;
  if (h > 23 || minute > 59 || sec > 59) throw new Error(`存在しない時刻: ${text}`);
  const off = m[8];
  let offset = JST_OFFSET;
  if (off === "Z" || off === "z") {
    offset = 0;
  } else if (off !== undefined) {
    const digits = off.slice(1).replace(":", "");
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2) || "0");
    if (oh > 23 || om > 59) throw new Error(`オフセットが範囲外: ${text}`);
    offset = (oh * 3600 + om * 60) * (off[0] === "+" ? 1 : -1);
  }
  return days * DAY + h * 3600 + minute * 60 + sec - offset;
}

/** 日時の入力をエポック秒（整数）にする */
function toEpoch(value: unknown): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (!Number.isFinite(ms)) throw new Error("無効な Date");
    return Math.floor(ms / 1000);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("有限の数で渡す");
    return Math.floor(value);
  }
  if (typeof value === "string") return parseIso(value);
  throw new Error(`日時として読めない: ${String(value)}`);
}

/** エポック秒を日本時間の日数と、その日の 0 時からの秒数に分ける */
function jstParts(epoch: number): { days: number; rest: number } {
  const local = epoch + JST_OFFSET;
  const days = Math.floor(local / DAY);
  return { days: checkDays(days), rest: local - days * DAY };
}

/** 日付の入力を日本時間の日数にする。日時が来たら日本時間の日付にする */
function toDays(value: unknown): number {
  return jstParts(toEpoch(value)).days;
}

const nowEpoch = (): number => Math.floor(Date.now() / 1000);

// ---- 書式 ----

/** 日時を日本時間の 'YYYY-MM-DDTHH:MM:SS+09:00' にする */
export function toJst(value: DateInput): string {
  const { days, rest } = jstParts(toEpoch(value));
  return `${fmt(days)}T${pad(Math.floor(rest / 3600))}:${pad(Math.floor(rest / 60) % 60)}:${pad(rest % 60)}+09:00`;
}

/** 日付を「2026年12月23日」（weekday: true で末尾に「(水)」）にする */
export function formatDateJa(value: DateInput, options: { weekday?: boolean } = {}): string {
  const days = toDays(value);
  const { y, m, d } = civilFromDays(days);
  const text = `${y}年${m}月${d}日`;
  return options.weekday ? `${text}(${WEEKDAYS[weekdayOf(days)]})` : text;
}

/** 曜日を「月」〜「日」の 1 文字で返す */
export function weekdayJa(value: DateInput): string {
  return WEEKDAYS[weekdayOf(toDays(value))] as string;
}

/** 日時を日本時間の「2026-12-23 10:05」（seconds: true で秒まで）にする */
export function formatDatetimeJst(value: DateInput, options: { seconds?: boolean } = {}): string {
  const { days, rest } = jstParts(toEpoch(value));
  const text = `${fmt(days)} ${pad(Math.floor(rest / 3600))}:${pad(Math.floor(rest / 60) % 60)}`;
  return options.seconds ? `${text}:${pad(rest % 60)}` : text;
}

// ---- 和暦 ----

// [元号, 略号, 開始日の日数]。新しい順に並べる
type Era = readonly [string, string, number];
const ERAS: readonly Era[] = [
  ["令和", "R", daysFromCivil(2019, 5, 1)],
  ["平成", "H", daysFromCivil(1989, 1, 8)],
  ["昭和", "S", daysFromCivil(1926, 12, 25)],
  ["大正", "T", daysFromCivil(1912, 7, 30)],
  ["明治", "M", daysFromCivil(1868, 10, 23)],
];

const WAREKI_RE =
  /^(明治|大正|昭和|平成|令和|[MTSHRmtshr])(元|[0-9]{1,4})(?:年([0-9]{1,2})月([0-9]{1,2})日|([./-])([0-9]{1,2})\5([0-9]{1,2}))$/;
const TRIM_RE = /^[ \t\n\r\f\v\u3000]+|[ \t\n\r\f\v\u3000]+$/g;

/** 全角の英数字・記号（U+FF01〜U+FF5E）と全角空白を半角にし、前後の空白を除く */
function normalize(text: string): string {
  return text
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, " ")
    .replace(TRIM_RE, "");
}

/** 日付を和暦（令和8年12月23日）にする。1 年目は gannen: true（既定）で「元年」 */
export function toWareki(value: DateInput, options: { gannen?: boolean } = {}): string {
  const days = toDays(value);
  const gannen = options.gannen ?? true;
  const { y, m, d } = civilFromDays(days);
  for (const [name, , start] of ERAS) {
    if (days >= start) {
      const year = y - civilFromDays(start).y + 1;
      const yearText = gannen && year === 1 ? "元" : String(year);
      return `${name}${yearText}年${m}月${d}日`;
    }
  }
  throw new Error(`明治より前の日付は和暦にしない: ${fmt(days)}`);
}

/** 正規化済みの文字列が和暦の形なら 'YYYY-MM-DD' を返す。形が違えば null、期間外はエラー */
function matchWareki(text: string): string | null {
  const m = WAREKI_RE.exec(text);
  if (!m) return null;
  const era = m[1] as string;
  const index = ERAS.findIndex(([name, abbr]) => era === name || era === abbr || era === abbr.toLowerCase());
  const [name, , start] = ERAS[index] as Era;
  const year = m[2] === "元" ? 1 : Number(m[2]);
  if (year < 1) throw new Error(`和暦の年は 1 以上: ${text}`);
  const month = Number(m[3] ?? m[6]);
  const day = Number(m[4] ?? m[7]);
  const days = daysOf(civilFromDays(start).y + year - 1, month, day);
  const end = index > 0 ? (ERAS[index - 1] as Era)[2] : null;
  if (days < start || (end !== null && days >= end)) throw new Error(`${name}の期間外の日付: ${text}`);
  return fmt(days);
}

/** 和暦の文字列（令和8年12月23日、R8.12.23 など）を 'YYYY-MM-DD' にする */
export function fromWareki(text: string): string {
  if (typeof text !== "string") throw new Error(`文字列で渡す: ${String(text)}`);
  const result = matchWareki(normalize(text));
  if (result === null) throw new Error(`和暦として読めない: ${text}`);
  return result;
}

const DATE_PATTERNS: ReadonlyArray<readonly [RegExp, readonly [number, number, number]]> = [
  [/^([0-9]{4})([-/.])([0-9]{1,2})\2([0-9]{1,2})$/, [1, 3, 4]],
  [/^([0-9]{4})([0-9]{2})([0-9]{2})$/, [1, 2, 3]],
  [/^([0-9]{4})年([0-9]{1,2})月([0-9]{1,2})日$/, [1, 2, 3]],
];

/** いろいろな書き方の日付（2026/1/5、20261223、2026年12月23日、和暦、ISO 8601）を 'YYYY-MM-DD' にする */
export function parseDate(text: DateInput): string {
  if (typeof text !== "string") return fmt(toDays(text));
  const s = normalize(text);
  for (const [re, [gy, gm, gd]] of DATE_PATTERNS) {
    const m = re.exec(s);
    if (m) return fmt(daysOf(Number(m[gy]), Number(m[gm]), Number(m[gd])));
  }
  const wareki = matchWareki(s);
  if (wareki !== null) return wareki;
  if (ISO_RE.test(s)) return fmt(jstParts(parseIso(s)).days);
  throw new Error(`日付として読めない: ${text}`);
}

// ---- 月・期間 ----

/** 月を足し引きし、月末をはみ出したら月末にそろえる */
export function addMonths(value: DateInput, months: number): string {
  const { y, m, d } = civilFromDays(toDays(value));
  const total = y * 12 + (m - 1) + toInt(months, "months");
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12 + 1;
  if (!(ny >= 1 && ny <= 9999)) throw new Error("扱える日付の範囲（0001〜9999 年）を超えている");
  return fmt(daysFromCivil(ny, nm, Math.min(d, daysInMonth(ny, nm))));
}

/** その月の末日を返す */
export function endOfMonth(value: DateInput): string {
  const { y, m } = civilFromDays(toDays(value));
  return fmt(daysFromCivil(y, m, daysInMonth(y, m)));
}

/** 開始日から終了日までの日付の一覧（両端を含む）。start > end は空 */
export function dateRange(start: DateInput, end: DateInput, options: { step?: number } = {}): string[] {
  const first = toDays(start);
  const last = toDays(end);
  const step = toInt(options.step ?? 1, "step");
  if (step < 1) throw new Error("step は 1 以上");
  const out: string[] = [];
  for (let i = first; i <= last; i += step) out.push(fmt(i));
  return out;
}

/** 年度を返す（既定は 4 月始まり、startMonth: 1 なら暦年） */
export function fiscalYear(value: DateInput, options: { startMonth?: number } = {}): number {
  const { y, m } = civilFromDays(toDays(value));
  const s = toInt(options.startMonth ?? 4, "startMonth");
  if (s < 1 || s > 12) throw new Error("startMonth は 1〜12");
  return m >= s ? y : y - 1;
}

/** 満年齢を返す。誕生日当日に増え、2 月 29 日生まれは平年では 3 月 1 日に増える */
export function age(birth: DateInput, options: { on?: DateInput | null } = {}): number {
  const bDays = toDays(birth);
  const onDays = options.on != null ? toDays(options.on) : jstParts(nowEpoch()).days;
  if (onDays < bDays) throw new Error("on が birth より前");
  const b = civilFromDays(bDays);
  const t = civilFromDays(onDays);
  const before = t.m < b.m || (t.m === b.m && t.d < b.d);
  return t.y - b.y - (before ? 1 : 0);
}

/** 2 つの日付の日数差（b − a）。日時は日本時間の日付で比べる */
export function daysBetween(a: DateInput, b: DateInput): number {
  return toDays(b) - toDays(a);
}

// ---- 祝日 ----

const HOLIDAY_MIN = daysFromCivil(1980, 1, 1);
const HOLIDAY_MAX = daysFromCivil(2099, 12, 31);
const FURIKAE_2007 = daysFromCivil(2007, 1, 1); // 振替休日が「次の祝日でない日」になった日
const KOKUMIN_START = daysFromCivil(1985, 12, 27); // 国民の休日ができた日
const SUNDAY = 6;

// 皇室行事などの特例と、内閣府の CSV で名前が特別な日
const SPECIAL_DAYS: Readonly<Record<string, string>> = {
  "1989-02-24": "大喪の礼",
  "1990-11-12": "即位礼正殿の儀",
  "1993-06-09": "結婚の儀",
  "2019-05-01": "休日（祝日扱い）",
  "2019-10-22": "休日（祝日扱い）",
};
// オリンピックによる 2020・2021 年の移動（海の日・スポーツの日・山の日）
const OLYMPIC_DAYS: Readonly<Record<number, Readonly<Record<string, string>>>> = {
  2020: { "7-23": "海の日", "7-24": "スポーツの日", "8-10": "山の日" },
  2021: { "7-22": "海の日", "7-23": "スポーツの日", "8-8": "山の日" },
};

/** その月の第 n 月曜の日 */
function nthMonday(y: number, m: number, n: number): number {
  const first = weekdayOf(daysFromCivil(y, m, 1));
  return 1 + ((7 - first) % 7) + 7 * (n - 1);
}

/** 春分・秋分の日（1980〜2099 年の近似式） */
function equinoxDay(y: number, base: number): number {
  return Math.floor(base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
}

/** 国民の祝日（特例の日を含む）の名前。振替休日と国民の休日は含めない */
function shukujitsu(days: number): string | null {
  const { y, m, d } = civilFromDays(days);
  const special = SPECIAL_DAYS[fmt(days)];
  if (special !== undefined) return special;
  const olympic = OLYMPIC_DAYS[y];
  if (olympic !== undefined) {
    const moved = olympic[`${m}-${d}`];
    if (moved !== undefined) return moved;
  }
  switch (m) {
    case 1:
      if (d === 1) return "元日";
      if (d === (y <= 1999 ? 15 : nthMonday(y, 1, 2))) return "成人の日";
      break;
    case 2:
      if (d === 11) return "建国記念の日";
      if (d === 23 && y >= 2020) return "天皇誕生日";
      break;
    case 3:
      if (d === equinoxDay(y, 20.8431)) return "春分の日";
      break;
    case 4:
      if (d === 29) return y <= 1988 ? "天皇誕生日" : y <= 2006 ? "みどりの日" : "昭和の日";
      break;
    case 5:
      if (d === 3) return "憲法記念日";
      if (d === 4 && y >= 2007) return "みどりの日";
      if (d === 5) return "こどもの日";
      break;
    case 7:
      if (olympic !== undefined) return null;
      if ((y >= 1996 && y <= 2002 && d === 20) || (y >= 2003 && d === nthMonday(y, 7, 3))) return "海の日";
      break;
    case 8:
      if (d === 11 && y >= 2016 && olympic === undefined) return "山の日";
      break;
    case 9:
      if (d === (y <= 2002 ? 15 : nthMonday(y, 9, 3))) return "敬老の日";
      if (d === equinoxDay(y, 23.2488)) return "秋分の日";
      break;
    case 10:
      if (y <= 1999) return d === 10 ? "体育の日" : null;
      if (olympic !== undefined || d !== nthMonday(y, 10, 2)) return null;
      if (y <= 2018) return "体育の日";
      return y === 2019 ? "体育の日（スポーツの日）" : "スポーツの日";
    case 11:
      if (d === 3) return "文化の日";
      if (d === 23) return "勤労感謝の日";
      break;
    case 12:
      if (d === 23 && y >= 1989 && y <= 2018) return "天皇誕生日";
      break;
  }
  return null;
}

/** 振替休日か（days 自身は祝日でない前提） */
function isFurikae(days: number): boolean {
  let prev = days - 1;
  if (days < FURIKAE_2007) {
    // 1973〜2006 年: 日曜の祝日の翌日
    return weekdayOf(prev) === SUNDAY && shukujitsu(prev) !== null;
  }
  // 2007 年から: 日曜の祝日から続く祝日のあとの最初の日
  while (shukujitsu(prev) !== null) {
    if (weekdayOf(prev) === SUNDAY) return true;
    prev -= 1;
  }
  return false;
}

/** 国民の休日か（前後の日が祝日で挟まれた日。days 自身は祝日でない前提） */
function isKokumin(days: number): boolean {
  if (days < KOKUMIN_START) return false;
  if (days < FURIKAE_2007 && weekdayOf(days) === SUNDAY) return false; // 2006 年までは日曜を除く
  return shukujitsu(days - 1) !== null && shukujitsu(days + 1) !== null;
}

/** 範囲を確かめたうえで、祝日・休日の名前を返す */
function holidayName(days: number): string | null {
  if (days < HOLIDAY_MIN || days > HOLIDAY_MAX) {
    throw new Error(`祝日を扱える範囲（1980-01-01〜2099-12-31）の外: ${fmt(days)}`);
  }
  const name = shukujitsu(days);
  if (name !== null) return name;
  return isFurikae(days) || isKokumin(days) ? "休日" : null;
}

/** 日本の祝日・休日なら true。読めない入力は false、範囲外（1980〜2099 年の外）はエラー */
export function isJpHoliday(value: DateInput): boolean {
  let days: number;
  try {
    days = toDays(value);
  } catch {
    return false;
  }
  return holidayName(days) !== null;
}

/** 祝日・休日の名前（内閣府の CSV と同じ表記）を返す。祝日でなければ null */
export function jpHolidayName(value: DateInput): string | null {
  return holidayName(toDays(value));
}

/** 土日祝を飛ばして営業日を足し引きする。days: 0 は入力をそのまま返す */
export function addBusinessDays(value: DateInput, days: number): string {
  let current = toDays(value);
  let remaining = toInt(days, "days");
  const step = remaining > 0 ? 1 : -1;
  remaining = Math.abs(remaining);
  while (remaining > 0) {
    current = checkDays(current + step);
    if (weekdayOf(current) < 5 && holidayName(current) === null) remaining -= 1;
  }
  return fmt(current);
}

// ---- 時間の表現 ----

/** 秒数を「1日1時間1分1秒」にする。0 の単位は省き、0 は「0秒」。小数は切り捨て */
export function formatDurationJa(seconds: number): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) throw new Error("秒数は有限の数で渡す");
  if (seconds < 0) throw new Error("負の秒数は扱わない");
  let total = Math.floor(seconds);
  if (total === 0) return "0秒";
  const parts: string[] = [];
  for (const [unit, size] of [["日", DAY], ["時間", 3600], ["分", 60], ["秒", 1]] as const) {
    const n = Math.floor(total / size);
    total -= n * size;
    if (n > 0) parts.push(`${n}${unit}`);
  }
  return parts.join("");
}

/** 「3分前」「2日後」のような相対表現。30 日以上離れていれば formatDateJa の日付 */
export function relativeTimeJa(value: DateInput, options: { now?: DateInput | null } = {}): string {
  const target = toEpoch(value);
  const base = options.now != null ? toEpoch(options.now) : nowEpoch();
  const diff = target - base;
  const gap = Math.abs(diff);
  const suffix = diff < 0 ? "前" : "後";
  if (gap < 60) return "たった今";
  if (gap < 3600) return `${Math.floor(gap / 60)}分${suffix}`;
  if (gap < DAY) return `${Math.floor(gap / 3600)}時間${suffix}`;
  if (gap < 30 * DAY) return `${Math.floor(gap / DAY)}日${suffix}`;
  return formatDateJa(target);
}
