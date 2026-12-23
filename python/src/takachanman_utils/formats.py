"""CSV・Markdown 表・JSON Lines・クエリ文字列・base64url・ファイル名。"""

from __future__ import annotations

import base64
import binascii
import json
import math
import re
import urllib.parse
from typing import Any, Mapping, Sequence

__all__ = [
    "to_csv",
    "parse_csv",
    "to_markdown_table",
    "to_jsonl",
    "parse_jsonl",
    "to_query_string",
    "parse_query_string",
    "base64url_encode",
    "base64url_decode",
    "safe_filename",
]


# ---- 値の文字列化（TypeScript の String(値) にそろえる） ----


def _js_number(value: float) -> str:
    """浮動小数を JavaScript の Number.prototype.toString と同じ表記にする。"""
    if math.isnan(value):
        return "NaN"
    if math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    if value == 0:
        return "0"
    sign = "-" if value < 0 else ""
    # repr は最短で元に戻る桁を返す（JavaScript と同じ桁になる）
    mantissa, _, exp_text = repr(abs(value)).partition("e")
    int_part, _, frac_part = mantissa.partition(".")
    digits = (int_part + frac_part).lstrip("0")
    stripped = digits.rstrip("0")
    k = len(stripped)
    # 値 = stripped × 10^(n − k)
    n = k + int(exp_text or 0) - len(frac_part) + (len(digits) - k)
    if k <= n <= 21:
        body = stripped + "0" * (n - k)
    elif 0 < n <= 21:
        body = stripped[:n] + "." + stripped[n:]
    elif -6 < n <= 0:
        body = "0." + "0" * (-n) + stripped
    else:
        exponent = n - 1
        exp_sign = "+" if exponent >= 0 else "-"
        head = stripped if k == 1 else stripped[0] + "." + stripped[1:]
        body = f"{head}e{exp_sign}{abs(exponent)}"
    return sign + body


def _to_text(value: Any) -> str:
    """CSV・Markdown の 1 つの値を文字列にする（None → ''、真偽値 → 'true'/'false'）。"""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return _js_number(value)
    if isinstance(value, str):
        return value
    if isinstance(value, (list, tuple, dict, set)):
        raise ValueError(f"値にリストや辞書は入れられない（{value!r}）")
    return str(value)


# ---- 表（CSV・Markdown） ----


def _table(rows: Any, columns: Any) -> tuple[list[str] | None, list[list[Any]]]:
    """行のリストを（見出し, 値の行）にそろえる。辞書の行なら見出しを必ず作る。"""
    if not isinstance(rows, (list, tuple)):
        raise ValueError("rows はリストで渡す")
    if columns is not None:
        if not isinstance(columns, (list, tuple)) or not all(isinstance(c, str) for c in columns):
            raise ValueError("columns は文字列のリストで渡す")
        columns = list(columns)
    if all(isinstance(r, dict) for r in rows) and rows:
        if columns is None:
            columns = []
            seen: set[str] = set()
            for row in rows:
                for key in row:
                    if not isinstance(key, str):
                        raise ValueError("辞書の行のキーは文字列にする")
                    if key not in seen:
                        seen.add(key)
                        columns.append(key)
        return columns, [[row.get(c) for c in columns] for row in rows]
    if all(isinstance(r, (list, tuple)) for r in rows):
        return columns, [list(r) for r in rows]
    raise ValueError("rows は辞書のリストかリストのリストで渡す（混ぜられない）")


def _csv_cell(value: Any) -> str:
    text = _to_text(value)
    if any(c in text for c in ',"\n\r'):
        return '"' + text.replace('"', '""') + '"'
    return text


def to_csv(
    rows: Sequence[Mapping[str, Any] | Sequence[Any]],
    *,
    columns: Sequence[str] | None = None,
    bom: bool = True,
    newline: str = "\r\n",
) -> str:
    """行のリストを CSV にする。辞書の行には見出し行を付け、既定で先頭に BOM を付ける。"""
    if not isinstance(newline, str):
        raise ValueError("newline は文字列で渡す")
    header, body = _table(rows, columns)
    lines = [] if header is None else [header]
    lines.extend(body)
    out = "".join(",".join(_csv_cell(v) for v in line) + newline for line in lines)
    return ("\ufeff" if bom else "") + out


