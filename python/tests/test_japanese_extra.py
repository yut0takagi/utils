"""japanese の、共通テストケースに書きにくいものを Python だけで確かめる。"""

from __future__ import annotations

import random
import unicodedata

import pytest

from takachanman_utils.japanese import (
    display_width,
    halfwidth_kana_to_fullwidth,
    hiragana_to_katakana,
    int_to_kanji,
    kanji_to_int,
    katakana_to_hiragana,
    to_fullwidth,
    to_halfwidth,
    truncate_width,
)

DAKUTEN = "ﾞ"
HANDAKUTEN = "ﾟ"


def test_halfwidth_kana_table_matches_nfkc() -> None:
    # 濁点・半濁点（U+FF9E・FF9F）を除く全文字が NFKC と同じ全角になる
    for cp in range(0xFF61, 0xFF9E):
        ch = chr(cp)
        assert halfwidth_kana_to_fullwidth(ch) == unicodedata.normalize("NFKC", ch), hex(cp)


@pytest.mark.parametrize("mark", [DAKUTEN, HANDAKUTEN])
def test_dakuten_composition_matches_nfc(mark: str) -> None:
    # 半角カナ + 濁点は、NFC で 1 文字に合成できるときだけ合成する
    standalone = "゛" if mark == DAKUTEN else "゜"
    combining = unicodedata.normalize("NFKC", mark)
    for cp in range(0xFF61, 0xFF9E):
        base = unicodedata.normalize("NFKC", chr(cp))
        composed = unicodedata.normalize("NFC", base + combining)
        expected = composed if len(composed) == 1 else base + standalone
        assert halfwidth_kana_to_fullwidth(chr(cp) + mark) == expected, hex(cp)


def test_fullwidth_roundtrip_and_nfkc() -> None:
    ascii_part = "".join(chr(cp) for cp in range(0x20, 0x7F))
    full = to_fullwidth(ascii_part)
    assert to_halfwidth(full) == ascii_part
    assert unicodedata.normalize("NFKC", full) == ascii_part


def test_kana_roundtrip() -> None:
    hira = "".join(chr(cp) for cp in range(0x3041, 0x3097)) + "ゝゞ"
    assert katakana_to_hiragana(hiragana_to_katakana(hira)) == hira
    # カタカナにした結果は Unicode の名前が KATAKANA の文字になる
    for ch in hiragana_to_katakana(hira):
        assert unicodedata.name(ch).startswith("KATAKANA"), ch


def test_display_width_follows_spec_for_format_chars() -> None:
    # Cf（ゼロ幅スペース・ZWJ）は spec の「それ以外」なので 1、異体字セレクタは Mn なので 0
    assert display_width("\u200b") == 1
    assert display_width("\u200d") == 1
    assert display_width("❤\ufe0f") == 1


def test_truncate_width_rejects_non_int() -> None:
    with pytest.raises(ValueError):
        truncate_width("abc", 1.5)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        truncate_width("abc", True)  # type: ignore[arg-type]


def test_kanji_beyond_safe_integer() -> None:
    # Python は 10^20 未満まで正確に返す（TypeScript は Number.MAX_SAFE_INTEGER まで）
    assert kanji_to_int("一京") == 10**16
    largest = "九千九百九十九京九千九百九十九兆九千九百九十九億九千九百九十九万九千九百九十九"
    assert kanji_to_int(largest) == 10**20 - 1
    assert int_to_kanji(10**20 - 1) == largest
    assert int_to_kanji(10**16) == "一京"
    with pytest.raises(ValueError):
        kanji_to_int("一" + "〇" * 20)  # 位取りの並びでも 10^20 以上は扱わない
    with pytest.raises(ValueError):
        int_to_kanji(10**20)


def test_kanji_roundtrip() -> None:
    rng = random.Random(20261223)
    numbers = list(range(0, 2100)) + [rng.randrange(0, 10**20) for _ in range(2000)]
    for n in numbers:
        assert kanji_to_int(int_to_kanji(n)) == n, n
