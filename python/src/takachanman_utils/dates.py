"""日付と時刻の関数。タイムゾーンは日本時間の固定 +09:00 とする。"""

from __future__ import annotations

import math
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple, Union

__all__ = [
    "to_jst",
    "format_date_ja",
    "weekday_ja",
    "format_datetime_jst",
    "to_wareki",
    "from_wareki",
    "parse_date",
    "add_months",
    "end_of_month",
    "date_range",
    "fiscal_year",
    "age",
    "days_between",
    "is_jp_holiday",
    "jp_holiday_name",
    "add_business_days",
    "format_duration_ja",
    "relative_time_ja",
]

DateInput = Union[str, int, float, date, datetime]
"""日付・日時として受け付ける値（ISO 8601 文字列・エポック秒・date・datetime）。"""

JST = timezone(timedelta(hours=9))
_JST_OFFSET = 9 * 3600
_DAY = 86400
_EPOCH_ORDINAL = date(1970, 1, 1).toordinal()
_MAX_ORDINAL = date.max.toordinal()
_WEEKDAYS = "月火水木金土日"

# ISO 8601 の日付（と時刻・オフセット）。数字は ASCII だけを認める
_ISO_RE = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})"
    r"(?:[T ]([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:[.,]([0-9]+))?)?"
    r"(Z|z|[+-][0-9]{2}(?::?[0-9]{2})?)?)?",
    re.ASCII,
)
_WS = " \t\n\r\f\v\u3000"


# ---- 内部: 日数と日付の変換 ----


def _days_from_ymd(y: int, m: int, d: int) -> int:
    """年月日を 1970-01-01 からの日数にする。存在しない日付はエラー。"""
    try:
        return date(y, m, d).toordinal() - _EPOCH_ORDINAL
    except ValueError:
        raise ValueError(f"存在しない日付: {y}-{m}-{d}") from None


def _date_from_days(days: int) -> date:
    """1970-01-01 からの日数を date にする。0001〜9999 年の外はエラー。"""
    ordinal = days + _EPOCH_ORDINAL
    if not 1 <= ordinal <= _MAX_ORDINAL:
        raise ValueError("扱える日付の範囲（0001〜9999 年）を超えている")
    return date.fromordinal(ordinal)


def _days_of(d: date) -> int:
    return d.toordinal() - _EPOCH_ORDINAL


def _fmt(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}-{d.day:02d}"


def _to_int(value: object, name: str) -> int:
    """整数を受け取る。小数部の無い float も認め、bool は認めない。"""
    if isinstance(value, bool):
        raise ValueError(f"{name} は整数で渡す")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    raise ValueError(f"{name} は整数で渡す: {value!r}")


# ---- 内部: 入力の読み取り ----


def _parse_iso(text: str) -> int:
    """ISO 8601 の文字列をエポック秒にする（秒未満は切り捨て、オフセットが無ければ日本時間）。"""
    m = _ISO_RE.fullmatch(text)
    if not m:
        raise ValueError(f"日時として読めない: {text!r}")
    y, mo, d, hh, mi, ss, _frac, off = m.groups()
    days = _days_from_ymd(int(y), int(mo), int(d))
    h = int(hh) if hh else 0
    minute = int(mi) if mi else 0
    sec = int(ss) if ss else 0
    if h > 23 or minute > 59 or sec > 59:
        raise ValueError(f"存在しない時刻: {text!r}")
    if off is None:
        offset = _JST_OFFSET
    elif off in ("Z", "z"):
        offset = 0
    else:
        digits = off[1:].replace(":", "")
        oh, om = int(digits[:2]), int(digits[2:] or "0")
        if oh > 23 or om > 59:
            raise ValueError(f"オフセットが範囲外: {text!r}")
        offset = (oh * 3600 + om * 60) * (1 if off[0] == "+" else -1)
    return days * _DAY + h * 3600 + minute * 60 + sec - offset


def _to_epoch(value: object) -> int:
    """日時の入力をエポック秒（整数）にする。"""
    if isinstance(value, bool):
        raise ValueError("真偽値は日時として読めない")
    if isinstance(value, datetime):
        if value.tzinfo is None or value.utcoffset() is None:
            value = value.replace(tzinfo=JST)
        delta = value - datetime(1970, 1, 1, tzinfo=timezone.utc)
        return delta.days * _DAY + delta.seconds
    if isinstance(value, date):
        return _days_of(value) * _DAY - _JST_OFFSET
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("有限の数で渡す")
        return math.floor(value)
    if isinstance(value, str):
        return _parse_iso(value)
    raise ValueError(f"日時として読めない: {value!r}")