def parse_csv(text: str, *, header: bool = True) -> list[dict[str, str]] | list[list[str]]:
    """CSV を読む。header=True なら辞書のリスト、False ならリストのリスト。値は文字列のまま。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    if text.startswith("\ufeff"):
        text = text[1:]
    records: list[list[str]] = []
    i, n = 0, len(text)
    while i < n:
        row: list[str] = []
        quoted_any = False
        while True:
            if i < n and text[i] == '"':
                quoted_any = True
                i += 1
                buf: list[str] = []
                while True:
                    if i >= n:
                        raise ValueError(f"{len(records) + 1} 件目の行で '\"' が閉じていない")
                    if text[i] == '"':
                        if i + 1 < n and text[i + 1] == '"':
                            buf.append('"')
                            i += 2
                            continue
                        i += 1
                        break
                    buf.append(text[i])
                    i += 1
                if i < n and text[i] != "," and text[i] != "\n" and not text.startswith("\r\n", i):
                    raise ValueError(f"{len(records) + 1} 件目の行で、閉じた '\"' の後ろに文字がある")
                row.append("".join(buf))
            else:
                start = i
                while i < n and text[i] != "," and text[i] != "\n" and not text.startswith("\r\n", i):
                    i += 1
                row.append(text[start:i])
            if i < n and text[i] == ",":
                i += 1
                continue
            if i < n:
                i += 2 if text[i] == "\r" else 1
            break
        # 何も無い行（囲みの無い空の 1 列）は飛ばす
        if row == [""] and not quoted_any:
            continue
        records.append(row)
    if not header:
        return records
    if not records:
        return []
    names = records[0]
    result: list[dict[str, str]] = []
    for number, row in enumerate(records[1:], start=2):
        if len(row) > len(names):
            raise ValueError(f"{number} 件目の行の列が見出しより多い（{len(row)} > {len(names)}）")
        values = row + [""] * (len(names) - len(row))
        result.append(dict(zip(names, values)))
    return result


_ALIGN = {"left": ":---", "right": "---:", "center": ":---:"}


def _md_cell(value: Any) -> str:
    text = _to_text(value).replace("|", "\\|")
    return re.sub(r"\r\n|\r|\n", "<br>", text)


def to_markdown_table(
    rows: Sequence[Mapping[str, Any] | Sequence[Any]],
    *,
    columns: Sequence[str] | None = None,
    align: Mapping[str, str] | None = None,
) -> str:
    """行のリストを Markdown の表にする（末尾に改行は付けない）。"""
    header, body = _table(rows, columns)
    if header is None:
        if body:
            raise ValueError("リストのリストを表にするときは columns（見出し）を渡す")
        return ""
    if align is not None:
        if not isinstance(align, dict):
            raise ValueError("align は {列名: 'left'|'right'|'center'} で渡す")
        for key, value in align.items():
            if key not in header:
                raise ValueError(f"align に無い列がある: {key!r}")
            if value not in _ALIGN:
                raise ValueError(f"align は 'left' 'right' 'center' のどれか（{value!r} が来た）")
    marks = [_ALIGN[align[c]] if align and c in align else "---" for c in header]
    lines = ["| " + " | ".join(_md_cell(c) for c in header) + " |", "| " + " | ".join(marks) + " |"]
    for row in body:
        if len(row) > len(header):
            raise ValueError(f"行の値が列より多い（{len(row)} > {len(header)}）")
        cells = row + [None] * (len(header) - len(row))
        lines.append("| " + " | ".join(_md_cell(v) for v in cells) + " |")
    return "\n".join(lines)


# ---- JSON Lines ----

_SURROGATE = re.compile(r"[\ud800-\udfff]")


def _json(value: Any) -> str:
    """JSON.stringify と同じ形で 1 つの値を書く（区切りの空白なし・日本語はそのまま）。"""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError(f"JSON に書けない数（{value!r}）")
        return _js_number(value)
    if isinstance(value, str):
        # 対になっていないサロゲートは JSON.stringify と同じく \uXXXX にする
        return _SURROGATE.sub(lambda m: f"\\u{ord(m.group()):04x}", json.dumps(value, ensure_ascii=False))
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_json(v) for v in value) + "]"
    if isinstance(value, dict):
        parts = []
        for key, item in value.items():
            if not isinstance(key, str):
                raise ValueError(f"JSON のキーは文字列にする（{key!r}）")
            parts.append(_json(key) + ":" + _json(item))
        return "{" + ",".join(parts) + "}"
    raise ValueError(f"JSON に書けない値（{type(value).__name__}）")


def to_jsonl(items: Sequence[Any]) -> str:
    """リストを JSON Lines にする（1 要素 1 行、最後に改行。空なら ''）。"""
    if not isinstance(items, (list, tuple)):
        raise ValueError("items はリストで渡す")
    return "".join(_json(item) + "\n" for item in items)


def _reject_constant(name: str) -> Any:
    raise ValueError(f"JSON に無い値: {name}")


def parse_jsonl(text: str) -> list[Any]:
    """JSON Lines を読む。空行は飛ばし、壊れた行は行番号（1 始まり）付きのエラーにする。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    if text.startswith("\ufeff"):
        text = text[1:]
    items: list[Any] = []
    for number, line in enumerate(text.split("\n"), start=1):
        if line.strip(" \t\r") == "":
            continue
        try:
            items.append(json.loads(line, parse_constant=_reject_constant))
        except ValueError as error:
            raise ValueError(f"{number} 行目の JSON が読めない: {error}") from error
    return items


