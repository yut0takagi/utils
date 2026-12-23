"""文字列の整形（slug・切り詰め・大文字小文字の書き方・HTML・伏せ字）。"""

from __future__ import annotations

import re
import unicodedata

__all__ = [
    "slugify",
    "truncate",
    "to_snake_case",
    "to_camel_case",
    "to_kebab_case",
    "strip_html",
    "escape_html",
    "mask",
    "redact_secrets",
]


def _check_int(value: object, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} は整数で指定する: {value!r}")
    return value


_ALNUM_RUN = re.compile(r"[a-z0-9]+")


def slugify(text: str, *, separator: str = "-") -> str:
    """アクセント記号を落として小文字にし、英数字の並びを separator でつなぐ。"""
    decomposed = unicodedata.normalize("NFKD", text)
    without_marks = "".join(ch for ch in decomposed if not unicodedata.category(ch).startswith("M"))
    return separator.join(_ALNUM_RUN.findall(without_marks.lower()))


def truncate(text: str, length: int, *, ellipsis: str = "…") -> str:
    """コードポイントで数え、ellipsis を含めて length 以下に切り詰める。"""
    length = _check_int(length, "length")
    if length < len(ellipsis):
        raise ValueError(f"length（{length}）が ellipsis の長さ（{len(ellipsis)}）より小さい")
    if len(text) <= length:
        return text
    return text[: length - len(ellipsis)] + ellipsis


# ---- 単語の切り方（snake・camel・kebab で共通） ----


def _kind(ch: str) -> str:
    """U: 大文字、l: 小文字、d: 数字、o: 大文字小文字の無い文字、空文字: 区切り。"""
    category = unicodedata.category(ch)
    if category in ("Lu", "Lt"):
        return "U"
    if category == "Ll":
        return "l"
    if category[0] == "N":
        return "d"
    if category[0] in ("L", "M"):
        return "o"
    return ""


def _split_words(text: str) -> list[str]:
    """文字・数字以外で区切り、さらに大文字の前（HTTPServer は HTTP|Server）で区切る。"""
    chars = list(text)
    kinds = [_kind(ch) for ch in chars]
    words: list[str] = []
    current: list[str] = []
    for i, ch in enumerate(chars):
        kind = kinds[i]
        if not kind:
            if current:
                words.append("".join(current))
                current = []
            continue
        if current and kind == "U":
            prev = kinds[i - 1]
            nxt = kinds[i + 1] if i + 1 < len(chars) else ""
            if prev != "U" or nxt == "l":
                words.append("".join(current))
                current = []
        current.append(ch)
    if current:
        words.append("".join(current))
    return words


def to_snake_case(text: str) -> str:
    """snake_case にする（userId → user_id）。"""
    return "_".join(w.lower() for w in _split_words(text))


def to_kebab_case(text: str) -> str:
    """kebab-case にする（userId → user-id）。"""
    return "-".join(w.lower() for w in _split_words(text))


def to_camel_case(text: str) -> str:
    """camelCase にする（user_id → userId）。"""
    words = _split_words(text)
    if not words:
        return ""
    return words[0].lower() + "".join(w[:1].upper() + w[1:].lower() for w in words[1:])


# ---- HTML ----

_ATTRS = r"""(?:[^>"']|"[^"]*"|'[^']*')*"""
_COMMENT = re.compile(r"<!--[\s\S]*?(?:-->|(?![\s\S]))")
_SCRIPT_STYLE = re.compile(
    rf"<script\b{_ATTRS}>[\s\S]*?(?:</script\s*>|(?![\s\S]))|<style\b{_ATTRS}>[\s\S]*?(?:</style\s*>|(?![\s\S]))",
    re.IGNORECASE,
)
_BR = re.compile(rf"<br\b{_ATTRS}>", re.IGNORECASE)
_BLOCK_END = re.compile(r"</(?:p|div|li|tr|h[1-6])\s*>", re.IGNORECASE)
_TAG = re.compile(rf"</?[A-Za-z]{_ATTRS}>|<![^>]*>|<\?[^>]*>")
_ENTITY = re.compile(r"&(?:(amp|lt|gt|quot|apos|nbsp)|#([0-9]+)|#[xX]([0-9A-Fa-f]+));")
_NAMED = {"amp": "&", "lt": "<", "gt": ">", "quot": '"', "apos": "'", "nbsp": "\u00a0"}
_BLANK_LINE = re.compile("[ \t\f\v\u00a0\u3000]*")
_TRIM = " \t\n\f\v\u00a0\u3000"


