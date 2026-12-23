# utils

いろいろなアプリで使い回す小さな関数を、カテゴリごとに集めたリポジトリです。Python と TypeScript で同じ 100 個の関数を持ち、どちらも同じテストケースで確かめています。実行時の依存はありません（Python は標準ライブラリだけ、TypeScript はブラウザ・Node・Cloudflare Workers のどこでも動きます）。

## カテゴリ

| カテゴリ | 中身 | 数 |
| --- | --- | --- |
| `dates` | 日本時間の日付・和暦・祝日・営業日・「3分前」のような表記 | 18 |
| `numeric` | 3 桁区切り・円・税込税抜・四捨五入・「1.2万」・BigQuery の料金の目安 | 18 |
| `japanese` | 全角半角・ひらがなカタカナ・表示幅・漢数字 | 12 |
| `text` | snake_case などの変換・HTML・マスク・秘密情報を伏せる | 9 |
| `validate` | メール・URL・郵便番号・電話番号・JAN・法人番号・真偽値の読み取り | 9 |
| `collection` | 分割・重複除去・グループ化・並べ替え・辞書の操作 | 10 |
| `formats` | CSV（BOM 付き）・Markdown の表・JSON Lines・クエリ文字列・base64url・ファイル名 | 10 |
| `web` | Slack の書式と署名の確認・URL の組み立て・リダイレクト先の確認 | 6 |
| `llm` | コードブロックや JSON の取り出し・文章の分割・トークンと費用の目安 | 5 |
| `runtime` | SHA-256・リトライ | 3 |

関数ごとの一覧は [docs/catalog.md](docs/catalog.md)、仕様は [catalog.json](catalog.json) にあります。

## 使い方

### Python（3.10 以上）

```bash
uv add "takachanman-utils @ git+https://github.com/yut0takagi/utils@v0.1.0#subdirectory=python"
```

`@v0.1.0` はリリースのタグです。版を上げるときはここを書き換えます。

```python
from takachanman_utils.dates import to_wareki
from takachanman_utils.numeric import format_yen, tax_included

to_wareki("2026-12-23")             # '令和8年12月23日'
format_yen(tax_included(1980))      # '¥2,178'
```

`from takachanman_utils import to_wareki` のように、カテゴリを書かずに読み込むこともできます。

### TypeScript

GitHub のリリースに置いた `.tgz` を URL で入れます（公開リポジトリなので、アプリの CI でも鍵は要りません）。

```bash
npm install https://github.com/yut0takagi/utils/releases/download/v0.1.0/takachanman-utils-0.1.0.tgz
```

```ts
import { toWareki } from "@takachanman/utils/dates";
import { formatYen, taxIncluded } from "@takachanman/utils/numeric";

toWareki("2026-12-23");            // "令和8年12月23日"
formatYen(taxIncluded(1980));      // "¥2,178"
```

名前は Python の snake_case を camelCase にしたものです。省略できる引数は、Python ではキーワード引数、TypeScript では最後の引数のオブジェクトで渡します（`format_number(x, decimals=2)` と `formatNumber(x, { decimals: 2 })`）。

## リリースの出し方

1. `python/pyproject.toml` と `typescript/package.json` の `version` を同じ値に上げ、develop に入れる
2. develop の commit に `v<版>` のタグを付けて push する

   ```bash
   git tag v0.2.0 && git push origin v0.2.0
   ```

3. `release` のワークフローが TypeScript 版を検査・ビルドし、`takachanman-utils-<版>.tgz` を付けたリリースを作る。タグと 2 つの `version` が食い違っていたら止まる

## 関数を足す・直すとき

1. `catalog.json` に名前・カテゴリ・説明・仕様を書く
2. `cases/<カテゴリ>.json` に共通テストケースを 3 件以上書く
3. `python/src/takachanman_utils/<カテゴリ>.py` と `typescript/src/<カテゴリ>.ts` に実装する
4. `python3 scripts/gen_entrypoints.py` で入口のファイルと一覧を作り直す
5. 両方のテストを回す

```bash
(cd python && uv run pytest)
(cd typescript && npm ci && npm run lint && npm test)
```

引数・日付・数値・エラーの決まりは [docs/conventions.md](docs/conventions.md) にあります。

## フォルダ

| フォルダ | 中身 |
| --- | --- |
| `catalog.json` | 100 個の関数の一覧と仕様 |
| `cases/` | 両方の言語で使う共通テストケース |
| `python/` | Python 版（パッケージ名 `takachanman-utils`） |
| `typescript/` | TypeScript 版（パッケージ名 `@takachanman/utils`） |
| `scripts/` | カタログから入口のファイルと一覧を作るスクリプト |
| `tools/pdf-unlock/` | パスワード付き PDF の一括解除（Jupyter Notebook） |
