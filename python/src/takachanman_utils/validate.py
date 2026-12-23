"""入力の確認と正規化（メール・URL・郵便番号・電話・JAN・法人番号・UUID・真偽値）。"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Optional, Sequence

__all__ = [
    "is_valid_email",
    "is_valid_url",
    "normalize_zip",
    "normalize_phone_jp",
    "is_valid_jan",
    "jan_check_digit",
    "is_valid_corporate_number",
    "is_valid_uuid",
    "parse_bool",
]

# 空白は TypeScript の \s と同じ集合にそろえる（言語で結果を変えないため）
_WS = " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_WS_CLASS = "[" + re.escape(_WS) + "]"
# 区切りとして受け付けるハイフンのたぐい
_HYPHENS = "-‐‑‒–—―−ー－ｰ"
_FULLWIDTH_DIGITS = {0xFF10 + i: str(i) for i in range(10)}

_EMAIL_LOCAL = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*"
_EMAIL_DOMAIN = r"(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}"
_EMAIL = re.compile(_EMAIL_LOCAL + "@" + _EMAIL_DOMAIN)
_URL_HEAD = re.compile(r"([A-Za-z][A-Za-z0-9+.\-]*)://([^/?#]*)")
_UUID = re.compile(r"[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}")
_DIGITS = re.compile(r"[0-9]+")

_TRUE_WORDS = {"true", "yes", "y", "on", "1", "はい", "有", "あり", "○"}
_FALSE_WORDS = {"false", "no", "n", "off", "0", "いいえ", "無", "なし", "×"}


def _is_digits(text: str, *lengths: int) -> bool:
    return len(text) in lengths and _DIGITS.fullmatch(text) is not None


def is_valid_email(text: Any) -> bool:
    """メールアドレスの形か（@ が 1 つ・使える文字・全体 254 文字以下）。"""
    if not isinstance(text, str) or len(text) > 254:
        return False
    return _EMAIL.fullmatch(text) is not None


def is_valid_url(text: Any, *, schemes: Sequence[str] = ("http", "https")) -> bool:
    """スキームが schemes にあり、'//' の後にホストがある URL か。空白を含むものは不可。"""
    if not isinstance(text, str) or re.search(_WS_CLASS, text):
        return False
    if isinstance(schemes, str) or not isinstance(schemes, (list, tuple)):
        return False
    if not all(isinstance(s, str) for s in schemes):
        return False
    m = _URL_HEAD.match(text)
    if m is None or m.group(1).lower() not in {s.lower() for s in schemes}:
        return False
    authority = m.group(2)
    hostport = authority[authority.rfind("@") + 1 :]
    if hostport.startswith("["):
        end = hostport.find("]")
        if end < 0:
            return False
        host, rest = hostport[1:end], hostport[end + 1 :]
        if rest and re.fullmatch(r":[0-9]*", rest) is None:
            return False
    else:
        host, sep, port = hostport.partition(":")
        if sep and re.fullmatch(r"[0-9]*", port) is None:
            return False
    return host != ""


def normalize_zip(text: str) -> str:
    """郵便番号を '123-4567' にそろえる。〒・全角数字・各種ハイフン・空白を受け付ける。"""
    if not isinstance(text, str):
        raise ValueError("郵便番号は文字列で渡す")
    digits = re.sub("[〒" + re.escape(_HYPHENS + _WS) + "]", "", text.translate(_FULLWIDTH_DIGITS))
    if not _is_digits(digits, 7):
        raise ValueError(f"郵便番号が 7 桁の数字ではない: {text!r}")
    return f"{digits[:3]}-{digits[3:]}"


def normalize_phone_jp(text: str) -> str:
    """日本の電話番号を数字だけにそろえる。'+81' は '0' にし、0 始まり（2 桁目は 1〜9）の 10 桁か 11 桁でなければエラー。"""
    if not isinstance(text, str):
        raise ValueError("電話番号は文字列で渡す")
    s = text.translate(_FULLWIDTH_DIGITS).replace("＋", "+")
    s = re.sub("[" + re.escape(_HYPHENS + _WS + "()（）") + "]", "", s)
    if s.startswith("+81"):
        # '+81(0)3-…' のように国内用の 0 が残っていても 0 は 1 つにする
        s = "0" + s[3:].removeprefix("0")
    if re.fullmatch(r"0[1-9][0-9]{8,9}", s) is None:
        raise ValueError(f"日本の電話番号ではない: {text!r}")
    return s


def jan_check_digit(text: str) -> int:
    """JAN コードのチェックデジット（モジュラス 10・ウェイト 3:1）。7 桁か 12 桁の数字の文字列を渡す。"""
    if not isinstance(text, str) or not _is_digits(text, 7, 12):
        raise ValueError(f"JAN のチェックデジットは 7 桁か 12 桁の数字から求める: {text!r}")
    # チェックデジットのすぐ左の桁から順に ×3, ×1, ×3, …
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(text)))
    return (10 - total % 10) % 10


def is_valid_jan(text: Any) -> bool:
    """8 桁か 13 桁の JAN コードで、チェックデジットが合うか。"""
    if not isinstance(text, str) or not _is_digits(text, 8, 13):
        return False
    return jan_check_digit(text[:-1]) == int(text[-1])


def is_valid_corporate_number(text: Any) -> bool:
    """法人番号（13 桁）の先頭の検査用数字が 9 − (Σ Pn×Qn mod 9) と一致するか。"""
    if not isinstance(text, str) or not _is_digits(text, 13):
        return False
    # Pn は基礎番号の最下位を 1 桁目とした n 桁目、Qn は n が奇数なら 1・偶数なら 2
    total = sum(int(d) * (1 if n % 2 == 1 else 2) for n, d in enumerate(reversed(text[1:]), start=1))
    return 9 - total % 9 == int(text[0])


def is_valid_uuid(text: Any, *, version: Optional[int] = None) -> bool:
    """8-4-4-4-12 桁の 16 進の UUID か。version を渡すと版と variant も確かめる。"""
    if not isinstance(text, str) or _UUID.fullmatch(text) is None:
        return False
    if version is None:
        return True
    if isinstance(version, bool) or not isinstance(version, int):
        return False
    return int(text[14], 16) == version and text[19].lower() in "89ab"


def parse_bool(value: Any, *, default: Optional[bool] = None) -> bool:
    """'yes'・'はい'・1 などを真偽値にする。読めなければ default、default も None ならエラー。"""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        if value == 1:
            return True
        if value == 0:
            return False
    elif isinstance(value, str):
        word = unicodedata.normalize("NFKC", value).strip(_WS).lower()
        if word in _TRUE_WORDS:
            return True
        if word in _FALSE_WORDS:
            return False
    if default is not None:
        return default
    raise ValueError(f"真偽値として読めない: {value!r}")
