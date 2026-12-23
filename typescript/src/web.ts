// Slack の書式と署名・URL の組み立てとリダイレクト先の確認
import { toQueryString } from "./formats.js";
import { hmacSha256Hex } from "./runtime.js";

// 空白（\s と同じ）と制御文字
const SPACE_OR_CONTROL = /[\x00-\x20\x7f-\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;
const HTTP_URL = /^https?:\/\/[^/?#]+/i;

/** Slack に送る文字列の & < > を &amp; &lt; &gt; にする */
export function slackEscape(text: string): string {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** Slack のリンク <url|text> を作る（url は http か https だけ） */
export function slackLink(url: string, options: { text?: string | null } = {}): string {
  if (typeof url !== "string" || !HTTP_URL.test(url)) throw new Error("url は http:// か https:// で始まる URL で渡す");
  if (SPACE_OR_CONTROL.test(url)) throw new Error("url に空白や制御文字が入っている");
  // | < > は Slack の書式を壊すのでパーセントエンコードする
  const safeUrl = url.replaceAll("|", "%7C").replaceAll("<", "%3C").replaceAll(">", "%3E");
  const text = options.text ?? null;
  if (text === null || text === "") return `<${safeUrl}>`;
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  return `<${safeUrl}|${slackEscape(text).replaceAll("|", "｜")}>`;
}

// ---- Markdown → mrkdwn ----

const FENCE_OPEN = /^[ \t]*```[^`]*$/;
const FENCE_CLOSE = /^[ \t]*```[ \t]*$/;
const HEADING = /^#{1,6}[ \t]+([\s\S]*)$/;
const HEADING_CLOSE = /[ \t]+#+[ \t]*$/;
const LIST = /^([ \t]*)[-*+] /;
const LINK = /\[([^\]]*)\]\(([^() \t]+)\)/g;
const NB = "[^ \\t\\u3000]"; // 空白でない 1 文字
const EMPHASIS = new RegExp(
  "(?<![A-Za-z0-9])(?:" +
    `\\*\\*(?=${NB})([\\s\\S]+?)(?<=${NB})\\*\\*` +
    `|__(?=${NB})([\\s\\S]+?)(?<=${NB})__` +
    `|~~(?=${NB})([\\s\\S]+?)(?<=${NB})~~` +
    `|\\*(?=${NB})([\\s\\S]+?)(?<=${NB})\\*` +
    `|_(?=${NB})([\\s\\S]+?)(?<=${NB})_` +
    ")(?![A-Za-z0-9])",
  "g",
);
const CODE_MARK = /\ue000([0-9]+)\ue001/g;
const LINK_MARK = /\ue002([0-9]+)\ue003/g;

/** 太字・斜体・取り消し線を mrkdwn にする。太字の中の太字の印は外す */
function emphasis(text: string, inBold: boolean): string {
  return text.replace(
    EMPHASIS,
    (_m, b1: string | undefined, b2: string | undefined, strike: string | undefined, i1: string | undefined, i2: string | undefined) => {
      const bold = b1 ?? b2;
      if (bold !== undefined) {
        const inner = emphasis(bold, true);
        return inBold ? inner : `*${inner}*`;
      }
      if (strike !== undefined) return `~${emphasis(strike, inBold)}~`;
      return `_${emphasis((i1 ?? i2)!, inBold)}_`;
    },
  );
}

/** インラインコード（同じ数の ` で閉じた範囲）を目印に置き換える */
function protectCode(text: string, codes: string[]): string {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    if (text[i] !== "`") {
      let j = text.indexOf("`", i);
      if (j < 0) j = n;
      out += text.slice(i, j);
      i = j;
      continue;
    }
    let runEnd = i;
    while (runEnd < n && text[runEnd] === "`") runEnd++;
    const size = runEnd - i;
    let close = -1;
    let k = runEnd;
    while (k < n) {
      const start = text.indexOf("`", k);
      if (start < 0) break;
      let end = start;
      while (end < n && text[end] === "`") end++;
      if (end - start === size) {
        close = end;
        break;
      }
      k = end;
    }
    if (close < 0) {
      out += text.slice(i, runEnd);
      i = runEnd;
    } else {
      codes.push(text.slice(i, close));
      out += `\ue000${codes.length - 1}\ue001`;
      i = close;
    }
  }
  return out;
}

function inline(text: string, inBold: boolean): string {
  const codes: string[] = [];
  const links: string[] = [];
  let s = protectCode(text, codes);
  s = s.replace(LINK, (_m, rawLabel: string, rawUrl: string) => {
    const label = emphasis(slackEscape(rawLabel), inBold).replaceAll("|", "｜");
    const url = slackEscape(rawUrl).replaceAll("|", "%7C");
    links.push(label !== "" ? `<${url}|${label}>` : `<${url}>`);
    return `\ue002${links.length - 1}\ue003`;
  });
  s = emphasis(slackEscape(s), inBold);
  s = s.replace(LINK_MARK, (_m, index: string) => links[Number(index)]!);
  return s.replace(CODE_MARK, (_m, index: string) => codes[Number(index)]!);
}

function convertLine(line: string): string {
  const heading = HEADING.exec(line);
  if (heading) {
    const content = heading[1]!.replace(HEADING_CLOSE, "").replace(/[ \t]+$/, "");
    if (content !== "") return `*${inline(content, true)}*`;
  }
  const bullet = LIST.exec(line);
  if (bullet) return `${bullet[1]!}• ${inline(line.slice(bullet[0].length), false)}`;
  return inline(line, false);
}

/** Markdown を Slack の mrkdwn にする（コードの中は変えず、コードの外の & < > はエスケープ） */
export function markdownToSlack(text: string): string {
  if (typeof text !== "string") throw new Error("text は文字列で渡す");
  const out: string[] = [];
  let inFence = false;
  for (const raw of text.split("\n")) {
    const cr = raw.endsWith("\r") ? "\r" : "";
    const line = cr ? raw.slice(0, -1) : raw;
    if (inFence) {
      inFence = !FENCE_CLOSE.test(line);
      out.push(raw);
    } else if (FENCE_OPEN.test(line)) {
      inFence = true;
      out.push(raw);
    } else {
      out.push(convertLine(line) + cr);
    }
  }
  return out.join("\n");
}

// ---- 署名 ----

/** expected の長さだけ回して比べる（actual の長さや中身で時間が変わらない） */
function same(expected: string, actual: string): boolean {
  let diff = expected.length ^ actual.length;
  for (let i = 0; i < expected.length; i++) {
    const other = i < actual.length ? actual.charCodeAt(i) : 0;
    diff |= expected.charCodeAt(i) ^ other;
  }
  return diff === 0;
}

const concatBytes = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

export type VerifySlackSignatureOptions = {
  /** 今の時刻（エポック秒）。省くと現在時刻 */
  now?: number | null;
  /** 許す時刻のずれ（秒） */
  tolerance?: number;
};

/** Slack からのリクエストの署名（v0）と時刻を確かめる */
export function verifySlackSignature(
  signingSecret: string,
  timestamp: string | number,
  body: string | Uint8Array,
  signature: string | null | undefined,
  options: VerifySlackSignatureOptions = {},
): boolean {
  if (typeof signingSecret !== "string" || signingSecret === "") throw new Error("signingSecret は空でない文字列で渡す");
  if (typeof body !== "string" && !(body instanceof Uint8Array)) throw new Error("body は文字列か Uint8Array で渡す");
  const tolerance = options.tolerance ?? 300;
  if (typeof tolerance !== "number" || !(tolerance >= 0)) throw new Error("tolerance は 0 以上の数で渡す");
  const now = options.now ?? Date.now() / 1000;
  if (typeof now !== "number" || !Number.isFinite(now)) throw new Error("now はエポック秒の有限の数で渡す");
  let stamp: string;
  if (typeof timestamp === "number" && Number.isInteger(timestamp)) stamp = String(timestamp);
  else if (typeof timestamp === "string") stamp = timestamp;
  else return false;
  if (!/^[0-9]+$/.test(stamp) || typeof signature !== "string") return false;
  if (Math.abs(now - Number(stamp)) > tolerance) return false;
  const message =
    typeof body === "string"
      ? `v0:${stamp}:${body}`
      : concatBytes(new TextEncoder().encode(`v0:${stamp}:`), body);
  return same(`v0=${hmacSha256Hex(signingSecret, message)}`, signature);
}

// ---- URL ----

/** 英数字と - _ . ~ 以外をパーセントエンコードする */
const quote = (text: string): string =>
  encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function pathSegment(value: unknown): string {
  if (typeof value === "string") return quote(value);
  if (typeof value === "number") return quote(String(value));
  throw new Error(`path の要素は文字列か数で渡す（${String(value)}）`);
}

export type BuildUrlOptions = {
  path?: string | readonly (string | number)[] | null;
  query?: Readonly<Record<string, unknown>> | null;
};

/** ベース URL にパス（'/' をちょうど 1 つ挟む）とクエリをつなぐ */
export function buildUrl(base: string, options: BuildUrlOptions = {}): string {
  if (typeof base !== "string" || base === "") throw new Error("base は空でない文字列で渡す");
  const hashAt = base.indexOf("#");
  const head = hashAt < 0 ? base : base.slice(0, hashAt);
  const fragment = hashAt < 0 ? "" : base.slice(hashAt);
  const q = head.indexOf("?");
  let prefix = q < 0 ? head : head.slice(0, q);
  let search = q < 0 ? "" : head.slice(q);
  const path = options.path ?? null;
  if (path !== null) {
    let joined: string;
    if (typeof path === "string") joined = path;
    else if (Array.isArray(path)) joined = path.map(pathSegment).join("/");
    else throw new Error("path は文字列か、文字列の配列で渡す");
    prefix = `${prefix.replace(/\/+$/, "")}/${joined.replace(/^\/+/, "")}`;
  }
  const query = options.query ?? null;
  if (query !== null) {
    const qs = toQueryString(query);
    if (qs !== "") {
      if (search === "") search = `?${qs}`;
      else if (search.endsWith("?") || search.endsWith("&")) search += qs;
      else search += `&${qs}`;
    }
  }
  return prefix + search + fragment;
}

/** リダイレクト先が自サイトの相対パスか、allowedHosts のホストへの http(s) の URL なら true */
export function isSafeRedirect(url: unknown, options: { allowedHosts?: readonly string[] | null } = {}): boolean {
  const allowed = options.allowedHosts ?? [];
  if (!Array.isArray(allowed) || !allowed.every((h) => typeof h === "string")) {
    throw new Error("allowedHosts は文字列の配列で渡す");
  }
  if (typeof url !== "string" || url === "" || url.includes("\\") || SPACE_OR_CONTROL.test(url)) return false;
  if (url.startsWith("/")) return !url.startsWith("//");
  if (!HTTP_URL.test(url)) return false;
  const authority = url.slice(url.indexOf("//") + 2).split(/[/?#]/, 1)[0]!;
  let host = authority.slice(authority.lastIndexOf("@") + 1);
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    host = end > 0 ? host.slice(0, end + 1) : "";
  } else {
    const colon = host.indexOf(":");
    if (colon >= 0) host = host.slice(0, colon);
  }
  host = host.toLowerCase();
  return host !== "" && allowed.some((h) => h.toLowerCase() === host);
}
