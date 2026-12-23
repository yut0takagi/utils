# 実装の決まり

Python と TypeScript で同じ 100 個の関数を持つ。どちらも `catalog.json` の `spec` を仕様とし、`cases/<カテゴリ>.json` の共通テストケースで同じ結果になることを確かめる。

## 置き場所

| もの | 場所 |
| --- | --- |
| 一覧と仕様 | `catalog.json` |
| 共通テストケース | `cases/<カテゴリ>.json` |
| Python の実装 | `python/src/takachanman_utils/<カテゴリ>.py` |
| Python だけのテスト | `python/tests/test_<カテゴリ>_extra.py` |
| TypeScript の実装 | `typescript/src/<カテゴリ>.ts` |
| TypeScript だけのテスト | `typescript/test/<カテゴリ>.extra.test.ts` |

`python/src/takachanman_utils/__init__.py` と `typescript/src/index.ts` は全カテゴリを読み込み直す入口で、カタログから作る。カテゴリのファイルからは読み込まない。

## 名前と引数

- Python は snake_case、TypeScript はそれを機械的に camelCase にした名前（`to_jst` → `toJst`、`is_valid_url` → `isValidUrl`、`base64url_encode` → `base64urlEncode`）。
- 必須の引数は位置引数。省略できる引数は、Python ではキーワード専用（`*` の後ろ）、TypeScript では最後の引数のオブジェクト（キーは camelCase）にする。

  ```python
  format_number(1234.5, decimals=2)
  ```

  ```ts
  formatNumber(1234.5, { decimals: 2 })
  ```

- 「値が無い」は Python で `None`、TypeScript で `null`（`undefined` は返さない）。

## 外部依存と動く場所

- Python は 3.10 以上の標準ライブラリだけを使う。
- TypeScript は依存なし。ES2022 の範囲で書き、`node:` のモジュールや `Buffer` を使わない（ブラウザ・Node・Cloudflare Workers のどこでも動かすため）。カテゴリをまたいで使うときは `./runtime.js` のように拡張子 `.js` を付けて読み込む。

## エラー

- 受け付けない入力は、Python では `ValueError`（またはその子クラス）、TypeScript では `Error`（またはその子クラス）を投げる。
- `is_` で始まる確認の関数は、形の読めない入力では投げずに `false` を返す。ただし、関数が答えを持たない範囲の入力はエラーにする（`is_jp_holiday` の 1980 年より前と 2100 年以降）。`false` を返すと「祝日ではない」という誤った答えになるため。

## 日付と時刻

- タイムゾーンは日本時間の固定 +09:00 とする。夏時間は無いので、タイムゾーンのデータベースは使わない。
- 日付だけの値は、入力も出力も `'YYYY-MM-DD'` の文字列。入力では Python の `date` と `datetime`、TypeScript の `Date` も受け付ける（日本時間の日付として読む）。
- 日時の入力は次のどれか。
  - オフセット付きの ISO 8601 文字列（`Z` を含む）
  - オフセットの無い ISO 8601 文字列（日本時間として読む）
  - エポック秒の数値
  - Python のタイムゾーン付き `datetime`、TypeScript の `Date`
- 日時の出力は `'2026-12-23T10:05:00+09:00'` の形（秒まで）。
- 「今」を使う関数は `now` か `on` の引数で差し替えられるようにし、共通テストケースでは必ず渡す。

## 数値

- 四捨五入は 0.5 を 0 から遠い方へ丸める。浮動小数の誤差で結果が変わらないよう、10 進の表記をもとに丸める（`2.675` を 2 桁 → `2.68`）。
- 金額と税は、整数の入力に対して誤差の出ない計算（整数か有理数）で求める。
- 整数になる数値を文字列にするときは、Python でも `.0` を付けない。TypeScript の表記に合わせるため。

## 共通テストケース

`cases/<カテゴリ>.json` は次の形。

```json
{
  "category": "numeric",
  "cases": [
    {"fn": "format_yen", "args": [1234], "expected": "¥1,234"},
    {"fn": "format_yen", "args": [1234], "kwargs": {"style": "suffix"}, "expected": "1,234円"},
    {"fn": "split_amount", "args": [1000, 0], "raises": true},
    {"fn": "pct_change", "args": [3, 4], "expected": 0.3333333333, "approx": 1e-9}
  ]
}
```

- `fn` は snake_case の名前。`kwargs` のキーも snake_case で書く（TypeScript のテストが camelCase にして最後の引数に渡す）。
- `expected` は JSON で書ける値。真偽値と数値は区別して比べる（`true` と `1` は別物）。整数と小数は数値として比べる（`1` と `1.0` は同じ）。
- `raises: true` はエラーになることを表す。
- `approx` を付けると、差がその値以下なら一致とみなす。
- 1 つの関数に最低 3 件書く。ふつうの入力・境目・エラーか空の入力を入れる。
- 関数を引数に取るもの、結果が毎回変わるもの、待ち時間のあるものは、共通テストケースに書けない分だけ言語ごとのテスト（`_extra`）で確かめる。
- トークンや API キーの形をした文字列をリポジトリに書かない。GitHub の秘密情報の検査に止められるため、テストの中で文字列を連結して作る。

## テストの回し方

```bash
cd python && uv run pytest                                # 全部
cd python && UTILS_CATEGORY=dates,numeric uv run pytest   # カテゴリを絞る
cd typescript && npm test
cd typescript && UTILS_CATEGORY=dates npm test
```
