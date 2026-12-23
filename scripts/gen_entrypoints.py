"""catalog.json から入口のファイルを作る。

- python/src/takachanman_utils/__init__.py（全関数を読み込み直し、__all__ を置く）
- typescript/src/index.ts（全関数を名前で読み込み直す）
- docs/catalog.md（関数の一覧）

関数を足したり消したりしたら、カタログを直してからこれを回す:
    python3 scripts/gen_entrypoints.py
--check を付けると、書き換えずに今のファイルと一致するかだけを確かめる（CI 用）。
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY_INIT = ROOT / "python/src/takachanman_utils/__init__.py"
TS_INDEX = ROOT / "typescript/src/index.ts"
DOCS_CATALOG = ROOT / "docs/catalog.md"


def camel(name: str) -> str:
    return re.sub(r"_([a-z0-9])", lambda m: m.group(1).upper(), name)


def render() -> dict[Path, str]:
    catalog = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
    by_category: dict[str, list[str]] = {c: [] for c in catalog["categories"]}
    for f in catalog["functions"]:
        by_category[f["category"]].append(f["name"])

    py = [
        '"""アプリで使い回す小さな関数集。',
        "",
        "カテゴリごとに読み込める（from takachanman_utils.dates import to_wareki）。",
        "このファイルは scripts/gen_entrypoints.py が catalog.json から作る。手で書き換えない。",
        '"""',
        "",
    ]
    for category, names in by_category.items():
        py.append(f"from .{category} import (")
        py.extend(f"    {n}," for n in names)
        py.append(")")
    py.append("")
    py.append("__all__ = [")
    py.extend(f'    "{n}",' for names in by_category.values() for n in names)
    py.append("]")

    ts = ["// 全カテゴリの入口。scripts/gen_entrypoints.py が catalog.json から作る。手で書き換えない"]
    for category, names in by_category.items():
        ts.append(f"export {{ {', '.join(camel(n) for n in names)} }} from \"./{category}.js\";")

    summaries = {f["name"]: f["summary"] for f in catalog["functions"]}
    doc = [
        "# 関数の一覧",
        "",
        "`catalog.json` から `scripts/gen_entrypoints.py` が作る。手で書き換えない。仕様の詳細は `catalog.json` の `spec` にある。",
        "",
    ]
    for category, names in by_category.items():
        doc += [f"## {category}", "", catalog["categories"][category], "", "| Python | TypeScript | 内容 |", "| --- | --- | --- |"]
        doc += [f"| `{n}` | `{camel(n)}` | {summaries[n]} |" for n in names]
        doc.append("")

    return {
        PY_INIT: "\n".join(py) + "\n",
        TS_INDEX: "\n".join(ts) + "\n",
        DOCS_CATALOG: "\n".join(doc).rstrip("\n") + "\n",
    }


def main() -> int:
    check = "--check" in sys.argv[1:]
    stale = []
    for path, content in render().items():
        current = path.read_text(encoding="utf-8") if path.exists() else ""
        if current == content:
            continue
        if check:
            stale.append(str(path.relative_to(ROOT)))
        else:
            path.write_text(content, encoding="utf-8")
            print(f"書いた: {path.relative_to(ROOT)}")
    if stale:
        print("カタログと食い違っている（python3 scripts/gen_entrypoints.py で作り直す）: " + ", ".join(stale))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
