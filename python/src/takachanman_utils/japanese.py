"""日本語の文字の変換・幅・漢数字。"""

from __future__ import annotations

import re
import unicodedata

__all__ = [
    "to_halfwidth",
    "to_fullwidth",
    "halfwidth_kana_to_fullwidth",
    "hiragana_to_katakana",
    "katakana_to_hiragana",
    "normalize_ja",
    "contains_japanese",
    "display_width",
    "truncate_width",
    "count_chars",
    "kanji_to_int",
    "int_to_kanji",
]

# ---- 全角・半角 ----------------------------------------------------------


def to_halfwidth(text: str) -> str:
    """全角の英数字・記号（U+FF01〜FF5E）と全角空白を半角にする。"""
    out = []
    for ch in text:
        cp = ord(ch)
        if 0xFF01 <= cp <= 0xFF5E:
            out.append(chr(cp - 0xFEE0))
        elif cp == 0x3000:
            out.append(" ")
        else:
            out.append(ch)
    return "".join(out)


def to_fullwidth(text: str) -> str:
    """半角の英数字・記号（U+0021〜007E）と半角空白を全角にする。"""
    out = []
    for ch in text:
        cp = ord(ch)
        if 0x21 <= cp <= 0x7E:
            out.append(chr(cp + 0xFEE0))
        elif cp == 0x20:
            out.append("\u3000")
        else:
            out.append(ch)
    return "".join(out)


# U+FF61〜FF9F を順に全角にした文字。最後の 2 つは単独の濁点・半濁点
_HALF_KANA = "。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜"
# 濁点・半濁点と合成できる文字（Unicode の正準合成があるもの）
_DAKUTEN = {**{c: chr(ord(c) + 1) for c in "カキクケコサシスセソタチツテトハヒフヘホ"}, "ウ": "ヴ", "ワ": "ヷ", "ヲ": "ヺ"}
_HANDAKUTEN = {c: chr(ord(c) + 2) for c in "ハヒフヘホ"}


def halfwidth_kana_to_fullwidth(text: str) -> str:
    """半角カタカナを全角にし、直前の半角カナと濁点・半濁点を合成する。"""
    out: list[str] = []
    can_compose = False  # 直前の文字が半角カナから来て、まだ合成していないか
    for ch in text:
        cp = ord(ch)
        if not 0xFF61 <= cp <= 0xFF9F:
            out.append(ch)
            can_compose = False
            continue
        full = _HALF_KANA[cp - 0xFF61]
        if full in ("゛", "゜"):
            table = _DAKUTEN if full == "゛" else _HANDAKUTEN
            if can_compose and out[-1] in table:
                out[-1] = table[out[-1]]
            else:
                out.append(full)
            can_compose = False
            continue
        out.append(full)
        can_compose = True
    return "".join(out)


# ---- ひらがな・カタカナ --------------------------------------------------


def hiragana_to_katakana(text: str) -> str:
    """ひらがな（U+3041〜3096・ゝゞ）をカタカナにする。"""
    out = []
    for ch in text:
        cp = ord(ch)
        if 0x3041 <= cp <= 0x3096 or cp in (0x309D, 0x309E):
            out.append(chr(cp + 0x60))
        else:
            out.append(ch)
    return "".join(out)


def katakana_to_hiragana(text: str) -> str:
    """カタカナ（U+30A1〜30F6・ヽヾ）をひらがなにする。"""
    out = []
    for ch in text:
        cp = ord(ch)
        if 0x30A1 <= cp <= 0x30F6 or cp in (0x30FD, 0x30FE):
            out.append(chr(cp - 0x60))
        else:
            out.append(ch)
    return "".join(out)


# ---- 正規化・判定 --------------------------------------------------------

_HYPHENS = re.compile("[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]")
_SPACES = re.compile("[ \t]+")


def normalize_ja(text: str) -> str:
    """NFKC・ハイフンの統一・空白の圧縮で、検索や比較に向く形にそろえる。"""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = unicodedata.normalize("NFKC", text)
    text = _HYPHENS.sub("-", text)
    lines = [_SPACES.sub(" ", line).strip(" ") for line in text.split("\n")]
    while lines and lines[0] == "":
        lines.pop(0)
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def _is_japanese_char(cp: int) -> bool:
    return (
        0x3040 <= cp <= 0x309F
        or 0x30A0 <= cp <= 0x30FF
        or 0x31F0 <= cp <= 0x31FF
        or 0xFF66 <= cp <= 0xFF9F
        or 0x4E00 <= cp <= 0x9FFF
        or 0x3400 <= cp <= 0x4DBF
        or 0xF900 <= cp <= 0xFAFF
        or cp in (0x3005, 0x3006)
    )


def contains_japanese(text: str) -> bool:
    """ひらがな・カタカナ・漢字・々〆ヶ のどれかを含むか。"""
    return any(_is_japanese_char(ord(ch)) for ch in text)


# ---- 幅と文字数 ----------------------------------------------------------