def _decode_entity(m: re.Match[str]) -> str:
    name, dec, hexa = m.groups()
    if name:
        return _NAMED[name]
    cp = int(dec) if dec else int(hexa, 16)
    if 0 < cp <= 0x10FFFF and not 0xD800 <= cp <= 0xDFFF:
        return chr(cp)
    return m.group(0)


def strip_html(html: str) -> str:
    """HTML のタグを除いて文字だけにする（script・style は中身ごと除き、改行を残す）。"""
    text = _COMMENT.sub("", html)
    text = _SCRIPT_STYLE.sub("", text)
    text = _BR.sub("\n", text)
    text = _BLOCK_END.sub("\n", text)
    text = _TAG.sub("", text)
    text = _ENTITY.sub(_decode_entity, text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    out: list[str] = []
    blanks: list[str] = []  # 続いている空行（空白だけの行を含む）
    for line in text.split("\n"):
        if _BLANK_LINE.fullmatch(line):
            blanks.append(line)
            continue
        out.extend(_squeeze(blanks))
        blanks = []
        out.append(line)
    out.extend(_squeeze(blanks))
    return "\n".join(out).strip(_TRIM)


def _squeeze(blanks: list[str]) -> list[str]:
    """続く空行（空白だけの行を含む）は、何行あっても空の行 1 行にまとめる。"""
    return [""] if blanks else []


def escape_html(text: str) -> str:
    """& < > " ' を実体参照にする。"""
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&#39;")
    )


# ---- 伏せ字 ----


def mask(text: str, *, keep_last: int = 4, char: str = "*") -> str:
    """末尾 keep_last 文字だけ残して char で伏せる（長さは変えない）。"""
    keep_last = _check_int(keep_last, "keep_last")
    if keep_last < 0:
        raise ValueError(f"keep_last は 0 以上で指定する: {keep_last}")
    if len(char) != 1:
        raise ValueError(f"char は 1 文字で指定する: {char!r}")
    n = len(text)
    if n <= keep_last:
        return char * n
    return char * (n - keep_last) + text[n - keep_last :]


_B = r"(?<![A-Za-z0-9_])"  # 英数字の途中から始まらない
_SECRET = re.compile(
    r"-----BEGIN[A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END[A-Z0-9 ]*PRIVATE KEY-----|(?![\s\S]))"
    r"|https://hooks\.slack\.com/(?:services|workflows|triggers)/[A-Za-z0-9_/-]+"
    rf"|{_B}xox[a-z]-[A-Za-z0-9-]{{10,}}"
    rf"|{_B}xapp-[A-Za-z0-9-]{{10,}}"
    rf"|{_B}sk-[A-Za-z0-9_-]{{20,}}"
    rf"|{_B}gh[pousr]_[A-Za-z0-9]{{36,}}"
    rf"|{_B}github_pat_[A-Za-z0-9_]{{22,}}"
    rf"|{_B}AIza[0-9A-Za-z_-]{{35}}"
    rf"|{_B}(?:AKIA|ASIA)[0-9A-Z]{{16}}"
    rf"|{_B}eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*"
    rf"|{_B}([Bb][Ee][Aa][Rr][Ee][Rr][ \t]+)[A-Za-z0-9._~+/-]+=*"
)


def redact_secrets(text: str, *, replacement: str = "[REDACTED]") -> str:
    """API キー・トークン・秘密鍵・Bearer の値を replacement に置き換える。"""
    return _SECRET.sub(lambda m: (m.group(1) or "") + replacement, text)
