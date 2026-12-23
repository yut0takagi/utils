"""数値・金額・税・単位。

丸めと税は 10 進の表記をもとに、整数か有理数（Fraction）で誤差なく計算する。
"""

from __future__ import annotations

import math
import re
from decimal import Decimal
from fractions import Fraction
from typing import Any, Sequence, Union

Number = Union[int, float]

# TypeScript の Number.MAX_SAFE_INTEGER。小数で渡された整数はこの範囲だけ受け付ける
_MAX_SAFE = 2**53 - 1
# 無視する空白（言語ごとの \s の差をなくすため明示する）
_SPACES = " \t\n\r\f\v\u3000"


# ---- 入力の確認 ----


def _check_number(value: object, name: str = "value") -> None:
    """int か有限の float でなければ ValueError（bool は数値として扱わない）。"""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} は数値で渡す: {value!r}")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError(f"{name} は有限の数にする: {value!r}")


def _as_int(value: object, name: str) -> int:
    """整数を取り出す。小数の型でも整数の値なら受け付ける（TypeScript の安全な整数の範囲だけ）。"""
    if isinstance(value, bool):
        raise ValueError(f"{name} は整数で渡す: {value!r}")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer() and abs(value) <= _MAX_SAFE:
        return int(value)
    raise ValueError(f"{name} は整数で渡す: {value!r}")


def _as_decimals(value: object, name: str = "decimals") -> int:
    """小数の桁数（0 以上の整数）。"""
    d = _as_int(value, name)
    if d < 0:
        raise ValueError(f"{name} は 0 以上にする: {value!r}")
    return d


# ---- 10 進の表記にもとづく有理数と丸め ----


def _to_fraction(value: Number) -> Fraction:
    """数値を有理数にする。float は repr（最短の 10 進表記）どおりの値として読む。"""
    if isinstance(value, int):
        return Fraction(value)
    return Fraction(Decimal(repr(value)))


def _round_scaled(value: Fraction, digits: int, mode: str) -> int:
    """value × 10^digits を整数に丸める。

    mode は half_up（0.5 は 0 から遠い方へ）・down（0 に向けて）・up（0 から遠い方へ）。
    """
    scaled = value * Fraction(10) ** digits
    sign = -1 if scaled < 0 else 1
    q, r = divmod(abs(scaled.numerator), scaled.denominator)
    if mode == "half_up":
        if 2 * r >= scaled.denominator:
            q += 1
    elif mode == "up":
        if r:
            q += 1
    elif mode != "down":
        raise ValueError(f"丸め方が分からない: {mode!r}")
    return sign * q


def _group3(digits: str) -> str:
    """数字の並びを 3 桁ごとにカンマで区切る（'1234567' → '1,234,567'）。"""
    head = len(digits) % 3 or 3
    parts = [digits[:head]] + [digits[i : i + 3] for i in range(head, len(digits), 3)]
    return ",".join(parts)


def _format_scaled(n: int, decimals: int, *, separate: bool = True) -> str:
    """n / 10^decimals を小数 decimals 桁の文字列にする。0 には符号を付けない。"""
    sign = "-" if n < 0 else ""
    s = str(abs(n)).rjust(decimals + 1, "0")
    if decimals > 0:
        int_part, frac = s[:-decimals], s[-decimals:]
    else:
        int_part, frac = s, ""
    if separate:
        int_part = _group3(int_part)
    return sign + int_part + ("." + frac if frac else "")


def _strip_zeros(text: str) -> str:
    """小数部の末尾の 0 と、残らなければ小数点も落とす。"""
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


# ---- 書式 ----


def format_number(value: Number, *, decimals: int = 0) -> str:
    """3 桁区切りの数値文字列にする（decimals 桁に四捨五入して 0 埋め）。"""
    _check_number(value)
    d = _as_decimals(decimals)
    return _format_scaled(_round_scaled(_to_fraction(value), d, "half_up"), d)


def format_yen(value: Number, *, style: str = "symbol") -> str:
    """金額を「¥1,234」（symbol）か「1,234円」（suffix）にする。小数は四捨五入する。"""
    _check_number(value)
    if style not in ("symbol", "suffix"):
        raise ValueError(f"style は 'symbol' か 'suffix': {style!r}")
    n = _round_scaled(_to_fraction(value), 0, "half_up")
    sign = "-" if n < 0 else ""
    body = _group3(str(abs(n)))
    return f"{sign}¥{body}" if style == "symbol" else f"{sign}{body}円"