def _char_width(ch: str) -> int:
    if unicodedata.category(ch) in ("Mn", "Me", "Cc"):
        return 0
    if unicodedata.east_asian_width(ch) in ("W", "F"):
        return 2
    return 1


def display_width(text: str) -> int:
    """等幅表示での幅（W・F は 2、結合文字と制御文字は 0、ほかは 1）。"""
    return sum(_char_width(ch) for ch in text)


def _check_int(value: object, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} は整数で指定する: {value!r}")
    return value


def truncate_width(text: str, width: int, *, ellipsis: str = "…") -> str:
    """表示幅が width を超えるなら、ellipsis を含めて width 以下に切り詰める。"""
    width = _check_int(width, "width")
    ellipsis_width = display_width(ellipsis)
    if width < ellipsis_width:
        raise ValueError(f"width（{width}）が ellipsis の幅（{ellipsis_width}）より小さい")
    if display_width(text) <= width:
        return text
    limit = width - ellipsis_width
    used = 0
    end = 0
    for i, ch in enumerate(text):
        used += _char_width(ch)
        if used > limit:
            break
        end = i + 1
    return text[:end] + ellipsis


_WHITESPACE = frozenset(" \u3000\t\n\r")


def count_chars(text: str, *, ignore_whitespace: bool = False) -> int:
    """コードポイントで文字数を数える（\\r\\n は 1 文字）。"""
    text = text.replace("\r\n", "\n")
    if ignore_whitespace:
        return sum(1 for ch in text if ch not in _WHITESPACE)
    return len(text)


# ---- 漢数字 --------------------------------------------------------------

_DIGITS = {"〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "壱": 1, "弐": 2, "参": 3}
_SMALL_UNITS = {"十": 10, "拾": 10, "百": 100, "千": 1000}
_BIG_UNITS = {"万": 10**4, "萬": 10**4, "億": 10**8, "兆": 10**12, "京": 10**16}
_LIMIT = 10**20


def _parse_section(tokens: list[tuple[str, int]], text: str) -> int:
    """大きい単位で区切った 1 区切り（0〜9999 か、位取りの並び）を読む。"""
    if all(kind == "d" for kind, _ in tokens):
        value = 0
        for _, digit in tokens:
            value = value * 10 + digit
        return value
    total = 0
    last_unit = 10**4
    pending: int | None = None
    for kind, value in tokens:
        if kind == "d":
            if pending is not None or value == 0:
                raise ValueError(f"漢数字として読めない: {text!r}")
            pending = value
            continue
        if value >= last_unit:
            raise ValueError(f"漢数字として読めない: {text!r}")
        total += (1 if pending is None else pending) * value
        last_unit = value
        pending = None
    return total + (pending or 0)


def kanji_to_int(text: str) -> int:
    """漢数字（位取りの並び・大字を含む）を整数にする。"""
    if not isinstance(text, str) or text == "":
        raise ValueError(f"漢数字として読めない: {text!r}")
    total = 0
    last_big = _LIMIT
    used_big = False
    section: list[tuple[str, int]] = []
    for ch in text:
        if ch in _DIGITS:
            section.append(("d", _DIGITS[ch]))
        elif ch in _SMALL_UNITS:
            section.append(("s", _SMALL_UNITS[ch]))
        elif ch in _BIG_UNITS:
            unit = _BIG_UNITS[ch]
            if not section or unit >= last_big:
                raise ValueError(f"漢数字として読めない: {text!r}")
            value = _parse_section(section, text)
            if not 0 < value < 10**4:
                raise ValueError(f"漢数字として読めない: {text!r}")
            total += value * unit
            last_big = unit
            used_big = True
            section = []
        else:
            raise ValueError(f"漢数字として読めない: {text!r}")
    if section:
        value = _parse_section(section, text)
        if used_big and value >= 10**4:
            raise ValueError(f"漢数字として読めない: {text!r}")
        total += value
    if total >= _LIMIT:
        raise ValueError(f"10^20 以上は扱わない: {text!r}")
    return total


_KANJI_DIGITS = "〇一二三四五六七八九"


def _section_to_kanji(n: int) -> str:
    out = []
    for unit, name in ((1000, "千"), (100, "百"), (10, "十")):
        d = n // unit % 10
        if d:
            out.append(("" if d == 1 else _KANJI_DIGITS[d]) + name)
    if n % 10:
        out.append(_KANJI_DIGITS[n % 10])
    return "".join(out)


def int_to_kanji(n: int) -> str:
    """0 以上 10^20 未満の整数を漢数字にする（十百千の前の一は付けず、万以上の前には付ける）。"""
    n = _check_int(n, "n")
    if not 0 <= n < _LIMIT:
        raise ValueError(f"0 以上 10^20 未満の整数だけを扱う: {n}")
    if n == 0:
        return "〇"
    out = []
    for unit, name in ((10**16, "京"), (10**12, "兆"), (10**8, "億"), (10**4, "万"), (1, "")):
        section = n // unit % 10**4
        if section:
            out.append(_section_to_kanji(section) + name)
    return "".join(out)
