// 文字列の整形（slug・切り詰め・大文字小文字の書き方・HTML・伏せ字）

function checkInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${name} は整数で指定する: ${String(value)}`);
  return value;
}

/** アクセント記号を落として小文字にし、英数字の並びを separator でつなぐ */
export function slugify(text: string, options: { separator?: string } = {}): string {
  const { separator = "-" } = options;
  const words = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g);
  return (words ?? []).join(separator);
}

/** コードポイントで数え、ellipsis を含めて length 以下に切り詰める */
export function truncate(text: string, length: number, options: { ellipsis?: string } = {}): string {
  const { ellipsis = "…" } = options;
  checkInt(length, "length");
  const ellipsisLength = Array.from(ellipsis).length;
  if (length < ellipsisLength) throw new Error(`length（${length}）が ellipsis の長さ（${ellipsisLength}）より小さい`);
  const chars = Array.from(text);
  if (chars.length <= length) return text;
  return chars.slice(0, length - ellipsisLength).join("") + ellipsis;
}

// ---- 単語の切り方（snake・camel・kebab で共通） ----

const UPPER = /^[\p{Lu}\p{Lt}]$/u;
const LOWER = /^\p{Ll}$/u;
const NUMBER = /^\p{N}$/u;
const CASELESS = /^[\p{L}\p{M}]$/u;

/** U: 大文字、l: 小文字、d: 数字、o: 大文字小文字の無い文字、空文字: 区切り */
function kind(ch: string): string {
  if (UPPER.test(ch)) return "U";
  if (LOWER.test(ch)) return "l";
  if (NUMBER.test(ch)) return "d";
  if (CASELESS.test(ch)) return "o";
  return "";
}

/** 文字・数字以外で区切り、さらに大文字の前（HTTPServer は HTTP|Server）で区切る */
function splitWords(text: string): string[] {
  const chars = Array.from(text);
  const kinds = chars.map(kind);
  const words: string[] = [];
  let current = "";
  chars.forEach((ch, i) => {
    const k = kinds[i];
    if (!k) {
      if (current) words.push(current);
      current = "";
      return;
    }
    if (current && k === "U") {
      const prev = kinds[i - 1];
      const next = kinds[i + 1] ?? "";
      if (prev !== "U" || next === "l") {
        words.push(current);
        current = "";
      }
    }
    current += ch;
  });
  if (current) words.push(current);
  return words;
}

/** snake_case にする（userId → user_id） */
export function toSnakeCase(text: string): string {
  return splitWords(text)
    .map((w) => w.toLowerCase())
    .join("_");
}

/** kebab-case にする（userId → user-id） */
export function toKebabCase(text: string): string {
  return splitWords(text)
    .map((w) => w.toLowerCase())
    .join("-");
}

/** camelCase にする（user_id → userId） */
export function toCamelCase(text: string): string {
  const [first, ...rest] = splitWords(text);
  if (first === undefined) return "";
  const capitalize = (w: string): string => {
    const [head = "", ...tail] = Array.from(w);
    return head.toUpperCase() + tail.join("").toLowerCase();
  };
  return first.toLowerCase() + rest.map(capitalize).join("");
}

// ---- HTML ----

const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const COMMENT = /<!--[\s\S]*?(?:-->|(?![\s\S]))/g;
const SCRIPT_STYLE = new RegExp(
  `<script\\b${ATTRS}>[\\s\\S]*?(?:</script\\s*>|(?![\\s\\S]))|<style\\b${ATTRS}>[\\s\\S]*?(?:</style\\s*>|(?![\\s\\S]))`,
  "gi",
);
const BR = new RegExp(`<br\\b${ATTRS}>`, "gi");
const BLOCK_END = /<\/(?:p|div|li|tr|h[1-6])\s*>/gi;
const TAG = new RegExp(`</?[A-Za-z]${ATTRS}>|<![^>]*>|<\\?[^>]*>`, "g");
const ENTITY = /&(?:(amp|lt|gt|quot|apos|nbsp)|#([0-9]+)|#[xX]([0-9A-Fa-f]+));/g;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const BLANK_LINE = /^[ \t\f\v\u00a0\u3000]*$/;
const TRIM = /^[ \t\n\f\v\u00a0\u3000]+|[ \t\n\f\v\u00a0\u3000]+$/g;

function decodeEntity(match: string, name?: string, dec?: string, hex?: string): string {
  if (name) return NAMED[name] as string;
  const cp = dec !== undefined ? parseInt(dec, 10) : parseInt(hex as string, 16);
  if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) return String.fromCodePoint(cp);
  return match;
}

/** 続く空行（空白だけの行を含む）は、何行あっても空の行 1 行にまとめる */
const squeeze = (blanks: string[]): string[] => (blanks.length > 0 ? [""] : []);

/** HTML のタグを除いて文字だけにする（script・style は中身ごと除き、改行を残す） */
export function stripHtml(html: string): string {
  const text = html
    .replace(COMMENT, "")
    .replace(SCRIPT_STYLE, "")
    .replace(BR, "\n")
    .replace(BLOCK_END, "\n")
    .replace(TAG, "")
    .replace(ENTITY, decodeEntity)
    .replace(/\r\n?/g, "\n");
  const out: string[] = [];
  let blanks: string[] = []; // 続いている空行（空白だけの行を含む）
  for (const line of text.split("\n")) {
    if (BLANK_LINE.test(line)) {
      blanks.push(line);
      continue;
    }
    out.push(...squeeze(blanks), line);
    blanks = [];
  }
  out.push(...squeeze(blanks));
  return out.join("\n").replace(TRIM, "");
}

/** & < > " ' を実体参照にする */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ---- 伏せ字 ----

/** 末尾 keepLast 文字だけ残して char で伏せる（長さは変えない） */
export function mask(text: string, options: { keepLast?: number; char?: string } = {}): string {
  const { keepLast = 4, char = "*" } = options;
  checkInt(keepLast, "keepLast");
  if (keepLast < 0) throw new Error(`keepLast は 0 以上で指定する: ${keepLast}`);
  if (Array.from(char).length !== 1) throw new Error(`char は 1 文字で指定する: ${JSON.stringify(char)}`);
  const chars = Array.from(text);
  const n = chars.length;
  if (n <= keepLast) return char.repeat(n);
  return char.repeat(n - keepLast) + chars.slice(n - keepLast).join("");
}

const B = "(?<![A-Za-z0-9_])"; // 英数字の途中から始まらない
const SECRET = new RegExp(
  [
    "-----BEGIN[A-Z0-9 ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END[A-Z0-9 ]*PRIVATE KEY-----|(?![\\s\\S]))",
    "https://hooks\\.slack\\.com/(?:services|workflows|triggers)/[A-Za-z0-9_/-]+",
    `${B}xox[a-z]-[A-Za-z0-9-]{10,}`,
    `${B}xapp-[A-Za-z0-9-]{10,}`,
    `${B}sk-[A-Za-z0-9_-]{20,}`,
    `${B}gh[pousr]_[A-Za-z0-9]{36,}`,
    `${B}github_pat_[A-Za-z0-9_]{22,}`,
    `${B}AIza[0-9A-Za-z_-]{35}`,
    `${B}(?:AKIA|ASIA)[0-9A-Z]{16}`,
    `${B}eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*`,
    `${B}([Bb][Ee][Aa][Rr][Ee][Rr][ \\t]+)[A-Za-z0-9._~+/-]+=*`,
  ].join("|"),
  "g",
);

/** API キー・トークン・秘密鍵・Bearer の値を replacement に置き換える */
export function redactSecrets(text: string, options: { replacement?: string } = {}): string {
  const { replacement = "[REDACTED]" } = options;
  return text.replace(SECRET, (_match: string, bearer?: string) => (bearer ?? "") + replacement);
}
