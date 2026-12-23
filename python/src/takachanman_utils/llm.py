"""LLM の出力の取り出し・分割・トークンと費用の目安。"""

from __future__ import annotations

import json
import math
import re
from decimal import Decimal
from typing import Any, List, Optional, Tuple, Union

__all__ = [
    "strip_code_fence",
    "extract_json",
    "chunk_text",
    "estimate_tokens",
    "llm_cost_usd",
]

# 空白は TypeScript の \s と同じ集合にそろえる（言語で結果を変えないため）
_WS = " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_WS_CLASS = "[" + re.escape(_WS) + "]"

_FENCE_OPEN = re.compile(r"[ \t]*(`{3,}|~{3,})([^\n]*)")
# 段落の区切り: 改行のあとに空行（空白だけの行を含む）が 1 つ以上
_PARAGRAPH_END = re.compile(r"\n(?:[ \t\r]*\n)+")
# 文末: 。！？!? の並び、または空白か改行が続く '.'
_SENTENCE_END = re.compile(r"[。！？!?]+|\.(?=" + _WS_CLASS + ")")

Number = Union[int, float]


def _strip(text: str) -> str:
    return text.strip(_WS)


def _find_fence_block(text: str) -> Optional[str]:
    """最初の ``` か ~~~ のコードブロックの中身。無ければ None。"""
    lines = text.split("\n")
    for i, line in enumerate(lines):
        m = _FENCE_OPEN.fullmatch(line[:-1] if line.endswith("\r") else line)
        if m is None:
            continue
        fence, info = m.group(1), m.group(2)
        if fence[0] == "`" and "`" in info:
            continue  # ``` の後ろに ` があるものは 1 行のコード（開きのフェンスではない）
        closing = re.compile(r"[ \t]*" + re.escape(fence[0]) + "{%d,}[ \t]*" % len(fence))
        body = []
        for inner in lines[i + 1 :]:
            if closing.fullmatch(inner[:-1] if inner.endswith("\r") else inner):
                break
            body.append(inner)
        return "\n".join(body).rstrip("\r\n")
    return None


def strip_code_fence(text: str) -> str:
    """最初の ``` か ~~~ のコードブロックの中身を返す。無ければ前後の空白を除いた全体。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    block = _find_fence_block(text)
    return _strip(text) if block is None else block


def _reject_constant(name: str) -> Any:
    raise ValueError(f"JSON ではない値: {name}")


def _try_json(text: str) -> Tuple[bool, Any]:
    try:
        return True, json.loads(text, parse_constant=_reject_constant)
    except ValueError:
        return False, None


def _first_balanced(text: str) -> Optional[str]:
    """最初の '{' か '[' から、文字列の中を飛ばして対応する閉じ括弧までの部分。"""
    starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
    if not starts:
        return None
    start = min(starts)
    closers: List[str] = []
    in_string = False
    escaped = False
    for i in range(start, len(text)):
        c = text[i]
        if in_string:
            if escaped:
                escaped = False
            elif c == "\\":
                escaped = True
            elif c == '"':
                in_string = False
        elif c == '"':
            in_string = True
        elif c == "{" or c == "[":
            closers.append("}" if c == "{" else "]")
        elif c == "}" or c == "]":
            if not closers or closers[-1] != c:
                return None
            closers.pop()
            if not closers:
                return text[start : i + 1]
    return None


def extract_json(text: str) -> Any:
    """全体 → 最初のコードブロック → 最初の括弧の対応、の順に JSON として読み、最初に読めたものを返す。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    ok, value = _try_json(text)
    if ok:
        return value
    block = _find_fence_block(text)
    if block is not None:
        ok, value = _try_json(block)
        if ok:
            return value
    span = _first_balanced(text)
    if span is not None:
        ok, value = _try_json(span)
        if ok:
            return value
    raise ValueError("JSON を読み取れない")


def _as_int(value: Any, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} は整数で渡す: {value!r}")
    if isinstance(value, float) and not value.is_integer():
        raise ValueError(f"{name} は整数で渡す: {value!r}")
    return int(value)


def _split_after(text: str, pattern: "re.Pattern[str]") -> List[str]:
    """区切りの直後で分ける（区切りの文字は前の片に残す）。"""
    pieces = []
    last = 0
    for m in pattern.finditer(text):
        pieces.append(text[last : m.end()])
        last = m.end()
    if last < len(text):
        pieces.append(text[last:])
    return pieces


