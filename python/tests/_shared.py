"""共通テストケース（../../cases）とカタログ（../../catalog.json）を読む補助。"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
CATALOG: dict[str, Any] = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
CASES_DIR = ROOT / "cases"


def selected_categories() -> list[str]:
    """環境変数 UTILS_CATEGORY（カンマ区切り）で絞ったカテゴリ。無ければ全部。"""
    only = [c for c in os.environ.get("UTILS_CATEGORY", "").split(",") if c]
    categories = list(CATALOG["categories"])
    unknown = set(only) - set(categories)
    if unknown:
        raise ValueError(f"UTILS_CATEGORY に知らないカテゴリがある: {sorted(unknown)}")
    return [c for c in categories if not only or c in only]


def is_filtered() -> bool:
    return bool(os.environ.get("UTILS_CATEGORY"))


def load_cases(category: str) -> list[dict[str, Any]]:
    path = CASES_DIR / f"{category}.json"
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("category") != category:
        raise ValueError(f"{path.name} の category が {category} ではない")
    return data["cases"]


def strict_equal(actual: Any, expected: Any) -> bool:
    """JSON の値として比べる。真偽値と数値は区別し、整数と小数は数値として比べる。"""
    if isinstance(expected, bool) or isinstance(actual, bool):
        return type(actual) is bool and type(expected) is bool and actual == expected
    if expected is None or actual is None:
        return actual is None and expected is None
    if isinstance(expected, (int, float)):
        return isinstance(actual, (int, float)) and actual == expected
    if isinstance(expected, str):
        return isinstance(actual, str) and actual == expected
    if isinstance(expected, list):
        if not isinstance(actual, (list, tuple)) or len(actual) != len(expected):
            return False
        return all(strict_equal(a, e) for a, e in zip(actual, expected))
    if isinstance(expected, dict):
        if not isinstance(actual, dict) or set(actual) != set(expected):
            return False
        return all(strict_equal(actual[k], expected[k]) for k in expected)
    raise TypeError(f"JSON で表せない期待値: {expected!r}")
