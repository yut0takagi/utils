"""dates の Python だけのテスト（祝日の全日照合・date/datetime の入力・「今」を使う関数）。"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from takachanman_utils.dates import (
    add_business_days,
    add_months,
    age,
    date_range,
    days_between,
    format_date_ja,
    format_datetime_jst,
    is_jp_holiday,
    jp_holiday_name,
    parse_date,
    relative_time_ja,
    to_jst,
    to_wareki,
    weekday_ja,
)

FIXTURE = Path(__file__).resolve().parents[2] / "cases" / "fixtures" / "jp_holidays.json"
JST = timezone(timedelta(hours=9))


def _holiday_table() -> dict[str, str]:
    rows = json.loads(FIXTURE.read_text(encoding="utf-8"))
    return {day: name for day, name in rows}


def test_holidays_match_cabinet_office_csv_every_day() -> None:
    """1980-01-01 から表の最後の年の 12-31 まで、毎日を内閣府の表と照らす。"""
    table = _holiday_table()
    last_year = int(max(table)[:4])
    d = date(1980, 1, 1)
    end = date(last_year, 12, 31)
    mismatches = []
    checked = 0
    while d <= end:
        key = d.isoformat()
        expected = table.get(key)
        if is_jp_holiday(key) != (expected is not None) or jp_holiday_name(key) != expected:
            mismatches.append((key, expected, jp_holiday_name(key)))
        checked += 1
        d += timedelta(days=1)
    assert checked == (end - date(1980, 1, 1)).days + 1
    assert not mismatches, mismatches[:20]


def test_holiday_table_is_not_empty() -> None:
    table = _holiday_table()
    assert len(table) > 700
    assert min(table) == "1980-01-01"


def test_holiday_range_edges() -> None:
    assert is_jp_holiday("1980-01-01") is True
    assert jp_holiday_name("2099-12-31") is None
    with pytest.raises(ValueError):
        is_jp_holiday(date(1979, 12, 31))
    with pytest.raises(ValueError):
        jp_holiday_name(date(2100, 1, 1))


def test_future_holidays_after_csv() -> None:
    """表の外の年も法律の規則どおりに出る（例: 2030 年）。"""
    assert jp_holiday_name("2030-01-14") == "成人の日"
    assert jp_holiday_name("2030-03-20") == "春分の日"
    assert jp_holiday_name("2030-05-06") == "休日"  # 5/5 が日曜
    assert jp_holiday_name("2032-09-21") == "休日"  # 9/20 敬老の日と 9/22 秋分の日に挟まれる
    assert jp_holiday_name("2099-12-23") is None


def test_date_and_datetime_inputs() -> None:
    assert format_date_ja(date(2026, 12, 23), weekday=True) == "2026年12月23日(水)"
    aware = datetime(2026, 12, 22, 15, 0, tzinfo=timezone.utc)
    assert weekday_ja(aware) == "水"
    assert to_jst(aware) == "2026-12-23T00:00:00+09:00"
    # タイムゾーンの無い datetime は日本時間として読む
    assert to_jst(datetime(2026, 12, 23, 10, 5, 30, 999999)) == "2026-12-23T10:05:30+09:00"
    assert to_jst(date(2026, 12, 23)) == "2026-12-23T00:00:00+09:00"
    assert format_datetime_jst(datetime(2026, 12, 23, 1, 5, tzinfo=timezone.utc)) == "2026-12-23 10:05"
    assert to_wareki(datetime(2019, 4, 30, 15, 0, tzinfo=timezone.utc)) == "令和元年5月1日"
    assert days_between(date(2026, 12, 23), datetime(2027, 1, 1, 0, 0, tzinfo=JST)) == 9
    assert parse_date(date(2026, 12, 23)) == "2026-12-23"
    assert is_jp_holiday(date(2026, 1, 1)) is True
    assert add_business_days(date(2026, 12, 25), 1) == "2026-12-28"


def test_rejects_out_of_range_and_bad_types() -> None:
    with pytest.raises(ValueError):
        to_jst("9999-12-31T23:00:00Z")  # 日本時間では 10000 年
    with pytest.raises(ValueError):
        to_jst(float("nan"))
    with pytest.raises(ValueError):
        to_jst(10**20)
    with pytest.raises(ValueError):
        to_jst([2026, 12, 23])  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        add_months("2026-01-31", True)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        date_range("2026-12-01", "2026-12-03", step=True)  # type: ignore[arg-type]
    assert is_jp_holiday(None) is False  # type: ignore[arg-type]
    assert is_jp_holiday("2026-02-30") is False


def test_integral_float_counts_as_int() -> None:
    assert add_months("2026-01-31", 1.0) == "2026-02-28"  # type: ignore[arg-type]


def test_age_defaults_to_today_in_jst() -> None:
    today = datetime.now(JST).date()
    birth = today.replace(year=today.year - 20) if not (today.month == 2 and today.day == 29) else date(today.year - 20, 3, 1)
    assert age(birth) in (19, 20)
    assert age(birth, on=today) == age(birth)


def test_relative_time_defaults_to_now() -> None:
    assert relative_time_ja(datetime.now(timezone.utc)) == "たった今"
    assert relative_time_ja(datetime.now(timezone.utc) - timedelta(minutes=5, seconds=10)) == "5分前"


def test_long_date_range() -> None:
    days = date_range("2024-01-01", "2024-12-31")
    assert len(days) == 366
    assert days[59] == "2024-02-29"