def _jst_parts(epoch: int) -> Tuple[date, int]:
    """エポック秒を日本時間の日付と、その日の 0 時からの秒数に分ける。"""
    days, rest = divmod(epoch + _JST_OFFSET, _DAY)
    return _date_from_days(days), rest


def _to_date(value: object) -> date:
    """日付の入力を日本時間の date にする。日時が来たら日本時間の日付にする。"""
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    return _jst_parts(_to_epoch(value))[0]


def _now_epoch() -> int:
    return math.floor(time.time())


# ---- 書式 ----


def to_jst(value: DateInput) -> str:
    """日時を日本時間の 'YYYY-MM-DDTHH:MM:SS+09:00' にする。"""
    d, rest = _jst_parts(_to_epoch(value))
    return f"{_fmt(d)}T{rest // 3600:02d}:{rest // 60 % 60:02d}:{rest % 60:02d}+09:00"


def format_date_ja(value: DateInput, *, weekday: bool = False) -> str:
    """日付を「2026年12月23日」（weekday=True で末尾に「(水)」）にする。"""
    d = _to_date(value)
    text = f"{d.year}年{d.month}月{d.day}日"
    return f"{text}({_WEEKDAYS[d.weekday()]})" if weekday else text


def weekday_ja(value: DateInput) -> str:
    """曜日を「月」〜「日」の 1 文字で返す。"""
    return _WEEKDAYS[_to_date(value).weekday()]


def format_datetime_jst(value: DateInput, *, seconds: bool = False) -> str:
    """日時を日本時間の「2026-12-23 10:05」（seconds=True で秒まで）にする。"""
    d, rest = _jst_parts(_to_epoch(value))
    text = f"{_fmt(d)} {rest // 3600:02d}:{rest // 60 % 60:02d}"
    return f"{text}:{rest % 60:02d}" if seconds else text


# ---- 和暦 ----

# (元号, 略号, 開始日)。新しい順に並べる
_ERAS: List[Tuple[str, str, date]] = [
    ("令和", "R", date(2019, 5, 1)),
    ("平成", "H", date(1989, 1, 8)),
    ("昭和", "S", date(1926, 12, 25)),
    ("大正", "T", date(1912, 7, 30)),
    ("明治", "M", date(1868, 10, 23)),
]

_WAREKI_RE = re.compile(
    r"(明治|大正|昭和|平成|令和|[MTSHRmtshr])(元|[0-9]{1,4})"
    r"(?:年([0-9]{1,2})月([0-9]{1,2})日|([./-])([0-9]{1,2})\5([0-9]{1,2}))",
    re.ASCII,
)
# 全角の英数字・記号（U+FF01〜U+FF5E）と全角空白を半角にする表
_HALF = {c: c - 0xFEE0 for c in range(0xFF01, 0xFF5F)}
_HALF[0x3000] = 0x20


def _normalize(text: str) -> str:
    """全角の英数字・記号を半角にし、前後の空白を除く。"""
    return text.translate(_HALF).strip(_WS)


def to_wareki(value: DateInput, *, gannen: bool = True) -> str:
    """日付を和暦（令和8年12月23日）にする。1 年目は gannen=True で「元年」。"""
    d = _to_date(value)
    for name, _abbr, start in _ERAS:
        if d >= start:
            year = d.year - start.year + 1
            year_text = "元" if gannen and year == 1 else str(year)
            return f"{name}{year_text}年{d.month}月{d.day}日"
    raise ValueError(f"明治より前の日付は和暦にしない: {_fmt(d)}")