def format_kanji_units(value: int) -> str:
    """大きな整数を「1億2,345万6,789」のように万・億・兆・京で区切る。"""
    v = _as_int(value, "value")
    if v == 0:
        return "0"
    sign = "-" if v < 0 else ""
    v = abs(v)
    groups: list[tuple[int, str]] = []
    for unit in ("", "万", "億", "兆"):
        v, g = divmod(v, 10000)
        groups.append((g, unit))
    # 京より上の単位は使わず、京の前に残りをすべて置く
    groups.append((v, "京"))
    return sign + "".join(f"{_group3(str(g))}{unit}" for g, unit in reversed(groups) if g)


_COMPACT_UNITS = ((10**4, "万"), (10**8, "億"), (10**12, "兆"))


def format_compact_ja(value: Number, *, decimals: int = 1) -> str:
    """「1.2万」「3.4億」のような短い表記にする。1 万未満は format_number と同じ。"""
    _check_number(value)
    d = _as_decimals(decimals)
    x = _to_fraction(value)
    sign = "-" if x < 0 else ""
    a = abs(x)
    if a < 10**4:
        n = _round_scaled(a, 0, "half_up")
        if n < 10**4:
            return (sign if n else "") + _group3(str(n))
        # 四捨五入で 1 万に達したら万で表す
    index = 0
    while index + 1 < len(_COMPACT_UNITS) and a >= _COMPACT_UNITS[index + 1][0]:
        index += 1
    while True:
        base, name = _COMPACT_UNITS[index]
        n = _round_scaled(a / base, d, "half_up")
        # 四捨五入で次の単位の 1 に達したら単位を上げる（兆が最大）
        if n >= 10**4 * 10**d and index + 1 < len(_COMPACT_UNITS):
            index += 1
            continue
        return sign + _strip_zeros(_format_scaled(n, d)) + name


def format_percent(ratio: Number, *, decimals: int = 1) -> str:
    """比率を「12.3%」にする（100 倍して decimals 桁に四捨五入）。"""
    _check_number(ratio, "ratio")
    d = _as_decimals(decimals)
    return _format_scaled(_round_scaled(_to_fraction(ratio) * 100, d, "half_up"), d) + "%"


_BYTE_UNITS = ("B", "KB", "MB", "GB", "TB", "PB")


def format_bytes(value: Number, *, decimals: int = 1) -> str:
    """バイト数を「1.5 MB」のように 1024 区切りの単位で表す。"""
    _check_number(value)
    d = _as_decimals(decimals)
    if value < 0:
        raise ValueError(f"value は 0 以上にする: {value!r}")
    a = _to_fraction(value)
    index = 0
    while index + 1 < len(_BYTE_UNITS) and a >= 1024 ** (index + 1):
        index += 1
    while True:
        n = _round_scaled(a / 1024**index, d, "half_up")
        # 四捨五入で 1024 に達したら次の単位に上げる
        if n >= 1024 * 10**d and index + 1 < len(_BYTE_UNITS):
            index += 1
            continue
        break
    text = _format_scaled(n, d, separate=False)
    if d > 0 and n % 10**d == 0:
        text = text.split(".")[0]
    return f"{text} {_BYTE_UNITS[index]}"


_BYTES_PATTERN = re.compile(r"([0-9]+(?:\.[0-9]+)?)([A-Za-z]*)")
_BYTE_POWERS = {
    "": 0,
    "b": 0,
    **{f"{p}{suffix}": i + 1 for i, p in enumerate("kmgtp") for suffix in ("", "b", "ib")},
}


def parse_bytes(text: str) -> int:
    """「1.5MB」などをバイト数（切り捨ての整数）にする。単位はどれも 1024 区切り。"""
    if not isinstance(text, str):
        raise ValueError(f"text は文字列で渡す: {text!r}")
    s = "".join(ch for ch in text if ch not in _SPACES)
    m = _BYTES_PATTERN.fullmatch(s)
    if not m or m.group(2).lower() not in _BYTE_POWERS:
        raise ValueError(f"バイト数として読めない: {text!r}")
    amount = Fraction(m.group(1)) * 1024 ** _BYTE_POWERS[m.group(2).lower()]
    return amount.numerator // amount.denominator


