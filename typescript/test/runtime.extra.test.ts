// runtime の TypeScript だけのテスト（長い入力・Uint8Array・HMAC・リトライ）
import { describe, expect, it } from "vitest";
import { backoffDelays, hmacSha256Hex, retry, sha256Hex } from "../src/runtime.js";

const bytes = (byte: number, length: number): Uint8Array => new Uint8Array(length).fill(byte);
const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("sha256Hex", () => {
  it("'a' を 100 万個（NIST FIPS 180-4 の例）", () => {
    expect(sha256Hex("a".repeat(1_000_000))).toBe("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  });

  it("Uint8Array は文字列の UTF-8 と同じ結果", () => {
    expect(sha256Hex(ascii("abc"))).toBe(sha256Hex("abc"));
    expect(sha256Hex(new TextEncoder().encode("日本語"))).toBe(sha256Hex("日本語"));
  });

  it("ブロックの境目（55・56・63・64・65 バイト）", () => {
    // 期待値は Python の hashlib.sha256 で計算した値
    const expected: Record<number, string> = {
      55: "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318",
      56: "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a",
      63: "7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34",
      64: "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb",
      65: "635361c48bb9eab14198e76ea8ab7f1a41685d6ad62aa9146d301d4f17eb0ae0",
    };
    for (const [length, hex] of Object.entries(expected)) expect(sha256Hex("a".repeat(Number(length)))).toBe(hex);
  });
});

describe("hmacSha256Hex（RFC 4231 の Test Case 1〜7）", () => {
  const cases: [Uint8Array, Uint8Array, string][] = [
    [bytes(0x0b, 20), ascii("Hi There"), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"],
    [ascii("Jefe"), ascii("what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
    [bytes(0xaa, 20), bytes(0xdd, 50), "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe"],
    [
      Uint8Array.from({ length: 25 }, (_, i) => i + 1),
      bytes(0xcd, 50),
      "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b",
    ],
    // Test Case 5 は先頭 128 ビットだけが示されている
    [bytes(0x0c, 20), ascii("Test With Truncation"), "a3b6167473100ee06e0c796c2955552b"],
    [
      bytes(0xaa, 131),
      ascii("Test Using Larger Than Block-Size Key - Hash Key First"),
      "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
    ],
    [
      bytes(0xaa, 131),
      ascii(
        "This is a test using a larger than block-size key and a larger than block-size data." +
          " The key needs to be hashed before being used by the HMAC algorithm.",
      ),
      "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2",
    ],
  ];
  cases.forEach(([key, data, expected], i) => {
    it(`Test Case ${i + 1}`, () => {
      expect(hmacSha256Hex(key, data).startsWith(expected)).toBe(true);
    });
  });

  it("文字列は UTF-8 にしてから使う", () => {
    expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(cases[1]![2]);
    expect(hmacSha256Hex("鍵", "本文")).toBe(hmacSha256Hex(new TextEncoder().encode("鍵"), new TextEncoder().encode("本文")));
  });

  it("対になっていないサロゲートや文字列でない値はエラー", () => {
    expect(() => hmacSha256Hex("\ud800", "x")).toThrow();
    expect(() => hmacSha256Hex("k", "\udc00")).toThrow();
    expect(() => hmacSha256Hex(1 as unknown as string, "x")).toThrow();
  });
});

class Boom extends Error {}

/** 指定した回数だけ失敗してから値を返す（同期で投げる・Promise で失敗するを交互に） */
function flaky(failures: number, errors: unknown[] = Array.from({ length: failures }, (_, i) => new Boom(`失敗 ${i}`))) {
  const state = {
    calls: 0,
    errors,
    fn: (): string | Promise<string> => {
      state.calls += 1;
      if (state.calls <= failures) {
        const error = errors[state.calls - 1];
        if (state.calls % 2 === 0) return Promise.reject(error);
        throw error;
      }
      return state.calls % 2 === 0 ? Promise.resolve("ok") : "ok";
    },
  };
  return state;
}

describe("retry", () => {
  it("最初に成功すれば待たない", async () => {
    const sleeps: number[] = [];
    const f = flaky(0);
    await expect(retry(f.fn, { sleep: (s) => sleeps.push(s) })).resolves.toBe("ok");
    expect(f.calls).toBe(1);
    expect(sleeps).toStrictEqual([]);
  });

  it("失敗のたびに backoffDelays の順に待つ", async () => {
    const sleeps: number[] = [];
    const f = flaky(2);
    await expect(retry(f.fn, { attempts: 3, sleep: (s) => sleeps.push(s) })).resolves.toBe("ok");
    expect(f.calls).toBe(3);
    expect(sleeps).toStrictEqual([1, 2]);
  });

  it("最後のエラーをそのまま投げる", async () => {
    const sleeps: number[] = [];
    const f = flaky(3);
    const error = await retry(f.fn, { attempts: 3, base: 0.5, factor: 3, sleep: (s) => sleeps.push(s) }).catch((e: unknown) => e);
    expect(error).toBe(f.errors[2]);
    expect(f.calls).toBe(3);
    expect(sleeps).toStrictEqual([0.5, 1.5]);
  });

  it("maxDelay で待ち時間を抑える", async () => {
    const sleeps: number[] = [];
    await retry(flaky(4).fn, { attempts: 5, base: 1, factor: 10, maxDelay: 5, sleep: (s) => sleeps.push(s) });
    expect(sleeps).toStrictEqual([1, 5, 5, 5]);
  });

  it("retryIf が false ならすぐ投げ直す", async () => {
    const sleeps: number[] = [];
    const stop = new TypeError("やり直さない");
    const f = flaky(2, [stop, new Boom("ここまで来ない")]);
    const error = await retry(f.fn, { retryIf: (e) => !(e instanceof TypeError), sleep: (s) => sleeps.push(s) }).catch(
      (e: unknown) => e,
    );
    expect(error).toBe(stop);
    expect(f.calls).toBe(1);
    expect(sleeps).toStrictEqual([]);
  });

  it("retryIf が true なら続ける", async () => {
    const seen: unknown[] = [];
    const f = flaky(2);
    await expect(retry(f.fn, { retryIf: (e) => (seen.push(e), true), sleep: () => undefined })).resolves.toBe("ok");
    expect(seen).toStrictEqual(f.errors);
  });

  it("sleep が Promise を返せば待ち終わるまで次を呼ばない", async () => {
    const log: string[] = [];
    const f = flaky(1);
    const fn = () => {
      log.push("call");
      return f.fn();
    };
    const sleep = async (s: number) => {
      log.push(`sleep ${s}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push("woke");
    };
    await retry(fn, { sleep });
    expect(log).toStrictEqual(["call", "sleep 1", "woke", "call"]);
  });

  it("attempts が 1 なら待たずに投げる", async () => {
    const sleeps: number[] = [];
    await expect(retry(flaky(1).fn, { attempts: 1, sleep: (s) => sleeps.push(s) })).rejects.toBeInstanceOf(Boom);
    expect(sleeps).toStrictEqual([]);
  });

  it.each([0, -1, 1.5])("attempts が %s ならエラーで、fn を呼ばない", async (attempts) => {
    const f = flaky(0);
    await expect(retry(f.fn, { attempts })).rejects.toThrow();
    expect(f.calls).toBe(0);
  });

  it("sleep を渡さなければ実際に待つ（秒）", async () => {
    const started = Date.now();
    await expect(retry(flaky(1).fn, { base: 0.02 })).resolves.toBe("ok");
    expect(Date.now() - started).toBeGreaterThanOrEqual(15);
  });
});

describe("backoffDelays", () => {
  it("大きくなりすぎても maxDelay で止まる", () => {
    expect(backoffDelays(3, { base: 1, factor: 1e308, maxDelay: 60 })).toStrictEqual([1, 60, 60]);
  });
});
