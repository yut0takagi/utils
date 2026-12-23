// 入力の確認と正規化（メール・URL・郵便番号・電話・JAN・法人番号・UUID・真偽値）

// 空白は Python 側と同じ集合（\s と同じ文字）にそろえる
const WS = "\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff";
const HAS_WS = new RegExp(`[${WS}]`);
const TRIM_WS = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
// 区切りとして受け付けるハイフンのたぐい
const HYPHENS = "\\-\\u2010\\u2011\\u2012\\u2013\\u2014\\u2015\\u2212\\u30fc\\uff0d\\uff70";
const ZIP_SEPARATORS = new RegExp(`[〒${HYPHENS}${WS}]`, "g");
const PHONE_SEPARATORS = new RegExp(`[${HYPHENS}${WS}()（）]`, "g");

const EMAIL =
  /^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/;
const URL_HEAD = /^([A-Za-z][A-Za-z0-9+.\-]*):\/\/([^\/?#]*)/;
const UUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

const TRUE_WORDS = new Set(["true", "yes", "y", "on", "1", "はい", "有", "あり", "○"]);
const FALSE_WORDS = new Set(["false", "no", "n", "off", "0", "いいえ", "無", "なし", "×"]);

const toHalfDigits = (text: string): string =>
  text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

const isDigits = (text: string, ...lengths: number[]): boolean =>
  lengths.includes(text.length) && /^[0-9]+$/.test(text);

/** メールアドレスの形か（@ が 1 つ・使える文字・全体 254 文字以下） */
export function isValidEmail(text: unknown): boolean {
  return typeof text === "string" && text.length <= 254 && EMAIL.test(text);
}

/** スキームが schemes にあり、'//' の後にホストがある URL か。空白を含むものは不可 */
export function isValidUrl(text: unknown, options: { schemes?: readonly string[] } = {}): boolean {
  const schemes = options.schemes ?? ["http", "https"];
  if (typeof text !== "string" || HAS_WS.test(text)) return false;
  if (!Array.isArray(schemes) || !schemes.every((s) => typeof s === "string")) return false;
  const m = URL_HEAD.exec(text);
  if (m === null || !schemes.some((s) => s.toLowerCase() === m[1]!.toLowerCase())) return false;
  const authority = m[2]!;
  const hostport = authority.slice(authority.lastIndexOf("@") + 1);
  let host: string;
  if (hostport.startsWith("[")) {
    const end = hostport.indexOf("]");
    if (end < 0) return false;
    host = hostport.slice(1, end);
    const rest = hostport.slice(end + 1);
    if (rest !== "" && !/^:[0-9]*$/.test(rest)) return false;
  } else {
    const colon = hostport.indexOf(":");
    host = colon < 0 ? hostport : hostport.slice(0, colon);
    if (colon >= 0 && !/^[0-9]*$/.test(hostport.slice(colon + 1))) return false;
  }
  return host !== "";
}

/** 郵便番号を '123-4567' にそろえる。〒・全角数字・各種ハイフン・空白を受け付ける */
export function normalizeZip(text: string): string {
  if (typeof text !== "string") throw new Error("郵便番号は文字列で渡す");
  const digits = toHalfDigits(text).replace(ZIP_SEPARATORS, "");
  if (!isDigits(digits, 7)) throw new Error(`郵便番号が 7 桁の数字ではない: ${text}`);
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

/** 日本の電話番号を数字だけにそろえる。'+81' は '0' にし、0 始まりの 10 桁か 11 桁でなければエラー */
export function normalizePhoneJp(text: string): string {
  if (typeof text !== "string") throw new Error("電話番号は文字列で渡す");
  let s = toHalfDigits(text).replace(/＋/g, "+").replace(PHONE_SEPARATORS, "");
  // '+81(0)3-…' のように国内用の 0 が残っていても 0 は 1 つにする
  if (s.startsWith("+81")) s = `0${s.slice(3).replace(/^0/, "")}`;
  if (!/^0[1-9][0-9]{8,9}$/.test(s)) throw new Error(`日本の電話番号ではない: ${text}`);
  return s;
}

/** JAN コードのチェックデジット（モジュラス 10・ウェイト 3:1）。7 桁か 12 桁の数字の文字列を渡す */
export function janCheckDigit(text: string): number {
  if (typeof text !== "string" || !isDigits(text, 7, 12)) {
    throw new Error(`JAN のチェックデジットは 7 桁か 12 桁の数字から求める: ${String(text)}`);
  }
  // チェックデジットのすぐ左の桁から順に ×3, ×1, ×3, …
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += Number(text[text.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (total % 10)) % 10;
}

/** 8 桁か 13 桁の JAN コードで、チェックデジットが合うか */
export function isValidJan(text: unknown): boolean {
  if (typeof text !== "string" || !isDigits(text, 8, 13)) return false;
  return janCheckDigit(text.slice(0, -1)) === Number(text[text.length - 1]);
}

/** 法人番号（13 桁）の先頭の検査用数字が 9 − (Σ Pn×Qn mod 9) と一致するか */
export function isValidCorporateNumber(text: unknown): boolean {
  if (typeof text !== "string" || !isDigits(text, 13)) return false;
  // Pn は基礎番号の最下位を 1 桁目とした n 桁目、Qn は n が奇数なら 1・偶数なら 2
  let total = 0;
  for (let n = 1; n <= 12; n++) {
    total += Number(text[13 - n]) * (n % 2 === 1 ? 1 : 2);
  }
  return 9 - (total % 9) === Number(text[0]);
}

/** 8-4-4-4-12 桁の 16 進の UUID か。version を渡すと版と variant も確かめる */
export function isValidUuid(text: unknown, options: { version?: number | null } = {}): boolean {
  const version = options.version ?? null;
  if (typeof text !== "string" || !UUID.test(text)) return false;
  if (version === null) return true;
  if (typeof version !== "number" || !Number.isInteger(version)) return false;
  return parseInt(text[14]!, 16) === version && "89ab".includes(text[19]!.toLowerCase());
}

/** 'yes'・'はい'・1 などを真偽値にする。読めなければ default、default も null ならエラー */
export function parseBool(value: unknown, options: { default?: boolean | null } = {}): boolean {
  const fallback = options.default ?? null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
  } else if (typeof value === "string") {
    const word = value.normalize("NFKC").replace(TRIM_WS, "").toLowerCase();
    if (TRUE_WORDS.has(word)) return true;
    if (FALSE_WORDS.has(word)) return false;
  }
  if (fallback !== null) return fallback;
  throw new Error(`真偽値として読めない: ${String(value)}`);
}
