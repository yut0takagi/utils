// text の、共通テストケースに書きにくいものを TypeScript だけで確かめる
// トークンの形をした文字列は、GitHub の秘密情報の検査に止められないよう、すべて連結で作る
import { describe, expect, it } from "vitest";
import { mask, redactSecrets, slugify, stripHtml, toCamelCase, toSnakeCase, truncate } from "../src/text.js";

const PEM_BEGIN = "-----BEGIN " + "RSA PRIV" + "ATE KEY-----";
const PEM_END = "-----END " + "RSA PRIV" + "ATE KEY-----";

const TOKENS: Record<string, string> = {
  slack_bot: "xo" + "xb-" + "1234567890" + "-" + "1234567890123" + "-" + "a".repeat(24),
  slack_user: "xo" + "xp-" + "1234567890" + "-" + "9".repeat(13) + "-" + "b".repeat(32),
  slack_app: "xa" + "pp-1-" + "A".repeat(11) + "-" + "1".repeat(13) + "-" + "f".repeat(64),
  slack_webhook:
    "https://hooks." + "slack.com/services/" + "T" + "0".repeat(8) + "/B" + "0".repeat(8) + "/" + "x".repeat(24),
  openai: "s" + "k-" + "a".repeat(48),
  openai_project: "s" + "k-proj-" + "a1B2".repeat(20),
  anthropic: "s" + "k-ant-api03-" + "b".repeat(90) + "AA",
  github_ghp: "gh" + "p_" + "a".repeat(36),
  github_gho: "gh" + "o_" + "b".repeat(36),
  github_ghu: "gh" + "u_" + "c".repeat(36),
  github_ghs: "gh" + "s_" + "d".repeat(36),
  github_ghr: "gh" + "r_" + "e".repeat(36),
  github_pat: "github" + "_pat_" + "11" + "A".repeat(20) + "_" + "b".repeat(59),
  google: "AI" + "za" + "S".repeat(35),
  aws_akia: "AK" + "IA" + "A".repeat(16),
  aws_asia: "AS" + "IA" + "B".repeat(16),
  jwt: "ey" + "JhbGciOiJIUzI1NiJ9" + "." + "ey" + "JzdWIiOiIxMjMifQ" + "." + "c2lnbmF0dXJl",
  pem: PEM_BEGIN + "\n" + "MIIB" + "x".repeat(60) + "\n" + "y".repeat(64) + "\n" + PEM_END,
};

describe("redactSecrets", () => {
  it.each(Object.keys(TOKENS).sort())("%s を伏せる", (name) => {
    const token = TOKENS[name] as string;
    expect(redactSecrets(token)).toBe("[REDACTED]");
    expect(redactSecrets(`value=${token} です`)).toBe("value=[REDACTED] です");
    expect(redactSecrets(`キーは${token}です`)).toBe("キーは[REDACTED]です");
    expect(redactSecrets(`(${token})`, { replacement: "<secret>" })).toBe("(<secret>)");
  });

  it("Bearer の値と、1 つの文の中の複数のトークンを伏せる", () => {
    const text = "Authorization: Bearer " + TOKENS.jwt + "\n" + TOKENS.openai + " と " + TOKENS.aws_akia;
    expect(redactSecrets(text)).toBe("Authorization: Bearer [REDACTED]\n[REDACTED] と [REDACTED]");
  });

  it("PEM のブロックと、終わりの無い PEM を伏せる", () => {
    expect(redactSecrets("before\n" + TOKENS.pem + "\nafter")).toBe("before\n[REDACTED]\nafter");
    expect(redactSecrets("x " + PEM_BEGIN + "\nMIIB" + "z".repeat(40))).toBe("x [REDACTED]");
  });

  it("似ているだけのものは伏せない", () => {
    const short = "s" + "k-" + "a".repeat(10);
    const insideWord = "ma" + "sk-" + "a".repeat(30);
    const glued = "x" + "gh" + "p_" + "a".repeat(36);
    for (const text of [short, insideWord, glued, "AK" + "IA" + "abc", "eyJ だけ"]) {
      expect(redactSecrets(text)).toBe(text);
    }
  });
});

describe("コードポイント単位の処理", () => {
  it("truncate と mask はサロゲートペアを 1 文字として数える", () => {
    expect(truncate("abcdef", 3, { ellipsis: "😀" })).toBe("ab😀");
    expect(truncate("😀😀😀", 2, { ellipsis: "" })).toBe("😀😀");
    expect(mask("abcdef", { char: "🔒" })).toBe("🔒🔒cdef");
    expect(() => truncate("abc", 1.5)).toThrow();
    expect(() => mask("abc", { keepLast: Number.NaN })).toThrow();
  });

  it("BMP の外の文字でも slug と単語の切り方が崩れない", () => {
    expect(slugify("\u{1d407}\u{1d41e}\u{1d425}\u{1d425}\u{1d428} World")).toBe("hello-world");
    expect(toSnakeCase("a😀b")).toBe("a_b");
    expect(toCamelCase("émile_zola")).toBe("émileZola");
  });
});

describe("stripHtml", () => {
  it("閉じていない script・コメントは最後まで除く", () => {
    expect(stripHtml("a<script>alert(1)")).toBe("a");
    expect(stripHtml("a<!-- b <p>c</p>")).toBe("a");
    expect(stripHtml('<p class="x">a</p><P>b</P>')).toBe("a\nb");
  });
});
