"""formats の Python だけのテスト（バイト列・JSON に書けない値・標準ライブラリとの突き合わせ）。"""

from __future__ import annotations

import base64
import csv
import io
import random

import pytest

from takachanman_utils.formats import (
    base64url_decode,
    base64url_encode,
    parse_csv,
    parse_jsonl,
    parse_query_string,
    safe_filename,
    to_csv,
    to_jsonl,
    to_markdown_table,
    to_query_string,
)

TRICKY = ["", "a", 'say "hi"', "a,b", "x\ny", "x\r\ny", "日本語", " 前後に空白 ", '"', ",", "\r"]


def _random_text(rng: random.Random, size: int) -> str:
    pool = "ab ,\"'\n\r\t=&?#%+~-_.!*()/日本語😀é\u3000"
    return "".join(rng.choice(pool) for _ in range(size))


def test_to_csv_reads_back_with_csv_module() -> None:
    rows = [TRICKY, list(reversed(TRICKY))]
    text = to_csv(rows, bom=False)
    assert list(csv.reader(io.StringIO(text, newline=""))) == rows


def test_parse_csv_reads_csv_module_output() -> None:
    rng = random.Random(0)
    rows = [[_random_text(rng, rng.randint(1, 8)) for _ in range(4)] for _ in range(50)]
    buf = io.StringIO()
    csv.writer(buf, lineterminator="\r\n", quoting=csv.QUOTE_ALL).writerows(rows)
    assert parse_csv(buf.getvalue(), header=False) == rows


def test_to_csv_non_finite_floats_like_javascript() -> None:
    assert to_csv([[float("nan"), float("inf"), -float("inf")]], bom=False) == "NaN,Infinity,-Infinity\r\n"


def test_to_csv_accepts_tuples() -> None:
    assert to_csv(((1, "a"),), columns=("x", "y"), bom=False) == "x,y\r\n1,a\r\n"


def test_to_markdown_table_tuple_rows() -> None:
    assert to_markdown_table([(1, None)], columns=["a", "b"]) == "| a | b |\n| --- | --- |\n| 1 |  |"


@pytest.mark.parametrize(
    "items",
    [[float("nan")], [float("inf")], [{1: "a"}], [{"a": {1, 2}}], [object()]],
)
def test_to_jsonl_rejects_values_json_cannot_hold(items: list[object]) -> None:
    with pytest.raises(ValueError):
        to_jsonl(items)


def test_to_jsonl_escapes_lone_surrogate_like_json_stringify() -> None:
    assert to_jsonl(["\ud800"]) == '"\\ud800"\n'


def test_to_jsonl_round_trip() -> None:
    items = [{"日本": [1, 2.5, None, True]}, "x\ny", [], {}]
    assert parse_jsonl(to_jsonl(items)) == items


def test_parse_jsonl_error_has_line_number() -> None:
    with pytest.raises(ValueError, match="3 行目"):
        parse_jsonl('{"a":1}\n\n{bad}\n')


def test_to_query_string_matches_manual_percent_encoding() -> None:
    unreserved = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

    def manual(text: str) -> str:
        return "".join(c if c in unreserved else "".join(f"%{b:02X}" for b in c.encode()) for c in text)

    rng = random.Random(1)
    for _ in range(200):
        key, value = _random_text(rng, 5), _random_text(rng, 10)
        assert to_query_string({key: value}) == f"{manual(key)}={manual(value)}"
        assert parse_query_string(to_query_string({key: value})) == {key: value}


def test_to_query_string_rejects_lone_surrogate() -> None:
    with pytest.raises(ValueError):
        to_query_string({"a": "\ud800"})


def test_parse_query_string_lists_and_values() -> None:
    assert parse_query_string("a=1&a=2&a=3&b") == {"a": ["1", "2", "3"], "b": ""}


def test_base64url_bytes_input() -> None:
    assert base64url_encode(b"\xfb\xff") == "-_8"
    assert base64url_encode(bytearray(b"\x00\x01\x02")) == "AAEC"
    assert base64url_encode(b"") == ""


def test_base64url_matches_standard_library() -> None:
    rng = random.Random(2)
    for size in range(40):
        text = _random_text(rng, size)
        expected = base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")
        assert base64url_encode(text) == expected
        assert base64url_decode(expected) == text
        assert base64url_decode(base64.urlsafe_b64encode(text.encode()).decode()) == text


def test_safe_filename_never_exceeds_max_bytes() -> None:
    rng = random.Random(3)
    for _ in range(300):
        text = _random_text(rng, rng.randint(0, 40)) + rng.choice(["", ".txt", ".tar.gz", ".日本"])
        limit = rng.randint(1, 30)
        name = safe_filename(text, max_bytes=limit)
        assert len(name.encode()) <= limit, (text, limit, name)
        assert name and name[0] not in " ." and name[-1] not in " ."
        assert not set(name) & set('\\/:*?"<>|\n\r\t')