def _split(text: str, level: int, budget: int) -> List[str]:
    """level 0 は段落、1 は文末、2 は budget 文字ずつで切り、budget 以下の塊に詰める。"""
    whole = _strip(text)
    if not whole:
        return []
    if len(whole) <= budget:
        return [whole]
    if level >= 2:
        parts = (_strip(whole[i : i + budget]) for i in range(0, len(whole), budget))
        return [p for p in parts if p]
    out: List[str] = []
    current = ""
    for piece in _split_after(text, _PARAGRAPH_END if level == 0 else _SENTENCE_END):
        if len(_strip(current + piece)) <= budget:
            current += piece
            continue
        if _strip(current):
            out.append(_strip(current))
        current = ""
        if len(_strip(piece)) <= budget:
            current = piece
        else:
            out.extend(_split(piece, level + 1, budget))
    if _strip(current):
        out.append(_strip(current))
    return out


def chunk_text(text: str, *, max_chars: int = 1000, overlap: int = 0) -> List[str]:
    """長い文章を max_chars コードポイント以下の塊に分ける（段落 → 文末 → 文字数の順で切る）。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    max_chars = _as_int(max_chars, "max_chars")
    overlap = _as_int(overlap, "overlap")
    if max_chars < 1:
        raise ValueError("max_chars は 1 以上")
    if not 0 <= overlap < max_chars:
        raise ValueError("overlap は 0 以上 max_chars 未満")
    bodies = _split(text, 0, max_chars - overlap)
    if overlap == 0:
        return bodies
    chunks: List[str] = []
    for body in bodies:
        if chunks:
            body = _strip(chunks[-1][-overlap:] + body)
        chunks.append(body)
    return chunks


def estimate_tokens(text: str) -> int:
    """トークン数の目安: ASCII の文字数 / 4 の切り上げ + ASCII 以外の文字数（コードポイント）。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    ascii_count = sum(1 for c in text if ord(c) < 128)
    return -(-ascii_count // 4) + (len(text) - ascii_count)


def _scaled(value: Number) -> Tuple[int, int]:
    """数値を 10 進の表記どおりに (整数, 小数の桁数) にする（0.3 → (3, 1)）。"""
    sign, digits, exponent = Decimal(repr(value)).as_tuple()
    mantissa = int("".join(map(str, digits))) * (-1 if sign else 1)
    assert isinstance(exponent, int)
    if exponent >= 0:
        return mantissa * 10**exponent, 0
    return mantissa, -exponent


def _price(value: Any, name: str) -> Number:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        raise ValueError(f"{name} は 0 以上の数値で渡す: {value!r}")
    return value


def llm_cost_usd(
    input_tokens: int,
    output_tokens: int,
    *,
    input_per_mtok: Number,
    output_per_mtok: Number,
    cache_read_tokens: int = 0,
    cache_read_per_mtok: Optional[Number] = None,
) -> float:
    """トークン数と 100 万トークンあたりの単価から費用（ドル）を出す。小数 6 桁に四捨五入。"""
    counts = [_as_int(input_tokens, "input_tokens"), _as_int(output_tokens, "output_tokens"),
              _as_int(cache_read_tokens, "cache_read_tokens")]
    if any(c < 0 for c in counts):
        raise ValueError("トークン数は 0 以上")
    input_price = _scaled(_price(input_per_mtok, "input_per_mtok"))
    prices = [input_price, _scaled(_price(output_per_mtok, "output_per_mtok"))]
    if cache_read_per_mtok is None:
        prices.append((input_price[0], input_price[1] + 1))  # 入力の単価 × 0.1
    else:
        prices.append(_scaled(_price(cache_read_per_mtok, "cache_read_per_mtok")))
    # 誤差の出ないよう整数で計算する: 合計 = total / 10^scale ドル / 100 万
    scale = max(s for _, s in prices)
    total = sum(c * m * 10 ** (scale - s) for c, (m, s) in zip(counts, prices))
    unit = 10**scale
    micro = (2 * total + unit) // (2 * unit)  # 100 万分の 1 ドル単位に四捨五入（値は 0 以上）
    return micro / 10**6
