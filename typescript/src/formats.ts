// CSV・Markdown 表・JSON Lines・クエリ文字列・base64url・ファイル名

type Row = Readonly<Record<string, unknown>> | readonly unknown[];

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/** 対になっていないサロゲート（UTF-8 にできない） */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// ---- 値の文字列化 ----

/** CSV・Markdown の 1 つの値を文字列にする（null → ''、真偽値 → 'true'/'false'） */
function toText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return value;
  if (Array.isArray(value) || isPlainObject(value)) throw new Error("値にリストや辞書は入れられない");
  return String(value);
}

// ---- 表（CSV・Markdown） ----

function toTable(rows: unknown, columns: unknown): [string[] | null, unknown[][]] {
  if (!Array.isArray(rows)) throw new Error("rows は配列で渡す");
  let header: string[] | null = null;
  if (columns !== undefined && columns !== null) {
    if (!Array.isArray(columns) || !columns.every((c) => typeof c === "string")) {
      throw new Error("columns は文字列の配列で渡す");
    }
    header = [...(columns as string[])];
  }
  if (rows.length > 0 && rows.every(isPlainObject)) {
    if (header === null) {
      const seen = new Set<string>();
      header = [];
      for (const row of rows) {
        for (const key of Object.keys(row)) {
          if (!seen.has(key)) {
            seen.add(key);
            header.push(key);
          }
        }
      }
    }
    const names = header;
    return [names, rows.map((row) => names.map((c) => (Object.hasOwn(row, c) ? row[c] : null)))];
  }
  if (rows.every((r) => Array.isArray(r))) return [header, rows.map((r) => [...(r as unknown[])])];
  throw new Error("rows はオブジェクトの配列か配列の配列で渡す（混ぜられない）");
}

function csvCell(value: unknown): string {
  const text = toText(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export type ToCsvOptions = {
  columns?: readonly string[] | null;
  bom?: boolean;
  newline?: string;
};

/** 行の配列を CSV にする。オブジェクトの行には見出し行を付け、既定で先頭に BOM を付ける */
export function toCsv(rows: readonly Row[], options: ToCsvOptions = {}): string {
  const newline = options.newline ?? "\r\n";
  if (typeof newline !== "string") throw new Error("newline は文字列で渡す");
  const [header, body] = toTable(rows, options.columns);
  const lines = header === null ? body : [header, ...body];
  const out = lines.map((line) => line.map(csvCell).join(",") + newline).join("");
  return ((options.bom ?? true) ? "\ufeff" : "") + out;
}

/** CSV を読む。header が true（既定）なら行ごとのオブジェクト、false なら配列の配列。値は文字列のまま */
export function parseCsv(text: string, options?: { header?: true }): Record<string, string>[];
export function parseCsv(text: string, options: { header: false }): string[][];
export function parseCsv(text: string, options?: { header?: boolean }): Record<string, string>[] | string[][];
export function parseCsv(text: string, options: { header?: boolean } = {}): Record<string, string>[] | string[][] {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  if (text.startsWith("\ufeff")) text = text.slice(1);
  const records: string[][] = [];
  const n = text.length;
  const atLineEnd = (i: number): boolean => text[i] === "\n" || text.startsWith("\r\n", i);
  let i = 0;
  while (i < n) {
    const row: string[] = [];
    let quotedAny = false;
    for (;;) {
      if (i < n && text[i] === '"') {
        quotedAny = true;
        i += 1;
        let buf = "";
        for (;;) {
          if (i >= n) throw new Error(`${records.length + 1} 件目の行で '"' が閉じていない`);
          if (text[i] === '"') {
            if (text[i + 1] === '"') {
              buf += '"';
              i += 2;
              continue;
            }
            i += 1;
            break;
          }
          buf += text[i];
          i += 1;
        }
        if (i < n && text[i] !== "," && !atLineEnd(i)) {
          throw new Error(`${records.length + 1} 件目の行で、閉じた '"' の後ろに文字がある`);
        }
        row.push(buf);
      } else {
        const start = i;
        while (i < n && text[i] !== "," && !atLineEnd(i)) i += 1;
        row.push(text.slice(start, i));
      }
      if (i < n && text[i] === ",") {
        i += 1;
        continue;
      }
      if (i < n) i += text[i] === "\r" ? 2 : 1;
      break;
    }
    // 何も無い行（囲みの無い空の 1 列）は飛ばす
    if (row.length === 1 && row[0] === "" && !quotedAny) continue;
    records.push(row);
  }
  if (options.header === false) return records;
  const [names, ...rest] = records;
  if (names === undefined) return [];
  return rest.map((row, index) => {
    if (row.length > names.length) {
      throw new Error(`${index + 2} 件目の行の列が見出しより多い（${row.length} > ${names.length}）`);
    }
    return Object.fromEntries(names.map((name, j) => [name, row[j] ?? ""]));
  });
}

const ALIGN: Readonly<Record<string, string>> = { left: ":---", right: "---:", center: ":---:" };

function mdCell(value: unknown): string {
  return toText(value).replaceAll("|", "\\|").replace(/\r\n|\r|\n/g, "<br>");
}

export type ToMarkdownTableOptions = {
  columns?: readonly string[] | null;
  align?: Readonly<Record<string, "left" | "right" | "center">> | null;
};

/** 行の配列を Markdown の表にする（末尾に改行は付けない） */
export function toMarkdownTable(rows: readonly Row[], options: ToMarkdownTableOptions = {}): string {
  const [header, body] = toTable(rows, options.columns);
  if (header === null) {
    if (body.length > 0) throw new Error("配列の配列を表にするときは columns（見出し）を渡す");
    return "";
  }
  const align = options.align ?? null;
  if (align !== null) {
    if (!isPlainObject(align)) throw new Error("align は {列名: 'left'|'right'|'center'} で渡す");
    for (const [key, value] of Object.entries(align)) {
      if (!header.includes(key)) throw new Error(`align に無い列がある: ${key}`);
      if (typeof value !== "string" || !Object.hasOwn(ALIGN, value)) {
        throw new Error(`align は 'left' 'right' 'center' のどれか（${String(value)} が来た）`);
      }
    }
  }
  const marks = header.map((c) => (align !== null && Object.hasOwn(align, c) ? ALIGN[align[c]!]! : "---"));
  const lines = [`| ${header.map(mdCell).join(" | ")} |`, `| ${marks.join(" | ")} |`];
  for (const row of body) {
    if (row.length > header.length) throw new Error(`行の値が列より多い（${row.length} > ${header.length}）`);
    lines.push(`| ${header.map((_, j) => mdCell(row[j])).join(" | ")} |`);
  }
  return lines.join("\n");
}

// ---- JSON Lines ----

/** JSON に書けない値（NaN・Infinity・undefined・関数など）を黙って null にせずエラーにする */
function strictJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === "number" && !Number.isFinite(item)) throw new Error(`JSON に書けない数（${item}）`);
    if (item === undefined || typeof item === "function" || typeof item === "symbol" || typeof item === "bigint") {
      throw new Error(`JSON に書けない値（${typeof item}）`);
    }
    return item;
  });
}