def _match_wareki(text: str) -> Optional[str]:
    """正規化済みの文字列が和暦の形なら 'YYYY-MM-DD' を返す。形が違えば None、期間外はエラー。"""
    m = _WAREKI_RE.fullmatch(text)
    if not m:
        return None
    era, year_text = m.group(1), m.group(2)
    month = int(m.group(3) or m.group(6))
    day = int(m.group(4) or m.group(7))
    index = next(i for i, (name, abbr, _s) in enumerate(_ERAS) if era in (name, abbr, abbr.lower()))
    start = _ERAS[index][2]
    year = 1 if year_text == "元" else int(year_text)
    if year < 1:
        raise ValueError(f"和暦の年は 1 以上: {text!r}")
    d = _date_from_days(_days_from_ymd(start.year + year - 1, month, day))
    end = _ERAS[index - 1][2] if index > 0 else None
    if d < start or (end is not None and d >= end):
        raise ValueError(f"{_ERAS[index][0]}の期間外の日付: {text!r}")
    return _fmt(d)


def from_wareki(text: str) -> str:
    """和暦の文字列（令和8年12月23日、R8.12.23 など）を 'YYYY-MM-DD' にする。"""
    if not isinstance(text, str):
        raise ValueError(f"文字列で渡す: {text!r}")
    result = _match_wareki(_normalize(text))
    if result is None:
        raise ValueError(f"和暦として読めない: {text!r}")
    return result


_SEP_RE = re.compile(r"([0-9]{4})([-/.])([0-9]{1,2})\2([0-9]{1,2})", re.ASCII)
_COMPACT_RE = re.compile(r"([0-9]{4})([0-9]{2})([0-9]{2})", re.ASCII)
_KANJI_RE = re.compile(r"([0-9]{4})年([0-9]{1,2})月([0-9]{1,2})日", re.ASCII)


def parse_date(text: DateInput) -> str:
    """いろいろな書き方の日付（2026/1/5、20261223、2026年12月23日、和暦、ISO 8601）を 'YYYY-MM-DD' にする。"""
    if not isinstance(text, str):
        return _fmt(_to_date(text))
    s = _normalize(text)
    for pattern, groups in ((_SEP_RE, (1, 3, 4)), (_COMPACT_RE, (1, 2, 3)), (_KANJI_RE, (1, 2, 3))):
        m = pattern.fullmatch(s)
        if m:
            y, mo, d = (int(m.group(g)) for g in groups)
            return _fmt(_date_from_days(_days_from_ymd(y, mo, d)))
    wareki = _match_wareki(s)
    if wareki is not None:
        return wareki
    if _ISO_RE.fullmatch(s):
        return _fmt(_jst_parts(_parse_iso(s))[0])
    raise ValueError(f"日付として読めない: {text!r}")


# ---- 月・期間 ----


def _days_in_month(y: int, m: int) -> int:
    if m == 2:
        return 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28
    return 30 if m in (4, 6, 9, 11) else 31


def add_months(value: DateInput, months: int) -> str:
    """月を足し引きし、月末をはみ出したら月末にそろえる。"""
    d = _to_date(value)
    n = _to_int(months, "months")
    y, m0 = divmod(d.year * 12 + d.month - 1 + n, 12)
    if not 1 <= y <= 9999:
        raise ValueError("扱える日付の範囲（0001〜9999 年）を超えている")
    return _fmt(date(y, m0 + 1, min(d.day, _days_in_month(y, m0 + 1))))


def end_of_month(value: DateInput) -> str:
    """その月の末日を返す。"""
    d = _to_date(value)
    return _fmt(date(d.year, d.month, _days_in_month(d.year, d.month)))


def date_range(start: DateInput, end: DateInput, *, step: int = 1) -> List[str]:
    """開始日から終了日までの日付の一覧（両端を含む）。start > end は空。"""
    first = _days_of(_to_date(start))
    last = _days_of(_to_date(end))
    n = _to_int(step, "step")
    if n < 1:
        raise ValueError("step は 1 以上")
    return [_fmt(_date_from_days(i)) for i in range(first, last + 1, n)]


def fiscal_year(value: DateInput, *, start_month: int = 4) -> int:
    """年度を返す（既定は 4 月始まり、start_month=1 なら暦年）。"""
    d = _to_date(value)
    s = _to_int(start_month, "start_month")
    if not 1 <= s <= 12:
        raise ValueError("start_month は 1〜12")
    return d.year if d.month >= s else d.year - 1


