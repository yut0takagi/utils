# 関数の一覧

`catalog.json` から `scripts/gen_entrypoints.py` が作る。手で書き換えない。仕様の詳細は `catalog.json` の `spec` にある。

## dates

日付・時刻・和暦・祝日（日本時間で扱う）

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `to_jst` | `toJst` | 日時を日本時間の ISO 8601 文字列にする |
| `format_date_ja` | `formatDateJa` | 日付を「2026年12月23日」にする |
| `weekday_ja` | `weekdayJa` | 曜日を「月」〜「日」の 1 文字で返す |
| `format_datetime_jst` | `formatDatetimeJst` | 日時を日本時間の「2026-12-23 10:05」にする |
| `to_wareki` | `toWareki` | 日付を和暦（令和8年12月23日）にする |
| `from_wareki` | `fromWareki` | 和暦の文字列を 'YYYY-MM-DD' にする |
| `parse_date` | `parseDate` | いろいろな書き方の日付を 'YYYY-MM-DD' にする |
| `add_months` | `addMonths` | 月を足し引きし、月末をはみ出したら月末にそろえる |
| `end_of_month` | `endOfMonth` | その月の末日を返す |
| `date_range` | `dateRange` | 開始日から終了日までの日付の一覧 |
| `fiscal_year` | `fiscalYear` | 年度を返す（既定は 4 月始まり） |
| `age` | `age` | 満年齢を返す |
| `days_between` | `daysBetween` | 2 つの日付の日数差（b − a） |
| `is_jp_holiday` | `isJpHoliday` | 日本の祝日・休日かどうか |
| `jp_holiday_name` | `jpHolidayName` | 祝日・休日の名前を返す（無ければ null） |
| `add_business_days` | `addBusinessDays` | 土日祝を飛ばして営業日を足し引きする |
| `format_duration_ja` | `formatDurationJa` | 秒数を「1時間2分3秒」にする |
| `relative_time_ja` | `relativeTimeJa` | 「3分前」「2日後」のような相対表現 |

## numeric

数値・金額・税・単位

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `format_number` | `formatNumber` | 3 桁区切りの数値文字列 |
| `format_yen` | `formatYen` | 金額を「¥1,234」か「1,234円」にする |
| `format_kanji_units` | `formatKanjiUnits` | 大きな数を「1億2,345万6,789」にする |
| `format_compact_ja` | `formatCompactJa` | 「1.2万」「3.4億」のような短い表記 |
| `format_percent` | `formatPercent` | 比率を「12.3%」にする |
| `format_bytes` | `formatBytes` | バイト数を「1.5 MB」にする（1024 区切り） |
| `parse_bytes` | `parseBytes` | 「1.5MB」などをバイト数にする |
| `round_half_up` | `roundHalfUp` | 四捨五入（0.5 は 0 から遠い方へ） |
| `round_yen` | `roundYen` | 円未満を切り捨て・四捨五入・切り上げする |
| `tax_included` | `taxIncluded` | 税抜価格から税込価格を出す |
| `tax_excluded` | `taxExcluded` | 税込価格から税抜価格を出す |
| `split_amount` | `splitAmount` | 金額を n 人で割り、端数を先頭から 1 ずつ配る |
| `pct_change` | `pctChange` | 増減率（(新 − 旧) / |旧|） |
| `safe_divide` | `safeDivide` | 0 で割るときは既定値を返す割り算 |
| `clamp` | `clamp` | 値を下限と上限の間に収める |
| `parse_number_ja` | `parseNumberJa` | 「¥1,234」「1.2万」「△500」などを数値にする |
| `percentile` | `percentile` | パーセンタイル（線形補間） |
| `bq_query_cost_yen` | `bqQueryCostYen` | BigQuery のスキャン量からオンデマンド料金の目安（円）を出す |

## japanese

全角半角・かな・表示幅・漢数字

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `to_halfwidth` | `toHalfwidth` | 全角の英数字・記号・空白を半角にする |
| `to_fullwidth` | `toFullwidth` | 半角の英数字・記号・空白を全角にする |
| `halfwidth_kana_to_fullwidth` | `halfwidthKanaToFullwidth` | 半角カタカナを全角にする（濁点・半濁点を合成） |
| `hiragana_to_katakana` | `hiraganaToKatakana` | ひらがなをカタカナにする |
| `katakana_to_hiragana` | `katakanaToHiragana` | カタカナをひらがなにする |
| `normalize_ja` | `normalizeJa` | 日本語の文字列を検索・比較向けにそろえる |
| `contains_japanese` | `containsJapanese` | ひらがな・カタカナ・漢字を含むか |
| `display_width` | `displayWidth` | 等幅表示での幅（全角 2・半角 1） |
| `truncate_width` | `truncateWidth` | 表示幅で切り詰める |
| `count_chars` | `countChars` | 文字数（コードポイント数）を数える |
| `kanji_to_int` | `kanjiToInt` | 漢数字を整数にする |
| `int_to_kanji` | `intToKanji` | 整数を漢数字にする |

## text