/** 配列を JSON Lines にする（1 要素 1 行、最後に改行。空なら ''） */
export function toJsonl(items: readonly unknown[]): string {
  if (!Array.isArray(items)) throw new Error("items は配列で渡す");
  return items.map((item) => strictJson(item) + "\n").join("");
}

/** JSON Lines を読む。空行は飛ばし、壊れた行は行番号（1 始まり）付きのエラーにする */
export function parseJsonl(text: string): unknown[] {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  if (text.startsWith("\ufeff")) text = text.slice(1);
  const items: unknown[] = [];
  text.split("\n").forEach((line, index) => {
    if (/^[ \t\r]*$/.test(line)) return;
    try {
      items.push(JSON.parse(line));
    } catch (error) {
      throw new Error(`${index + 1} 行目の JSON が読めない: ${(error as Error).message}`, { cause: error });
    }
  });
  return items;
}

// ---- クエリ文字列 ----

/** 英数字と - _ . ~ 以外を UTF-8 でパーセントエンコードする（encodeURIComponent が残す ! ' ( ) * も） */
function quote(text: string): string {
  return encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** オブジェクトを 'a=1&b=x%20y' の形にする。配列は同じキーを繰り返し、null と undefined は飛ばす */
export function toQueryString(params: Readonly<Record<string, unknown>>): string {
  if (!isPlainObject(params)) throw new Error("params はオブジェクトで渡す");
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    const values = Array.isArray(value) ? (value as unknown[]) : [value];
    for (const item of values) {
      if (item === null || item === undefined) continue;
      if (Array.isArray(item) || isPlainObject(item)) throw new Error("クエリの値に入れ子の配列やオブジェクトは使えない");
      pairs.push(`${quote(key)}=${quote(toText(item))}`);
    }
  }
  return pairs.join("&");
}

/** '+' を空白にし、%XX を UTF-8 として戻す。壊れた % はそのまま、読めないバイトは U+FFFD */
function unquote(text: string): string {
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  return text.replaceAll("+", " ").replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    const bytes = new Uint8Array(run.length / 3);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16);
    return decoder.decode(bytes);
  });
}

/** クエリ文字列をオブジェクトにする。同じキーが 2 回以上なら配列、'=' の無いキーは '' */
export function parseQueryString(text: string): Record<string, string | string[]> {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  const body = text.startsWith("?") ? text.slice(1) : text;
  const result = new Map<string, string | string[]>();
  for (const part of body.split("&")) {
    if (part === "") continue;
    const eq = part.indexOf("=");
    const key = unquote(eq < 0 ? part : part.slice(0, eq));
    const value = eq < 0 ? "" : unquote(part.slice(eq + 1));
    const current = result.get(key);
    if (current === undefined) result.set(key, value);
    else if (Array.isArray(current)) current.push(value);
    else result.set(key, [current, value]);
  }
  return Object.fromEntries(result);
}

