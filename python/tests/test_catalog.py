"""catalog.json と実装・共通テストケースが食い違っていないかを確かめる。"""

from __future__ import annotations

import importlib
from collections import Counter

import pytest

from _shared import CATALOG, is_filtered, load_cases, selected_categories

FUNCTIONS = CATALOG["functions"]


def test_catalog_has_100_unique_functions() -> None:
    names = [f["name"] for f in FUNCTIONS]
    assert len(names) == 100
    assert len(set(names)) == 100
    assert {f["category"] for f in FUNCTIONS} == set(CATALOG["categories"])


@pytest.mark.parametrize("category", selected_categories())
def test_category_module_has_every_function(category: str) -> None:
    module = importlib.import_module(f"takachanman_utils.{category}")
    missing = [f["name"] for f in FUNCTIONS if f["category"] == category and not callable(getattr(module, f["name"], None))]
    assert not missing, f"{category} に無い関数: {missing}"


@pytest.mark.parametrize("category", selected_categories())
def test_every_function_has_three_shared_cases(category: str) -> None:
    counts = Counter(case["fn"] for case in load_cases(category))
    in_category = {f["name"] for f in FUNCTIONS if f["category"] == category}
    stray = set(counts) - in_category
    assert not stray, f"cases/{category}.json にカタログ外の関数: {sorted(stray)}"
    short = [
        f"{f['name']}({counts[f['name']]})"
        for f in FUNCTIONS
        if f["category"] == category and f.get("shared_cases", True) and counts[f["name"]] < 3
    ]
    assert not short, f"共通テストケースが 3 件に足りない: {short}"


def test_package_exports_every_function() -> None:
    if is_filtered():
        pytest.skip("カテゴリを絞っているときは入口を確かめない")
    package = importlib.import_module("takachanman_utils")
    assert sorted(getattr(package, "__all__", [])) == sorted(f["name"] for f in FUNCTIONS)
    for f in FUNCTIONS:
        assert callable(getattr(package, f["name"])), f["name"]