大文字小文字の形式・HTML・マスク

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `slugify` | `slugify` | URL 用の英小文字とハイフンの文字列にする |
| `truncate` | `truncate` | 文字数で切り詰める |
| `to_snake_case` | `toSnakeCase` | snake_case にする |
| `to_camel_case` | `toCamelCase` | camelCase にする |
| `to_kebab_case` | `toKebabCase` | kebab-case にする |
| `strip_html` | `stripHtml` | HTML のタグを除いて文字だけにする |
| `escape_html` | `escapeHtml` | HTML に埋め込めるようにエスケープする |
| `mask` | `mask` | 末尾だけ残して伏せる（********1234） |
| `redact_secrets` | `redactSecrets` | 文章中の API キーやトークンを伏せる |

## validate

入力の確認と正規化（メール・郵便番号・電話・JAN・法人番号）

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `is_valid_email` | `isValidEmail` | メールアドレスの形か |
| `is_valid_url` | `isValidUrl` | http(s) などの URL の形か |
| `normalize_zip` | `normalizeZip` | 郵便番号を「123-4567」にそろえる |
| `normalize_phone_jp` | `normalizePhoneJp` | 日本の電話番号を数字だけにそろえる |
| `is_valid_jan` | `isValidJan` | JAN コード（8 桁・13 桁）のチェックデジットが合うか |
| `jan_check_digit` | `janCheckDigit` | JAN コードのチェックデジットを計算する |
| `is_valid_corporate_number` | `isValidCorporateNumber` | 法人番号（13 桁）のチェックデジットが合うか |
| `is_valid_uuid` | `isValidUuid` | UUID の形か |
| `parse_bool` | `parseBool` | 「yes」「はい」「1」などを真偽値にする |

## collection

配列と辞書の操作

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `chunk` | `chunk` | リストを n 個ずつに分ける |
| `uniq_by` | `uniqBy` | 重複を除く（最初に出たものを残す） |
| `group_by` | `groupBy` | キーごとにまとめる |
| `count_by` | `countBy` | キーごとの件数を数える |
| `index_by` | `indexBy` | キーから要素を引ける辞書にする |
| `sort_by` | `sortBy` | キーで並べ替える（安定） |
| `pick` | `pick` | 辞書から指定したキーだけ取り出す |
| `omit` | `omit` | 辞書から指定したキーを除く |
| `deep_merge` | `deepMerge` | 辞書を入れ子まで重ねる |
| `get_path` | `getPath` | 'a.b.0.c' のような道筋で値を取り出す |

## formats

CSV・Markdown 表・JSON Lines・クエリ文字列・base64url・ファイル名

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `to_csv` | `toCsv` | 行のリストを CSV にする（既定で BOM 付き） |
| `parse_csv` | `parseCsv` | CSV を読む（BOM・囲み・改行入りの値に対応） |
| `to_markdown_table` | `toMarkdownTable` | 行のリストを Markdown の表にする |
| `to_jsonl` | `toJsonl` | リストを JSON Lines にする |
| `parse_jsonl` | `parseJsonl` | JSON Lines を読む |
| `to_query_string` | `toQueryString` | 辞書を URL のクエリ文字列にする |
| `parse_query_string` | `parseQueryString` | URL のクエリ文字列を辞書にする |
| `base64url_encode` | `base64urlEncode` | 文字列を base64url（パディングなし）にする |
| `base64url_decode` | `base64urlDecode` | base64url を文字列に戻す |
| `safe_filename` | `safeFilename` | どの OS でも使えるファイル名にする |

## web

Slack の書式と署名・URL の組み立てとリダイレクト先の確認

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `slack_escape` | `slackEscape` | Slack に送る文字列の & < > をエスケープする |
| `slack_link` | `slackLink` | Slack のリンク <url|text> を作る |
| `markdown_to_slack` | `markdownToSlack` | Markdown を Slack の mrkdwn にする |
| `verify_slack_signature` | `verifySlackSignature` | Slack からのリクエストの署名を確かめる |
| `build_url` | `buildUrl` | ベース URL にパスとクエリをつなぐ |
| `is_safe_redirect` | `isSafeRedirect` | ログイン後などのリダイレクト先が安全か |

## llm

LLM の出力の取り出し・分割・トークンと費用の目安

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `strip_code_fence` | `stripCodeFence` | LLM の出力から ``` で囲まれた中身を取り出す |
| `extract_json` | `extractJson` | LLM の出力から JSON を取り出して読む |
| `chunk_text` | `chunkText` | 長い文章を max_chars 以下の塊に分ける |
| `estimate_tokens` | `estimateTokens` | トークン数のおおよその目安 |
| `llm_cost_usd` | `llmCostUsd` | トークン数と単価から LLM の費用（ドル）を出す |

## runtime

ハッシュ・待ち時間の計算・リトライ

| Python | TypeScript | 内容 |
| --- | --- | --- |
| `sha256_hex` | `sha256Hex` | 文字列の SHA-256 を 16 進で返す |
| `backoff_delays` | `backoffDelays` | リトライの待ち時間（指数的に伸ばす）の一覧 |
| `retry` | `retry` | 失敗したら待って呼び直す |
