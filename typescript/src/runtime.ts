// ハッシュ・待ち時間の計算・リトライ

/** 対になっていないサロゲートがあるか（TextEncoder は黙って U+FFFD にするので先に確かめる） */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** 文字列は UTF-8 のバイト列にし、Uint8Array はそのまま使う */
function toBytes(value: string | Uint8Array, name: string): Uint8Array {
  if (typeof value === "string") {
    if (LONE_SURROGATE.test(value)) throw new Error(`${name} に UTF-8 にできない文字（対になっていないサロゲート）がある`);
    return new TextEncoder().encode(value);
  }
  if (value instanceof Uint8Array) return value;
  throw new Error(`${name} は文字列か Uint8Array で渡す`);
}

// FIPS 180-4 の定数（素数の立方根・平方根の小数部）
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** SHA-256 の生のダイジェスト（32 バイト） */
function sha256Bytes(data: Uint8Array): Uint8Array {
  const length = data.length;
  // 0x80 と 8 バイトの長さが入るよう、64 バイトの倍数にのばす
  const total = Math.ceil((length + 9) / 64) * 64;
  const block = new Uint8Array(total);
  block.set(data);
  block[length] = 0x80;
  const view = new DataView(block.buffer);
  // 長さはビット数を 64 ビットのビッグエンディアンで（上位・下位の 32 ビットに分けて書く）
  view.setUint32(total - 8, Math.floor(length / 0x20000000));
  view.setUint32(total - 4, (length * 8) >>> 0);

  const h = Uint32Array.from(H0);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < total; offset += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(offset + t * 4);
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15]!;
      const b = w[t - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[t] = w[t - 16]! + s0 + w[t - 7]! + s1;
    }
    let a = h[0]!, b = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, hh = h[7]!;
    for (let t = 0; t < 64; t++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + K[t]! + w[t]!) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    // Uint32Array への代入で 2^32 の剰余になる
    h[0] = h[0]! + a;
    h[1] = h[1]! + b;
    h[2] = h[2]! + c;
    h[3] = h[3]! + d;
    h[4] = h[4]! + e;
    h[5] = h[5]! + f;
    h[6] = h[6]! + g;
    h[7] = h[7]! + hh;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i]!);
  return out;
}

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** 文字列（UTF-8）か Uint8Array の SHA-256 を 16 進の小文字で返す */
export function sha256Hex(text: string | Uint8Array): string {
  return toHex(sha256Bytes(toBytes(text, "text")));
}

/** HMAC-SHA256 を 16 進の小文字で返す（文字列は UTF-8 にしてから使う）。カタログ外の補助 */
export function hmacSha256Hex(key: string | Uint8Array, message: string | Uint8Array): string {
  const blockSize = 64;
  let keyBytes = toBytes(key, "key");
  const messageBytes = toBytes(message, "message");
  if (keyBytes.length > blockSize) keyBytes = sha256Bytes(keyBytes);
  const inner = new Uint8Array(blockSize + messageBytes.length);
  const outer = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i++) {
    const k = keyBytes[i] ?? 0;
    inner[i] = k ^ 0x36;
    outer[i] = k ^ 0x5c;
  }
  inner.set(messageBytes, blockSize);
  outer.set(sha256Bytes(inner), blockSize);
  return toHex(sha256Bytes(outer));
}

function checkNonNegative(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${name} は 0 以上の有限の数で渡す（${String(value)} が来た）`);
  }
  return value;
}

function checkCount(value: unknown, name: string, minimum: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) {
    throw new Error(`${name} は ${minimum} 以上の整数で渡す（${String(value)} が来た）`);
  }
  return value;
}

export type BackoffOptions = {
  base?: number;
  factor?: number;
  maxDelay?: number | null;
};

/** リトライの待ち時間（秒）を base × factor^i の順に attempts 個返す。maxDelay を超える値は maxDelay にする */
export function backoffDelays(attempts: number, options: BackoffOptions = {}): number[] {
  const count = checkCount(attempts, "attempts", 0);
  const base = checkNonNegative(options.base ?? 1, "base");
  const factor = checkNonNegative(options.factor ?? 2, "factor");
  const cap = options.maxDelay == null ? null : checkNonNegative(options.maxDelay, "maxDelay");
  const delays: number[] = [];
  // factor^i は掛け算を重ねて作る（言語ごとの pow の誤差の違いを避ける）
  let power = 1;
  for (let i = 0; i < count; i++) {
    const delay = base * power;
    delays.push(cap !== null && delay > cap ? cap : delay);
    power *= factor;
  }
  return delays;
}

export type RetryOptions = BackoffOptions & {
  attempts?: number;
  /** false を返したらすぐ投げ直す */
  retryIf?: ((error: unknown) => boolean) | null;
  /** 待ち方の差し替え（秒を受け取る。テスト用） */
  sleep?: ((seconds: number) => unknown) | null;
};

const defaultSleep = (seconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, seconds * 1000);
  });

/** fn を最大 attempts 回呼び、失敗のたびに backoffDelays の順に待つ。最後の失敗はそのまま投げる */
export async function retry<T>(fn: () => T | Promise<T>, options: RetryOptions = {}): Promise<T> {
  if (typeof fn !== "function") throw new Error("fn は関数で渡す");
  const count = checkCount(options.attempts ?? 3, "attempts", 1);
  const delays = backoffDelays(count - 1, { base: options.base, factor: options.factor, maxDelay: options.maxDelay });
  const sleep = options.sleep ?? defaultSleep;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (options.retryIf && !options.retryIf(error)) throw error;
      if (i >= count - 1) throw error;
      await sleep(delays[i]!);
    }
  }
}
