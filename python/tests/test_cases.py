"""cases/<カテゴリ>.json の共通テストケースを Python の実装に流す。"""

from __future__ import annotations

import importlib
from typing import Any

import pytest

from _shared import load_cases, selected_categories, strict_equal


def _params() -> list[Any]:
    params = []
    for category in selected_categories():
        for i, case in enumerate(load_cases(category)):
            params.append(pytest.param(category, case, id=f"{category}:{case['fn']}:{i}"))
    return params


@pytest.mark.parametrize(("category", "case"), _params())
def test_case(category: str, case: dict[str, Any]) -> None:
    module = importlib.import_module(f"takachanman_utils.{category}")
    fn = getattr(module, case["fn"])
    args = case.get("args", [])
    kwargs = case.get("kwargs", {})
    if case.get("raises"):
        with pytest.raises(ValueError):
            fn(*args, **kwargs)
        return
    actual = fn(*args, **kwargs)
    expected = case["expected"]
    if "approx" in case:
        assert isinstance(actual, (int, float)) and not isinstance(actual, bool)
        assert abs(actual - expected) <= case["approx"], (actual, expected)
    else:
        assert strict_equal(actual, expected), f"{case['fn']}{tuple(args)} {kwargs} → {actual!r}（期待 {expected!r}）"