def age(birth: DateInput, *, on: Optional[DateInput] = None) -> int:
    """満年齢を返す。誕生日当日に増え、2 月 29 日生まれは平年では 3 月 1 日に増える。"""
    b = _to_date(birth)
    today = _to_date(on) if on is not None else _jst_parts(_now_epoch())[0]
    if today < b:
        raise ValueError("on が birth より前")
    return today.year - b.year - (1 if (today.month, today.day) < (b.month, b.day) else 0)


def days_between(a: DateInput, b: DateInput) -> int:
    """2 つの日付の日数差（b − a）。日時は日本時間の日付で比べる。"""
    return _days_of(_to_date(b)) - _days_of(_to_date(a))


# ---- 祝日 ----

_HOLIDAY_MIN = date(1980, 1, 1)
_HOLIDAY_MAX = date(2099, 12, 31)
_FURIKAE_2007 = date(2007, 1, 1)  # 振替休日が「次の祝日でない日」になった日
_KOKUMIN_START = date(1985, 12, 27)  # 国民の休日ができた日

# 皇室行事などの特例と、内閣府の CSV で名前が特別な日
_SPECIAL_DAYS: Dict[Tuple[int, int, int], str] = {
    (1989, 2, 24): "大喪の礼",
    (1990, 11, 12): "即位礼正殿の儀",
    (1993, 6, 9): "結婚の儀",
    (2019, 5, 1): "休日（祝日扱い）",
    (2019, 10, 22): "休日（祝日扱い）",
}
# オリンピックによる 2020・2021 年の移動（海の日・スポーツの日・山の日）
_OLYMPIC_DAYS: Dict[int, Dict[Tuple[int, int], str]] = {
    2020: {(7, 23): "海の日", (7, 24): "スポーツの日", (8, 10): "山の日"},
    2021: {(7, 22): "海の日", (7, 23): "スポーツの日", (8, 8): "山の日"},
}


def _nth_monday(y: int, m: int, n: int) -> int:
    """その月の第 n 月曜の日。"""
    first = date(y, m, 1).weekday()
    return 1 + (7 - first) % 7 + 7 * (n - 1)


def _equinox_day(y: int, base: float) -> int:
    """春分・秋分の日（1980〜2099 年の近似式）。"""
    return math.floor(base + 0.242194 * (y - 1980) - math.floor((y - 1980) / 4))


def _shukujitsu(d: date) -> Optional[str]:
    """国民の祝日（特例の日を含む）の名前。振替休日と国民の休日は含めない。"""
    y, m, day = d.year, d.month, d.day
    special = _SPECIAL_DAYS.get((y, m, day))
    if special is not None:
        return special
    if y in _OLYMPIC_DAYS:
        moved = _OLYMPIC_DAYS[y].get((m, day))
        if moved is not None:
            return moved
    if m == 1:
        if day == 1:
            return "元日"
        if day == (15 if y <= 1999 else _nth_monday(y, 1, 2)):
            return "成人の日"
    elif m == 2:
        if day == 11:
            return "建国記念の日"
        if day == 23 and y >= 2020:
            return "天皇誕生日"
    elif m == 3:
        if day == _equinox_day(y, 20.8431):
            return "春分の日"
    elif m == 4:
        if day == 29:
            return "天皇誕生日" if y <= 1988 else "みどりの日" if y <= 2006 else "昭和の日"
    elif m == 5:
        if day == 3:
            return "憲法記念日"
        if day == 4 and y >= 2007:
            return "みどりの日"
        if day == 5:
            return "こどもの日"
    elif m == 7:
        if y in _OLYMPIC_DAYS:
            return None
        if (1996 <= y <= 2002 and day == 20) or (y >= 2003 and day == _nth_monday(y, 7, 3)):
            return "海の日"
    elif m == 8:
        if day == 11 and y >= 2016 and y not in _OLYMPIC_DAYS:
            return "山の日"
    elif m == 9:
        if day == (15 if y <= 2002 else _nth_monday(y, 9, 3)):
            return "敬老の日"
        if day == _equinox_day(y, 23.2488):
            return "秋分の日"
    elif m == 10:
        if y <= 1999:
            return "体育の日" if day == 10 else None
        if y in _OLYMPIC_DAYS or day != _nth_monday(y, 10, 2):
            return None
        if y <= 2018:
            return "体育の日"
        return "体育の日（スポーツの日）" if y == 2019 else "スポーツの日"
    elif m == 11:
        if day == 3:
            return "文化の日"
        if day == 23:
            return "勤労感謝の日"
    elif m == 12:
        if day == 23 and 1989 <= y <= 2018:
            return "天皇誕生日"
    return None


