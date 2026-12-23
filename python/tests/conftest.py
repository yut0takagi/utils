"""UTILS_CATEGORY で絞ったとき、ほかのカテゴリの追加テスト（test_<カテゴリ>_extra.py）を集めない。"""

from __future__ import annotations

from pathlib import Path

from _shared import CATALOG, selected_categories


def pytest_ignore_collect(collection_path: Path) -> bool | None:
    name = collection_path.name
    if not (name.startswith("test_") and name.endswith("_extra.py")):
        return None
    category = name.removeprefix("test_").removesuffix("_extra.py")
    if category in CATALOG["categories"] and category not in selected_categories():
        return True
    return None