# ---- クエリ文字列 ----


def _quote(text: str) -> str:
    """英数字と - _ . ~ 以外を UTF-8 でパーセントエンコードする。"""
    return urllib.parse.quote(text, safe="")


def _query_value(value: Any) -> str:
    if isinstance(value, (list, tuple, dict, set)):
        raise ValueError(f"クエリの値に入れ子のリストや辞書は使えない（{value!r}）")
    return _to_text(value)


def to_query_string(params: Mapping[str, Any]) -> str:
    """辞書を 'a=1&b=x%20y' の形にする。リストは同じキーを繰り返し、None は飛ばす。"""
    if not isinstance(params, dict):
        raise ValueError("params は辞書で渡す")
    pairs: list[str] = []
    for key, value in params.items():
        if not isinstance(key, str):
            raise ValueError(f"クエリのキーは文字列にする（{key!r}）")
        values = value if isinstance(value, (list, tuple)) else [value]
        for item in values:
            if item is None:
                continue
            pairs.append(_quote(key) + "=" + _quote(_query_value(item)))
    return "&".join(pairs)


_PERCENT_RUN = re.compile(r"(?:%[0-9A-Fa-f]{2})+")


def _unquote(text: str) -> str:
    """'+' を空白にし、%XX を UTF-8 として戻す。壊れた % はそのまま、読めないバイトは U+FFFD。"""
    text = text.replace("+", " ")
    return _PERCENT_RUN.sub(lambda m: bytes.fromhex(m.group().replace("%", "")).decode("utf-8", "replace"), text)