def _is_furikae(d: date) -> bool:
    """振替休日か（d 自身は祝日でない前提）。"""
    prev = d - timedelta(days=1)
    if d < _FURIKAE_2007:
        # 1973〜2006 年: 日曜の祝日の翌日
        return prev.weekday() == 6 and _shukujitsu(prev) is not None
    # 2007 年から: 日曜の祝日から続く祝日のあとの最初の日
    while _shukujitsu(prev) is not None:
        if prev.weekday() == 6:
            return True
        prev -= timedelta(days=1)
    return False


def _is_kokumin(d: date) -> bool:
    """国民の休日か（前後の日が祝日で挟まれた日。d 自身は祝日でない前提）。"""
    if d < _KOKUMIN_START:
        return False
    if d < _FURIKAE_2007 and d.weekday() == 6:
        return False  # 2006 年までは日曜を除く
    one = timedelta(days=1)
    return _shukujitsu(d - one) is not None and _shukujitsu(d + one) is not None


def _holiday_name(d: date) -> Optional[str]:
    """範囲を確かめたうえで、祝日・休日の名前を返す。"""
    if not _HOLIDAY_MIN <= d <= _HOLIDAY_MAX:
        raise ValueError(f"祝日を扱える範囲（1980-01-01〜2099-12-31）の外: {_fmt(d)}")
    name = _shukujitsu(d)
    if name is not None:
        return name
    if _is_furikae(d) or _is_kokumin(d):
        return "休日"
    return None


def is_jp_holiday(value: DateInput) -> bool:
    """日本の祝日・休日なら True。読めない入力は False、範囲外（1980〜2099 年の外）はエラー。"""
    try:
        d = _to_date(value)
    except ValueError:
        return False
    return _holiday_name(d) is not None


def jp_holiday_name(value: DateInput) -> Optional[str]:
    """祝日・休日の名前（内閣府の CSV と同じ表記）を返す。祝日でなければ None。"""
    return _holiday_name(_to_date(value))


def add_business_days(value: DateInput, days: int) -> str:
    """土日祝を飛ばして営業日を足し引きする。days=0 は入力をそのまま返す。"""
    d = _to_date(value)
    remaining = _to_int(days, "days")
    step = timedelta(days=1 if remaining > 0 else -1)
    remaining = abs(remaining)
    while remaining:
        d = _date_from_days(_days_of(d) + step.days)
        if d.weekday() < 5 and _holiday_name(d) is None:
            remaining -= 1
    return _fmt(d)


# ---- 時間の表現 ----


def format_duration_ja(seconds: Union[int, float]) -> str:
    """秒数を「1日1時間1分1秒」にする。0 の単位は省き、0 は「0秒」。小数は切り捨て。"""
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)):
        raise ValueError(f"秒数は数で渡す: {seconds!r}")
    if isinstance(seconds, float) and not math.isfinite(seconds):
        raise ValueError("有限の数で渡す")
    if seconds < 0:
        raise ValueError("負の秒数は扱わない")
    total = math.floor(seconds)
    if total == 0:
        return "0秒"
    parts = []
    for unit, size in (("日", _DAY), ("時間", 3600), ("分", 60), ("秒", 1)):
        n, total = divmod(total, size)
        if n:
            parts.append(f"{n}{unit}")
    return "".join(parts)


def relative_time_ja(value: DateInput, *, now: Optional[DateInput] = None) -> str:
    """「3分前」「2日後」のような相対表現。30 日以上離れていれば format_date_ja の日付。"""
    target = _to_epoch(value)
    base = _to_epoch(now) if now is not None else _now_epoch()
    diff = target - base
    gap = abs(diff)
    suffix = "前" if diff < 0 else "後"
    if gap < 60:
        return "たった今"
    if gap < 3600:
        return f"{gap // 60}分{suffix}"
    if gap < _DAY:
        return f"{gap // 3600}時間{suffix}"
    if gap < 30 * _DAY:
        return f"{gap // _DAY}日{suffix}"
    return format_date_ja(target)