# ---- 丸め・金額・税 ----


def round_half_up(value: Number, *, digits: int = 0) -> Number:
    """四捨五入する（0.5 は 0 から遠い方へ）。digits<=0 なら int を返す。"""
    _check_number(value)
    dg = _as_int(digits, "digits")
    n = _round_scaled(_to_fraction(value), dg, "half_up")
    if dg <= 0:
        return n * 10 ** (-dg)
    return n / 10**dg


_YEN_MODES = {"floor": "down", "ceil": "up", "round": "half_up"}


def _yen_mode(mode: object) -> str:
    if not isinstance(mode, str) or mode not in _YEN_MODES:
        raise ValueError(f"mode は 'floor' 'ceil' 'round' のどれか: {mode!r}")
    return _YEN_MODES[mode]


def _rate(rate: object) -> Fraction:
    _check_number(rate, "rate")
    if rate < 0:  # type: ignore[operator]
        raise ValueError(f"rate は 0 以上にする: {rate!r}")
    return _to_fraction(rate)  # type: ignore[arg-type]


def round_yen(value: Number, *, mode: str = "floor") -> int:
    """円未満を丸める。floor は 0 に向けて切り捨て、ceil は 0 から遠い方へ切り上げ、round は四捨五入。"""
    m = _yen_mode(mode)
    _check_number(value)
    return _round_scaled(_to_fraction(value), 0, m)


def tax_included(price: Number, *, rate: Number = 10, mode: str = "floor") -> int:
    """税抜価格から税込価格を出す（price × (100 + rate) / 100 を round_yen(mode) で丸める）。"""
    m = _yen_mode(mode)
    _check_number(price, "price")
    r = _rate(rate)
    return _round_scaled(_to_fraction(price) * (100 + r) / 100, 0, m)


def tax_excluded(price: Number, *, rate: Number = 10, mode: str = "floor") -> int:
    """税込価格から税抜価格を出す（price × 100 / (100 + rate) を round_yen(mode) で丸める）。"""
    m = _yen_mode(mode)
    _check_number(price, "price")
    r = _rate(rate)
    return _round_scaled(_to_fraction(price) * 100 / (100 + r), 0, m)


def split_amount(total: int, count: int) -> list[int]:
    """金額を count 人で割り、端数を先頭から 1 ずつ配る（合計は total に一致）。"""
    t = _as_int(total, "total")
    c = _as_int(count, "count")
    if c < 1:
        raise ValueError(f"count は 1 以上にする: {count!r}")
    sign = -1 if t < 0 else 1
    base, rest = divmod(abs(t), c)
    return [sign * (base + (1 if i < rest else 0)) for i in range(c)]


# ---- 計算 ----


def pct_change(old: Number, new: Number) -> float | None:
    """増減率 (new − old) / |old| を返す。old が 0 なら None。"""
    _check_number(old, "old")
    _check_number(new, "new")
    if old == 0:
        return None
    return (new - old) / abs(old) + 0.0


def safe_divide(a: Number, b: Number, *, default: Any = None) -> Any:
    """a / b を返す。b が 0 なら default。"""
    _check_number(a, "a")
    _check_number(b, "b")
    if b == 0:
        return default
    return a / b + 0.0


def clamp(value: Number, low: Number, high: Number) -> Number:
    """value を low 以上 high 以下に収める。low > high はエラー。"""
    _check_number(value)
    _check_number(low, "low")
    _check_number(high, "high")
    if low > high:
        raise ValueError(f"low が high より大きい: {low!r} > {high!r}")
    return min(max(value, low), high)


def percentile(values: Sequence[Number], p: Number) -> float:
    """パーセンタイル（Excel の PERCENTILE.INC と同じ線形補間）。p は 0〜100。"""
    if isinstance(values, (str, bytes)) or not isinstance(values, Sequence):
        raise ValueError(f"values は数値のリストで渡す: {values!r}")
    if not values:
        raise ValueError("values が空")
    for v in values:
        _check_number(v, "values の要素")
    _check_number(p, "p")
    if not 0 <= p <= 100:
        raise ValueError(f"p は 0〜100: {p!r}")
    xs = sorted(float(v) for v in values)
    n = len(xs)
    h = (n - 1) * p / 100
    lo = math.floor(h)
    if lo >= n - 1:
        return xs[n - 1] + 0.0
    return xs[lo] + (h - lo) * (xs[lo + 1] - xs[lo]) + 0.0