// ---- base64url ----

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 文字列（UTF-8）か Uint8Array を base64url（末尾の '=' なし）にする */
export function base64urlEncode(data: string | Uint8Array): string {
  let bytes: Uint8Array;
  if (typeof data === "string") {
    if (LONE_SURROGATE.test(data)) throw new Error("UTF-8 にできない文字（対になっていないサロゲート）がある");
    bytes = new TextEncoder().encode(data);
  } else if (data instanceof Uint8Array) {
    bytes = data;
  } else {
    throw new Error("data は文字列か Uint8Array で渡す");
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += ALPHABET[b0 >> 2]! + ALPHABET[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)]!;
    if (b1 !== undefined) out += ALPHABET[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)]!;
    if (b2 !== undefined) out += ALPHABET[b2 & 0x3f]!;
  }
  return out;
}

/** base64url（パディングはあってもなくてもよい）を UTF-8 の文字列に戻す */
export function base64urlDecode(text: string): string {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  const body = text.replace(/=+$/, "");
  const padding = text.length - body.length;
  if (padding > 0 && (padding > 2 || text.length % 4 !== 0)) throw new Error("パディング '=' の数が合わない");
  if (!/^[A-Za-z0-9_-]*$/.test(body)) throw new Error("base64url に使えない文字がある");
  if (body.length % 4 === 1) throw new Error("base64url の長さが合わない");
  const bytes = new Uint8Array(Math.floor((body.length * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let j = 0;
  for (const char of body) {
    buffer = ((buffer << 6) | ALPHABET.indexOf(char)) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[j++] = (buffer >> bits) & 0xff;
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    throw new Error("戻したバイト列が UTF-8 ではない", { cause: error });
  }
}

// ---- ファイル名 ----

// \ / : * ? " < > | と制御文字（C0・DEL・C1）
const FORBIDDEN = /[\\/:*?"<>|\x00-\x1f\x7f-\x9f]/;
// 前後から除く文字（\s と同じ空白と '.'）
const EDGE = new Set(" \t\n\v\f\r\u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff.");
for (let c = 0x2000; c <= 0x200a; c++) EDGE.add(String.fromCharCode(c));
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function stripEdges(text: string, left = true): string {
  let start = 0;
  let end = text.length;
  while (left && start < end && EDGE.has(text[start]!)) start++;
  while (end > start && EDGE.has(text[end - 1]!)) end--;
  return text.slice(start, end);
}

/** 1 文字（コードポイント）の UTF-8 のバイト数（対になっていないサロゲートは 3） */
function utf8Len(char: string): number {
  const code = char.codePointAt(0)!;
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

const byteLength = (text: string): number => {
  let total = 0;
  for (const char of text) total += utf8Len(char);
  return total;
};

/** UTF-8 で limit バイト以下になるよう、文字の途中で切らずに前から取る */
function cut(text: string, limit: number): string {
  let total = 0;
  let out = "";
  for (const char of text) {
    total += utf8Len(char);
    if (total > limit) break;
    out += char;
  }
  return out;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type SafeFilenameOptions = {
  replacement?: string;
  maxBytes?: number;
};

/** どの OS でも使えるファイル名にする（禁止文字の置き換え・予約名の回避・バイト数での切り詰め） */
export function safeFilename(text: string, options: SafeFilenameOptions = {}): string {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  const replacement = options.replacement ?? "_";
  const maxBytes = options.maxBytes ?? 255;
  if (typeof replacement !== "string" || FORBIDDEN.test(replacement)) {
    throw new Error("replacement にファイル名に使えない文字が入っている");
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 1) throw new Error("maxBytes は 1 以上の整数で渡す");
  let name = text.replace(new RegExp(FORBIDDEN.source, "g"), () => replacement);
  if (replacement !== "") name = name.replace(new RegExp(`(?:${escapeRegExp(replacement)}){2,}`, "g"), () => replacement);
  name = stripEdges(name) || "untitled";
  if (byteLength(name) > maxBytes) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 ? name.slice(dot) : "";
    const extBytes = byteLength(ext);
    const body = ext !== "" && extBytes < maxBytes ? stripEdges(cut(name.slice(0, dot), maxBytes - extBytes), false) : "";
    name = body !== "" ? body + ext : stripEdges(cut(name, maxBytes), false);
    name = name || cut("untitled", maxBytes);
  }
  // Windows の予約名（最初の '.' の前が予約名なら、そこに '_' を足す）
  const dot = name.indexOf(".");
  let stem = dot < 0 ? name : name.slice(0, dot);
  const rest = dot < 0 ? "" : name.slice(dot);
  if (RESERVED.test(stem)) {
    if (byteLength(name) + 1 > maxBytes) stem = stem.slice(0, -1);
    name = `${stem}_${rest}`;
  }
  return name;
}
