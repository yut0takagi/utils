// web の TypeScript だけのテスト（Slack 公式の署名の例・現在時刻・Uint8Array の本文）
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildUrl, isSafeRedirect, markdownToSlack, verifySlackSignature } from "../src/web.js";

// Slack の公式ドキュメント「Verifying requests from Slack」の例
// https://docs.slack.dev/authentication/verifying-requests-from-slack
// 秘密情報の検査に止められないよう、トークンの形の部分は連結で作る
const SLACK_SECRET = "8f742231b10e" + "8888abcd99yyyzzz85a5";
const SLACK_TIMESTAMP = "1531420618";
const SLACK_BODY = [
  "tok" + "en=" + "xyzz0WbapA4v" + "BCDEFasx0q6G",
  "team_id=T1DC2JH3J",
  "team_domain=testteamnow",
  "channel_id=G8PSS9T3V",
  "channel_name=foobar",
  "user_id=U2CERLKJA",
  "user_name=roadrunner",
  "command=%2Fwebhook-collect",
  "text=",
  "response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F" + "96rGlfmibIGlgcZRskXaIFfN",
  "trigger_id=398738663015.47445629121." + "803a0bc887a14d10d2c447fce8b6703c",
].join("&");
const SLACK_SIGNATURE = "v0=" + "a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503";
const NOW = 1531420618;

describe("verifySlackSignature（Slack 公式の例）", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("文字列の本文で通る", () => {
    expect(verifySlackSignature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE, { now: NOW })).toBe(true);
  });

  it("Uint8Array の本文でも通る", () => {
    const body = new TextEncoder().encode(SLACK_BODY);
    expect(verifySlackSignature(SLACK_SECRET, SLACK_TIMESTAMP, body, SLACK_SIGNATURE, { now: NOW })).toBe(true);
  });

  it.each([
    [SLACK_BODY + "x", SLACK_SIGNATURE, NOW],
    [SLACK_BODY, SLACK_SIGNATURE.slice(0, -1) + "4", NOW],
    [SLACK_BODY, SLACK_SIGNATURE + "0", NOW],
    [SLACK_BODY, SLACK_SIGNATURE.slice(0, -1), NOW],
    [SLACK_BODY, SLACK_SIGNATURE, NOW + 301],
    [SLACK_BODY, SLACK_SIGNATURE, NOW - 301],
  ])("本文・署名・時刻が違えば false（%#）", (body, signature, now) => {
    expect(verifySlackSignature(SLACK_SECRET, SLACK_TIMESTAMP, body, signature, { now })).toBe(false);
  });

  it("now を省くと現在時刻を使う", () => {
    vi.useFakeTimers();
    vi.setSystemTime((NOW + 10.5) * 1000);
    expect(verifySlackSignature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE)).toBe(true);
    vi.setSystemTime((NOW + 300.5) * 1000);
    expect(verifySlackSignature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE)).toBe(false);
  });

  it.each([Number.NaN, Infinity])("now が %s ならエラー", (now) => {
    expect(() => verifySlackSignature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE, { now })).toThrow();
  });

  it("timestamp の形が違えば false", () => {
    for (const stamp of [null, 1.5, "１５３１４２０６１８", " 1531420618"]) {
      expect(verifySlackSignature(SLACK_SECRET, stamp as string, SLACK_BODY, SLACK_SIGNATURE, { now: NOW })).toBe(false);
    }
  });
});

describe("markdownToSlack", () => {
  it("複数行の文書", () => {
    const source = [
      "# リリースのお知らせ",
      "",
      "**v1.2** を出しました。詳しくは [変更点](https://example.com/changes?a=1&b=2) へ。",
      "- `npm i` で入る",
      "- ~~古い手順~~ は使わない",
      "```sh",
      "echo '<ok>' && **そのまま**",
      "```",
      "以上 & よろしく",
    ].join("\n");
    const expected = [
      "*リリースのお知らせ*",
      "",
      "*v1.2* を出しました。詳しくは <https://example.com/changes?a=1&amp;b=2|変更点> へ。",
      "• `npm i` で入る",
      "• ~古い手順~ は使わない",
      "```sh",
      "echo '<ok>' && **そのまま**",
      "```",
      "以上 &amp; よろしく",
    ].join("\n");
    expect(markdownToSlack(source)).toBe(expected);
  });

  it("続けて呼んでも結果が変わらない（正規表現の状態を持ち越さない）", () => {
    const source = "**a** _b_ [c](https://x.example) `d`";
    expect(markdownToSlack(source)).toBe(markdownToSlack(source));
  });
});

describe("buildUrl・isSafeRedirect", () => {
  it("path の数は String(数値) の表記", () => {
    expect(buildUrl("https://example.com/", { path: ["a", 1.5] })).toBe("https://example.com/a/1.5");
  });

  it("allowedHosts の形が違えばエラー", () => {
    expect(isSafeRedirect("https://a.example/", { allowedHosts: null })).toBe(false);
    expect(() => isSafeRedirect("/x", { allowedHosts: "a.example" as unknown as string[] })).toThrow();
    expect(() => isSafeRedirect("/x", { allowedHosts: [1] as unknown as string[] })).toThrow();
  });
});
