// 配列と辞書の操作

/** key の指定: null（要素そのもの）・文字列（getPath の道筋）・関数 */
export type KeySpec<T> = null | string | ((item: T) => unknown);
export type PathSegment = string | number;
type Dict = Record<string, unknown>;

const isDict = (value: unknown): value is Dict => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

// "__proto__" のようなキーでもふつうのプロパティとして置く
const setOwn = (obj: Dict, key: string, value: unknown): void => {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
};

function asArray<T>(items: readonly T[], name = "items"): readonly T[] {
  if (!Array.isArray(items)) throw new Error(`${name} は配列で渡す`);
  return items;
}

function keyGetter<T>(key: KeySpec<T>): (item: T) => unknown {
  if (key === null) return (item) => item;
  if (typeof key === "string") return (item) => getPath(item, key);
  if (typeof key === "function") return key;
  throw new Error("key は null・文字列・関数のどれか");
}

/** 文字列をコードポイントの順で比べる（Python の文字列の比較と同じ順） */
function compareCodePoints(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.codePointAt(i)!;
    const y = b.codePointAt(i)!;
    if (x !== y) return x < y ? -1 : 1;
    if (x > 0xffff) i++;
  }
  return Math.sign(a.length - b.length);
}

/** 辞書のキーを並べ替えた JSON の文字列（比べる・キーにするため） */
function canonical(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") {
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === "function") return canonical(toJSON.call(value));
    const obj = value as Dict;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined && typeof obj[k] !== "function" && typeof obj[k] !== "symbol")
      .sort(compareCodePoints);
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`;
  }
  throw new Error(`JSON にできない値: ${typeof value}`);
}

const groupKey = (value: unknown): string => (typeof value === "string" ? value : canonical(value));

/** 配列を size 個ずつに分ける（最後は余り） */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const list = asArray(items);
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) {
    throw new Error(`size は 1 以上の整数: ${String(size)}`);
  }
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** key で重複を除く（最初に出たものを残す）。比べるのは JSON にした文字列 */
export function uniqBy<T>(items: readonly T[], key: KeySpec<T>): T[] {
  const get = keyGetter(key);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of asArray(items)) {
    const k = canonical(get(item));
    if (!seen.has(k)) {
      seen.add(k);
      out.push(item);
    }
  }
  return out;
}

/**
 * キーの文字列ごとに要素をまとめる（最初に出た順）。
 * JavaScript のオブジェクトは '1' のような整数のキーを先に並べるので、その分だけ順が変わる
 */
export function groupBy<T>(items: readonly T[], key: KeySpec<T>): Record<string, T[]> {
  const get = keyGetter(key);
  const out: Record<string, T[]> = {};
  for (const item of asArray(items)) {
    const k = groupKey(get(item));
    if (Object.hasOwn(out, k)) out[k]!.push(item);
    else setOwn(out, k, [item]);
  }
  return out;
}

/** キーの文字列ごとの件数を数える */
export function countBy<T>(items: readonly T[], key: KeySpec<T>): Record<string, number> {
  const get = keyGetter(key);
  const out: Record<string, number> = {};
  for (const item of asArray(items)) {
    const k = groupKey(get(item));
    setOwn(out, k, (Object.hasOwn(out, k) ? out[k]! : 0) + 1);
  }
  return out;
}

/** キーの文字列から要素を引けるオブジェクトにする（同じキーは後のものが勝つ） */
export function indexBy<T>(items: readonly T[], key: KeySpec<T>): Record<string, T> {
  const get = keyGetter(key);
  const out: Record<string, T> = {};
  for (const item of asArray(items)) setOwn(out, groupKey(get(item)), item);
  return out;
}

function sortKind(value: unknown): "bool" | "number" | "string" {
  if (typeof value === "boolean") return "bool";
  if (typeof value === "number") {
    if (Number.isNaN(value)) throw new Error("NaN では並べ替えられない");
    return "number";
  }
  if (typeof value === "string") return "string";
  throw new Error(`並べ替えのキーは数値・文字列・真偽値: ${String(value)}`);
}

/** key で安定に並べ替えた新しい配列。キーが null の要素は reverse に関係なく最後 */
export function sortBy<T>(items: readonly T[], key: KeySpec<T>, options: { reverse?: boolean } = {}): T[] {
  const get = keyGetter(key);
  const keyed: { k: unknown; item: T }[] = [];
  const missing: T[] = [];
  for (const item of asArray(items)) {
    const k = get(item);
    if (k === null || k === undefined) missing.push(item);
    else keyed.push({ k, item });
  }
  const kinds = new Set(keyed.map(({ k }) => sortKind(k)));
  if (kinds.size > 1) throw new Error("並べ替えのキーに種類の違う値（数値と文字列など）が混ざっている");
  const sign = options.reverse ? -1 : 1;
  keyed.sort((a, b) => {
    let c: number;
    if (typeof a.k === "string") c = compareCodePoints(a.k, b.k as string);
    else c = Number(a.k) < Number(b.k) ? -1 : Number(a.k) > Number(b.k) ? 1 : 0;
    return sign * c;
  });
  return [...keyed.map(({ item }) => item), ...missing];
}

/** keys にあるキーだけを keys の順に取り出した新しいオブジェクト（無いキーは飛ばす） */
export function pick(obj: Dict, keys: readonly string[]): Dict {
  if (!isDict(obj)) throw new Error("obj はオブジェクトで渡す");
  const out: Dict = {};
  for (const k of asArray(keys, "keys")) {
    if (Object.hasOwn(obj, k)) setOwn(out, k, obj[k]);
  }
  return out;
}

/** keys にあるキーを除いた新しいオブジェクト（順は元のまま） */
export function omit(obj: Dict, keys: readonly string[]): Dict {
  if (!isDict(obj)) throw new Error("obj はオブジェクトで渡す");
  const drop = new Set<unknown>(asArray(keys, "keys"));
  const out: Dict = {};
  for (const k of Object.keys(obj)) {
    if (!drop.has(k)) setOwn(out, k, obj[k]);
  }
  return out;
}

function clone(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clone);
  if (isDict(value)) {
    const out: Dict = {};
    for (const k of Object.keys(value)) setOwn(out, k, clone(value[k]));
    return out;
  }
  return value;
}

/** オブジェクトを入れ子まで重ねた新しいオブジェクト。両方がオブジェクトのキーだけ再帰し、それ以外は override で置き換える */
export function deepMerge(base: Dict, override: Dict): Dict {
  if (!isDict(base) || !isDict(override)) throw new Error("base と override はオブジェクトで渡す");
  const out = clone(base) as Dict;
  for (const k of Object.keys(override)) {
    const current = out[k];
    const next = override[k];
    if (Object.hasOwn(out, k) && isDict(current) && isDict(next)) setOwn(out, k, deepMerge(current, next));
    else setOwn(out, k, clone(next));
  }
  return out;
}

function segments(path: unknown): PathSegment[] {
  if (typeof path === "string") return path === "" ? [] : path.split(".");
  if (Array.isArray(path)) {
    for (const seg of path) {
      if (typeof seg !== "string" && !(typeof seg === "number" && Number.isInteger(seg))) {
        throw new Error(`道筋の区切りは文字列か整数: ${String(seg)}`);
      }
    }
    return path as PathSegment[];
  }
  throw new Error("path は '.' 区切りの文字列か配列で渡す");
}

/** 'a.b.0.c' のような道筋で値を取り出す。数字の区切りは配列の添字。途中で無ければ default */
export function getPath(
  obj: unknown,
  path: string | readonly PathSegment[],
  options: { default?: unknown } = {},
): unknown {
  const fallback = options.default === undefined ? null : options.default;
  let cur: unknown = obj;
  for (const seg of segments(path)) {
    if (Array.isArray(cur)) {
      let idx: number | null;
      if (typeof seg === "number") idx = seg >= 0 ? seg : null;
      else idx = /^[0-9]+$/.test(seg) ? Number(seg) : null;
      if (idx === null || idx >= cur.length) return fallback;
      cur = cur[idx];
    } else if (typeof cur === "object" && cur !== null) {
      const k = String(seg);
      if (!Object.hasOwn(cur, k)) return fallback;
      cur = (cur as Dict)[k];
    } else {
      return fallback;
    }
  }
  return cur === undefined ? fallback : cur;
}