def parse_query_string(text: str) -> dict[str, str | list[str]]:
    """クエリ文字列を辞書にする。同じキーが 2 回以上ならリスト、'=' の無いキーは ''。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    if text.startswith("?"):
        text = text[1:]
    result: dict[str, str | list[str]] = {}
    for part in text.split("&"):
        if part == "":
            continue
        raw_key, _, raw_value = part.partition("=")
        key, value = _unquote(raw_key), _unquote(raw_value)
        if key not in result:
            result[key] = value
        else:
            current = result[key]
            if isinstance(current, list):
                current.append(value)
            else:
                result[key] = [current, value]
    return result


# ---- base64url ----

_BASE64URL = re.compile(r"[A-Za-z0-9_-]*")


def base64url_encode(data: str | bytes) -> str:
    """文字列（UTF-8）かバイト列を base64url（末尾の '=' なし）にする。"""
    if isinstance(data, str):
        try:
            raw = data.encode("utf-8")
        except UnicodeEncodeError as error:
            raise ValueError("UTF-8 にできない文字（対になっていないサロゲート）がある") from error
    elif isinstance(data, (bytes, bytearray, memoryview)):
        raw = bytes(data)
    else:
        raise ValueError("data は文字列かバイト列で渡す")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def base64url_decode(text: str) -> str:
    """base64url（パディングはあってもなくてもよい）を UTF-8 の文字列に戻す。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    body = text.rstrip("=")
    padding = len(text) - len(body)
    if padding and (padding > 2 or len(text) % 4 != 0):
        raise ValueError("パディング '=' の数が合わない")
    if not _BASE64URL.fullmatch(body):
        raise ValueError("base64url に使えない文字がある")
    if len(body) % 4 == 1:
        raise ValueError("base64url の長さが合わない")
    try:
        raw = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))
    except binascii.Error as error:
        raise ValueError(f"base64url として読めない: {error}") from error
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError as error:
        raise ValueError("戻したバイト列が UTF-8 ではない") from error


# ---- ファイル名 ----

# \ / : * ? " < > | と制御文字（C0・DEL・C1）
_FORBIDDEN = re.compile(r'[\\/:*?"<>|\x00-\x1f\x7f-\x9f]')
# 前後から除く文字（JavaScript の \s と同じ空白と '.'）
_EDGE = set(" \t\n\v\f\r\u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff.") | {chr(c) for c in range(0x2000, 0x200B)}
_RESERVED = re.compile(r"(?:con|prn|aux|nul|com[1-9]|lpt[1-9])", re.IGNORECASE | re.ASCII)


def _strip_edges(text: str, *, left: bool = True) -> str:
    start, end = 0, len(text)
    while left and start < end and text[start] in _EDGE:
        start += 1
    while end > start and text[end - 1] in _EDGE:
        end -= 1
    return text[start:end]


def _utf8_len(char: str) -> int:
    code = ord(char)
    return 1 if code < 0x80 else 2 if code < 0x800 else 3 if code < 0x10000 else 4


def _cut(text: str, limit: int) -> str:
    """UTF-8 で limit バイト以下になるよう、文字の途中で切らずに前から取る。"""
    total = 0
    for index, char in enumerate(text):
        total += _utf8_len(char)
        if total > limit:
            return text[:index]
    return text


def safe_filename(text: str, *, replacement: str = "_", max_bytes: int = 255) -> str:
    """どの OS でも使えるファイル名にする（禁止文字の置き換え・予約名の回避・バイト数での切り詰め）。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    if not isinstance(replacement, str) or _FORBIDDEN.search(replacement):
        raise ValueError("replacement にファイル名に使えない文字が入っている")
    if isinstance(max_bytes, bool) or not isinstance(max_bytes, int) or max_bytes < 1:
        raise ValueError("max_bytes は 1 以上の整数で渡す")
    name = _FORBIDDEN.sub(lambda _: replacement, text)
    if replacement:
        name = re.sub("(?:" + re.escape(replacement) + "){2,}", lambda _: replacement, name)
    name = _strip_edges(name) or "untitled"
    if sum(_utf8_len(c) for c in name) > max_bytes:
        dot = name.rfind(".")
        ext = name[dot:] if dot > 0 else ""
        ext_bytes = sum(_utf8_len(c) for c in ext)
        body = _strip_edges(_cut(name[:dot], max_bytes - ext_bytes), left=False) if ext and ext_bytes < max_bytes else ""
        name = body + ext if body else _strip_edges(_cut(name, max_bytes), left=False)
        name = name or _cut("untitled", max_bytes)
    # Windows の予約名（最初の '.' の前が予約名なら、そこに '_' を足す）
    stem, dot, rest = name.partition(".")
    if _RESERVED.fullmatch(stem):
        if sum(_utf8_len(c) for c in name) + 1 > max_bytes:
            stem = stem[:-1]
        name = stem + "_" + dot + rest
    return name
