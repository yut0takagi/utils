"""numeric の Python だけのテスト（大きな整数・戻り値の型・別の計算方法との突き合わせ）。"""

from __future__ import annotations

import math
import random
import statistics
from decimal import ROUND_HALF_UP, Decimal

import pytest

from takachanman_utils.numeric import (
    bq_query_cost_yen,
    clamp,
    format_bytes,
    format_compact_ja,
    format_kanji_units,
    format_number,
    format_yen,
    parse_bytes,
    parse_number_ja,
    pct_change,
    percentile,
    round_half_up,
    round_yen,
    safe_divide,
    split_amount,
    tax_excluded,
    tax_included,
)


# ---- 戻り値の型 ----


def test_round_half_up_returns_int_when_digits_not_positive() -> None:
    assert type(round_half_up(2.5)) is int
    assert type(round_half_up(1250, digits=-2)) is int
    assert type(round_half_up(2.675, digits=2)) is float
    assert type(round_half_up(5, digits=2)) is float


def test_integer_results_are_int() -> None:
    assert type(round_yen(1234.5)) is int
    assert type(tax_included(99.9)) is int
    assert type(tax_excluded(1000, rate=12.5)) is int
    assert type(parse_bytes("1.5KB")) is int
    assert all(type(x) is int for x in split_amount(1000.0, 3))


def test_parse_number_ja_int_or_float() -> None:
    assert type(parse_number_ja("1.2万")) is int
    assert type(parse_number_ja("1.50")) is float
    assert type(parse_number_ja("-0")) is int


def test_float_results_are_float() -> None:
    assert type(pct_change(100, 100)) is float
    assert type(safe_divide(4, 2)) is float
    assert type(percentile([1, 2, 3], 50)) is float
    assert type(bq_query_cost_yen(0)) is float


def test_negative_zero_is_normalized() -> None:
    assert math.copysign(1, safe_divide(0, -5)) == 1
    assert math.copysign(1, pct_change(-100, -100)) == 1


# ---- 大きな整数（TypeScript では bigint で扱う範囲） ----


def test_format_kanji_units_kei_and_beyond() -> None:
    assert format_kanji_units(10**16) == "1京"
    assert format_kanji_units(12345678901234567890) == "1,234京5,678兆9,012億3,456万7,890"
    assert format_kanji_units(10**20) == "10,000京"
    assert format_kanji_units(-(10**16) - 1) == "-1京1"


def test_format_kanji_units_accepts_integral_float_in_safe_range() -> None:
    assert format_kanji_units(10000.0) == "1万"
    with pytest.raises(ValueError):
        format_kanji_units(1e16)  # 小数の型では安全な整数の範囲を超える


def test_big_int_formatting() -> None:
    assert format_number(10**30) == "1,000,000,000,000,000,000,000,000,000,000"
    assert format_yen(-(10**18), style="suffix") == "-1,000,000,000,000,000,000円"
    assert format_compact_ja(10**17) == "100,000兆"
    assert format_bytes(2**60) == "1024 PB"


def test_big_int_parsing_and_splitting() -> None:
    assert parse_bytes("1024PB") == 2**60
    assert parse_number_ja("10000兆") == 10**16
    assert split_amount(10**20 + 1, 2) == [50000000000000000001, 50000000000000000000]
    assert tax_included(10**20 + 1) == 110000000000000000001


# ---- 受け付けない入力 ----


@pytest.mark.parametrize("bad", [math.nan, math.inf, -math.inf, None, True, "1", Decimal("1")])
def test_rejects_non_finite_and_non_numbers(bad: object) -> None:
    with pytest.raises(ValueError):
        format_number(bad)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        round_half_up(bad)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        clamp(bad, 0, 1)  # type: ignore[arg-type]


def test_split_amount_rejects_unsafe_float_total() -> None:
    with pytest.raises(ValueError):
        split_amount(2.0**60, 2)


def test_percentile_rejects_string_values() -> None:
    with pytest.raises(ValueError):
        percentile("123", 50)  # type: ignore[arg-type]


# ---- 別の方法との突き合わせ ----


def _decimal_half_up(x: float, digits: int) -> Decimal:
    return Decimal(repr(x)).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)


def test_round_half_up_matches_decimal_quantize() -> None:
    rng = random.Random(20261223)
    for _ in range(3000):
        x = round(rng.uniform(-10000, 10000), rng.randint(0, 6))
        digits = rng.randint(0, 4)
        assert Decimal(repr(round_half_up(x, digits=digits))) == _decimal_half_up(x, digits), (x, digits)


def test_format_number_matches_decimal_quantize() -> None:
    rng = random.Random(7)
    for _ in range(1000):
        x = round(rng.uniform(-1e7, 1e7), rng.randint(0, 5))
        digits = rng.randint(0, 3)
        expected = f"{_decimal_half_up(x, digits):,.{digits}f}"
        if expected.startswith("-") and set(expected) <= set("-0.,"):
            expected = expected[1:]
        assert format_number(x, decimals=digits) == expected, (x, digits)


def test_tax_matches_integer_arithmetic() -> None:
    for rate in (8, 10):
        for price in range(0, 3000):
            q, r = divmod(price * (100 + rate), 100)
            assert tax_included(price, rate=rate) == q
            assert tax_included(price, rate=rate, mode="ceil") == q + (1 if r else 0)
            assert tax_included(price, rate=rate, mode="round") == q + (1 if 2 * r >= 100 else 0)
            q, r = divmod(price * 100, 100 + rate)
            assert tax_excluded(price, rate=rate) == q
            assert tax_excluded(price, rate=rate, mode="ceil") == q + (1 if r else 0)
            assert tax_excluded(price, rate=rate, mode="round") == q + (1 if 2 * r >= 100 + rate else 0)


def test_split_amount_sums_to_total() -> None:
    for total in range(-50, 51):
        for count in range(1, 8):
            parts = split_amount(total, count)
            assert sum(parts) == total
            assert max(parts) - min(parts) <= 1


def test_percentile_matches_statistics_quantiles() -> None:
    rng = random.Random(3)
    for _ in range(200):
        data = [rng.uniform(-100, 100) for _ in range(rng.randint(2, 30))]
        cuts = statistics.quantiles(data, n=100, method="inclusive")
        for p in (1, 10, 25, 50, 75, 90, 99):
            assert percentile(data, p) == pytest.approx(cuts[p - 1], abs=1e-9)


def test_bq_query_cost_matches_decimal() -> None:
    for b in (1, 999, 10**9, 123456789012, 5 * 10**12, 2**45 + 7):
        exact = Decimal(b) * Decimal("6.25") * Decimal(150) / Decimal(2**40)
        expected = exact.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        assert Decimal(repr(bq_query_cost_yen(b))) == expected, b