def bq_query_cost_yen(bytes_processed: Number, *, usd_per_tib: Number = 6.25, jpy_per_usd: Number = 150) -> float:
    """BigQuery のスキャン量からオンデマンド料金の目安（円・小数 2 桁に四捨五入）を出す。"""
    _check_number(bytes_processed, "bytes_processed")
    _check_number(usd_per_tib, "usd_per_tib")
    _check_number(jpy_per_usd, "jpy_per_usd")
    if bytes_processed < 0 or usd_per_tib < 0 or jpy_per_usd < 0:
        raise ValueError("bytes_processed・usd_per_tib・jpy_per_usd は 0 以上にする")
    cost = _to_fraction(bytes_processed) * _to_fraction(usd_per_tib) * _to_fraction(jpy_per_usd) / 2**40
    return _round_scaled(cost, 2, "half_up") / 100


# ---- 日本語の数値表記を読む ----

_NEGATIVE_SIGNS = "-−－▲△"
_YEN_SIGNS = "¥￥"
_FULLWIDTH = str.maketrans("０１２３４５６７８９，．", "0123456789,.")
_JA_TOKEN = re.compile(r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?|[千万億兆]")
_BIG_UNITS = {"万": 4, "億": 8, "兆": 12}


def _parse_ja_body(body: str, text: str) -> Fraction:
    """「3億5000万」「1.2万」「2千」のような本体を有理数にする。"""
    tokens: list[str] = []
    pos = 0
    while pos < len(body):
        m = _JA_TOKEN.match(body, pos)
        if not m:
            raise ValueError(f"数値として読めない: {text!r}")
        tokens.append(m.group(0))
        pos = m.end()
    total = Fraction(0)
    group = Fraction(0)  # 万未満のまとまり
    has_group = False  # group に数が入ったか
    used_sen = False  # group の中で千を使ったか
    pending: Fraction | None = None  # 単位がまだ付いていない数
    last_big = 99
    seen_number = False
    for tok in tokens:
        if tok == "千":
            if pending is None or used_sen:
                raise ValueError(f"千の前に数が無いか、千が重なっている: {text!r}")
            group += pending * 1000
            pending, used_sen, has_group = None, True, True
        elif tok in _BIG_UNITS:
            power = _BIG_UNITS[tok]
            if power >= last_big:
                raise ValueError(f"単位の順番がおかしい: {text!r}")
            if pending is not None:
                group += pending
                pending, has_group = None, True
            if not has_group:
                raise ValueError(f"{tok}の前に数が無い: {text!r}")
            total += group * 10**power
            group, has_group, used_sen, last_big = Fraction(0), False, False, power
        else:
            if pending is not None:
                raise ValueError(f"数値として読めない: {text!r}")
            pending = Fraction(tok.replace(",", ""))
            seen_number = True
    if pending is not None:
        group += pending
    if not seen_number:
        raise ValueError(f"数が無い: {text!r}")
    return total + group


def parse_number_ja(text: str) -> Number:
    """「¥1,234」「1.2万」「△500」「3億5000万」などを数値にする。整数なら int、そうでなければ float。"""
    if not isinstance(text, str):
        raise ValueError(f"text は文字列で渡す: {text!r}")
    s = text.translate(_FULLWIDTH).strip(_SPACES)
    negative = False
    if s[:1] and s[0] in _NEGATIVE_SIGNS:
        negative = True
        s = s[1:].lstrip(_SPACES)
    if s[:1] and s[0] in _YEN_SIGNS:
        s = s[1:].lstrip(_SPACES)
        if s[:1] and s[0] in _NEGATIVE_SIGNS:
            if negative:
                raise ValueError(f"符号が重なっている: {text!r}")
            negative = True
            s = s[1:].lstrip(_SPACES)
    if s.endswith("円"):
        s = s[:-1].rstrip(_SPACES)
    if not s:
        raise ValueError(f"数が無い: {text!r}")
    value = _parse_ja_body(s, text)
    if negative:
        value = -value
    if value.denominator == 1:
        return int(value)
    return float(value)
