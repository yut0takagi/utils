"""validate の Python だけのテスト（共通ケースに書けない型・投げないことの確認）。"""

from __future__ import annotations

import math

import pytest

from takachanman_utils.validate import (
    is_valid_corporate_number,
    is_valid_email,
    is_valid_jan,
    is_valid_url,
    is_valid_uuid,
    jan_check_digit,
    parse_bool,
)

ODD_INPUTS = [None, 0, 1.5, True, [], {}, b"user@example.com", object()]


@pytest.mark.parametrize("value", ODD_INPUTS)
def test_is_functions_never_raise(value: object) -> None:
    assert is_valid_email(value) is False
    assert is_valid_url(value) is False
    assert is_valid_jan(value) is False
    assert is_valid_corporate_number(value) is False
    assert is_valid_uuid(value) is False


def test_is_valid_url_bad_schemes_returns_false() -> None:
    assert is_valid_url("https://example.com", schemes="https") is False  # type: ignore[arg-type]
    assert is_valid_url("https://example.com", schemes=[1]) is False  # type: ignore[list-item]
    assert is_valid_url("https://example.com", schemes=("https",)) is True


def test_is_valid_uuid_bad_version_returns_false() -> None:
    v4 = "550e8400-e29b-41d4-a716-446655440000"
    assert is_valid_uuid(v4, version=True) is False  # type: ignore[arg-type]
    assert is_valid_uuid(v4, version="4") is False  # type: ignore[arg-type]
    assert is_valid_uuid(v4, version=4) is True


def test_jan_round_trip() -> None:
    # 12 桁から求めたチェックデジットを付けると必ず正しい JAN になる
    for body in ["456995111617", "490130135016", "000000000000", "999999999999"]:
        assert is_valid_jan(body + str(jan_check_digit(body)))


def test_corporate_number_one_digit_change_is_detected() -> None:
    # 国税庁の番号の基礎番号を 1 桁だけ変えると、検査用数字が合わなくなる。
    # ただし mod 9 なので 0 と 9 の入れ替え（差が 9）は見分けられない
    base = "7000012050002"
    for i in range(1, 13):
        for d in "0123456789":
            if d == base[i]:
                continue
            changed = base[:i] + d + base[i + 1 :]
            assert is_valid_corporate_number(changed) is ({d, base[i]} == {"0", "9"}), (i, d)


def test_parse_bool_numbers() -> None:
    assert parse_bool(1.0) is True
    assert parse_bool(0.0) is False
    with pytest.raises(ValueError):
        parse_bool(math.nan)
    assert parse_bool(math.nan, default=False) is False
