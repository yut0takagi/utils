// LLM の出力の取り出し・分割・トークンと費用の目安

// 空白は Python 側と同じ集合（\s と同じ文字）にそろえる
const WS = "\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff";
const TRIM_WS = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})([^\n]*)$/;
// 段落の区切り: 改行のあとに空行（空白だけの行を含む）が 1 つ以上
const PARAGRAPH_END = /\n(?:[ \t\r]*\n)+/g;
// 文末: 。！？!? の並び、または空白か改行が続く '.'
const SENTENCE_END = new RegExp(`[。！？!?]+|\\.(?=[${WS}])`, "g");

const strip = (text: string): string => text.replace(TRIM_WS, "");
const codePoints = (text: string): string[] => Array.from(text);
const cpLength = (text: string): number => {
  let n = 0;
  for (const _ of text) n++;
  return n;
};
const dropCr = (line: string): string => (line.endsWith("\r") ? line.slice(0, -1) : line);

/** 最初の ``` か ~~~ のコードブロックの中身。無ければ null */
function findFenceBlock(text: string): string | null {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_OPEN.exec(dropCr(lines[i]!));
    if (m === null) continue;
    const fence = m[1]!;
    if (fence[0] === "`" && m[2]!.includes("`")) continue; // ``` の後ろに ` があるものは 1 行のコード
    const mark = fence[0] === "`" ? "`" : "~";
    const closing = new RegExp(`^[ \\t]*${mark}{${fence.length},}[ \\t]*$`);
    const body: string[] = [];
    for (const inner of lines.slice(i + 1)) {
      if (closing.test(dropCr(inner))) break;
      body.push(inner);
    }
    return body.join("\n").replace(/[\r\n]+$/, "");
  }
  return null;
}

/** 最初の ``` か ~~~ のコードブロックの中身を返す。無ければ前後の空白を除いた全体 */
export function stripCodeFence(text: string): string {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  return findFenceBlock(text) ?? strip(text);
}

function tryJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** 最初の '{' か '[' から、文字列の中を飛ばして対応する閉じ括弧までの部分 */
function firstBalanced(text: string): string | null {
  const starts = [text.indexOf("{"), text.indexOf("[")].filter((i) => i >= 0);
  if (starts.length === 0) return null;
  const start = Math.min(...starts);
  const closers: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === "{" || c === "[") {
      closers.push(c === "{" ? "}" : "]");
    } else if (c === "}" || c === "]") {
      if (closers.length === 0 || closers[closers.length - 1] !== c) return null;
      closers.pop();
      if (closers.length === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** 全体 → 最初のコードブロック → 最初の括弧の対応、の順に JSON として読み、最初に読めたものを返す */
export function extractJson(text: string): unknown {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  for (const candidate of [() => text, () => findFenceBlock(text), () => firstBalanced(text)]) {
    const s = candidate();
    if (s === null) continue;
    const r = tryJson(s);
    if (r.ok) return r.value;
  }
  throw new Error("JSON を読み取れない");
}

function asInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${name} は整数で渡す: ${String(value)}`);
  return value;
}

/** 区切りの直後で分ける（区切りの文字は前の片に残す） */
function splitAfter(text: string, pattern: RegExp): string[] {
  const pieces: string[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    const end = m.index! + m[0].length;
    pieces.push(text.slice(last, end));
    last = end;
  }
  if (last < text.length) pieces.push(text.slice(last));
  return pieces;
}

/** level 0 は段落、1 は文末、2 は budget 文字ずつで切り、budget 以下の塊に詰める */
function splitLevel(text: string, level: number, budget: number): string[] {
  const whole = strip(text);
  if (whole === "") return [];
  if (cpLength(whole) <= budget) return [whole];
  if (level >= 2) {
    const cps = codePoints(whole);
    const parts: string[] = [];
    for (let i = 0; i < cps.length; i += budget) {
      const p = strip(cps.slice(i, i + budget).join(""));
      if (p !== "") parts.push(p);
    }
    return parts;
  }
  const out: string[] = [];
  let current = "";
  for (const piece of splitAfter(text, level === 0 ? PARAGRAPH_END : SENTENCE_END)) {
    if (cpLength(strip(current + piece)) <= budget) {
      current += piece;
      continue;
    }
    if (strip(current) !== "") out.push(strip(current));
    current = "";
    if (cpLength(strip(piece)) <= budget) current = piece;
    else out.push(...splitLevel(piece, level + 1, budget));
  }
  if (strip(current) !== "") out.push(strip(current));
  return out;
}

/** 長い文章を maxChars コードポイント以下の塊に分ける（段落 → 文末 → 文字数の順で切る） */
export function chunkText(text: string, options: { maxChars?: number; overlap?: number } = {}): string[] {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  const maxChars = asInt(options.maxChars ?? 1000, "maxChars");
  const overlap = asInt(options.overlap ?? 0, "overlap");
  if (maxChars < 1) throw new Error("maxChars は 1 以上");
  if (overlap < 0 || overlap >= maxChars) throw new Error("overlap は 0 以上 maxChars 未満");
  const bodies = splitLevel(text, 0, maxChars - overlap);
  if (overlap === 0) return bodies;
  const chunks: string[] = [];
  for (const body of bodies) {
    const prev = chunks[chunks.length - 1];
    chunks.push(prev === undefined ? body : strip(codePoints(prev).slice(-overlap).join("") + body));
  }
  return chunks;
}

/** トークン数の目安: ASCII の文字数 / 4 の切り上げ + ASCII 以外の文字数（コードポイント） */
export function estimateTokens(text: string): number {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.codePointAt(0)! < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4) + other;
}

/** 数値を 10 進の表記どおりに [整数, 小数の桁数] にする（0.3 → [3n, 1]） */
function scaled(value: number): [bigint, number] {
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value));
  if (m === null) throw new Error(`数値として読めない: ${String(value)}`);
  const frac = m[2] ?? "";
  const scale = frac.length - Number(m[3] ?? "0");
  const mantissa = BigInt(m[1]! + frac);
  return scale >= 0 ? [mantissa, scale] : [mantissa * 10n ** BigInt(-scale), 0];
}

function price(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${name} は 0 以上の数値で渡す: ${String(value)}`);
  }
  return value;
}

/** トークン数と 100 万トークンあたりの単価から費用（ドル）を出す。小数 6 桁に四捨五入 */
export function llmCostUsd(
  inputTokens: number,
  outputTokens: number,
  options: { inputPerMtok: number; outputPerMtok: number; cacheReadTokens?: number; cacheReadPerMtok?: number | null },
): number {
  if (typeof options !== "object" || options === null) throw new Error("単価を options で渡す");
  const counts = [
    asInt(inputTokens, "inputTokens"),
    asInt(outputTokens, "outputTokens"),
    asInt(options.cacheReadTokens ?? 0, "cacheReadTokens"),
  ];
  if (counts.some((c) => c < 0)) throw new Error("トークン数は 0 以上");
  const inputPrice = scaled(price(options.inputPerMtok, "inputPerMtok"));
  const cachePrice: [bigint, number] =
    options.cacheReadPerMtok === undefined || options.cacheReadPerMtok === null
      ? [inputPrice[0], inputPrice[1] + 1] // 入力の単価 × 0.1
      : scaled(price(options.cacheReadPerMtok, "cacheReadPerMtok"));
  const prices = [inputPrice, scaled(price(options.outputPerMtok, "outputPerMtok")), cachePrice];
  // 誤差の出ないよう整数で計算する: 合計 = total / 10^scale ドル / 100 万
  const scale = Math.max(...prices.map(([, s]) => s));
  let total = 0n;
  prices.forEach(([m, s], i) => {
    total += BigInt(counts[i]!) * m * 10n ** BigInt(scale - s);
  });
  const unit = 10n ** BigInt(scale);
  const micro = (2n * total + unit) / (2n * unit); // 100 万分の 1 ドル単位に四捨五入（値は 0 以上）
  return Number(micro) / 1e6;
}
