"""llm の Python だけのテスト（chunk_text の性質・JSON の型・引数の誤り）。"""

from __future__ import annotations

import random
import re

import pytest

from takachanman_utils.llm import chunk_text, estimate_tokens, extract_json, llm_cost_usd, strip_code_fence

_PIECES = ["あ", "い", "漢", "a", "b", "Z", "😀", "🎉", " ", "\n", "\n\n", "。", "！", "？", ".", ". ", "!", "?", "\t", "\u3000"]


def _random_texts(seed: int, count: int) -> list[str]:
    rng = random.Random(seed)
    return ["".join(rng.choice(_PIECES) for _ in range(rng.randint(0, 120))) for _ in range(count)]


def _no_space(text: str) -> str:
    return re.sub(r"\s", "", text)


@pytest.mark.parametrize("max_chars", [1, 2, 3, 5, 8, 13, 40])
def test_chunk_text_keeps_every_character_and_respects_max(max_chars: int) -> None:
    for text in _random_texts(max_chars, 200):
        chunks = chunk_text(text, max_chars=max_chars)
        for c in chunks:
            assert 0 < len(c) <= max_chars, (text, chunks)
            assert c == c.strip(), (text, chunks)
        # 重ねないときは、空白を除けば元の文章と同じ並び
        assert _no_space("".join(chunks)) == _no_space(text), (text, chunks)


@pytest.mark.parametrize(("max_chars", "overlap"), [(2, 1), (5, 2), (8, 7), (20, 5)])
def test_chunk_text_with_overlap_never_exceeds_max(max_chars: int, overlap: int) -> None:
    for text in _random_texts(max_chars * 100 + overlap, 200):
        base = chunk_text(text, max_chars=max_chars - overlap)
        chunks = chunk_text(text, max_chars=max_chars, overlap=overlap)
        # 本体の分け方は max_chars − overlap で切ったものと同じで、先頭に前の塊の末尾が付く
        assert len(chunks) == len(base)
        for i, (c, body) in enumerate(zip(chunks, base)):
            assert 0 < len(c) <= max_chars, (text, chunks)
            assert c.endswith(body)
            assert c == (body if i == 0 else (chunks[i - 1][-overlap:] + body).strip())


def test_extract_json_number_types() -> None:
    assert extract_json('{"a": 1, "b": 1.5}') == {"a": 1, "b": 1.5}
    assert isinstance(extract_json("[1]")[0], int)
    assert extract_json('"\\u3042"') == "あ"


def test_extract_json_deep_nesting_in_prose() -> None:
    nested = "[" * 50 + "]" * 50
    assert extract_json(f"結果: {nested} 以上") == extract_json(nested)


def test_strip_code_fence_keeps_inner_tilde_block() -> None:
    text = "~~~~markdown\n~~~\ninner\n~~~\n~~~~\nafter"
    assert strip_code_fence(text) == "~~~\ninner\n~~~"
    assert strip_code_fence("```json title=\"a.json\"\n[]\n```") == "[]"


def test_estimate_tokens_long_text() -> None:
    assert estimate_tokens("a" * 4001) == 1001
    assert estimate_tokens("あ" * 10 + "a" * 8) == 12


def test_llm_cost_usd_requires_prices_and_rejects_bad_types() -> None:
    with pytest.raises(TypeError):
        llm_cost_usd(1, 1)  # type: ignore[call-arg]
    with pytest.raises(ValueError):
        llm_cost_usd(True, 1, input_per_mtok=1, output_per_mtok=1)
    with pytest.raises(ValueError):
        llm_cost_usd(1, 1, input_per_mtok=float("nan"), output_per_mtok=1)
    with pytest.raises(ValueError):
        llm_cost_usd(1, 1, input_per_mtok="3", output_per_mtok=1)  # type: ignore[arg-type]
    assert isinstance(llm_cost_usd(1, 1, input_per_mtok=1, output_per_mtok=1), float)


def test_llm_cost_usd_avoids_float_error() -> None:
    # 0.1 + 0.2 のような誤差で四捨五入の向きが変わらない
    assert llm_cost_usd(7, 0, input_per_mtok=0.15, output_per_mtok=0) == 0.000001  # 0.00000105
    assert llm_cost_usd(1, 1, input_per_mtok=0.1, output_per_mtok=0.4) == 0.000001  # 0.0000005
