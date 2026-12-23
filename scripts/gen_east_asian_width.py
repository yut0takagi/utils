"""display_width 用の文字幅の表（typescript/src/_eaw.ts）を Python の unicodedata から作る。

幅の決め方は python/src/takachanman_utils/japanese.py の display_width と同じ。
- 一般カテゴリが Mn・Me（結合文字）か Cc（制御文字）なら 0
- East Asian Width が W か F なら 2
- それ以外は 1

表は幅が 1 でない範囲だけを持つ。Unicode の版は実行した Python の unicodedata で決まるので、
なるべく新しい Python で回す:
    uv run --python 3.14 --no-project python scripts/gen_east_asian_width.py
--check を付けると、書き換えずに今のファイルと一致するかだけを確かめる。
"""

from __future__ import annotations

import platform
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "typescript/src/_eaw.ts"


def width(cp: int) -> int:
    ch = chr(cp)
    if unicodedata.category(ch) in ("Mn", "Me", "Cc"):
        return 0
    if unicodedata.east_asian_width(ch) in ("W", "F"):
        return 2
    return 1


def ranges() -> list[tuple[int, int, int]]:
    """幅が 1 でない連続した範囲を (始め, 終わり, 幅) で返す。"""
    out: list[tuple[int, int, int]] = []
    for cp in range(0x110000):
        w = width(cp)
        if w == 1:
            continue
        if out and out[-1][1] == cp - 1 and out[-1][2] == w:
            out[-1] = (out[-1][0], cp, w)
        else:
            out.append((cp, cp, w))
    return out


def render() -> str:
    rows = ranges()
    body = []
    line: list[str] = []
    for start, end, w in rows:
        line.append(f"0x{start:x}, 0x{end:x}, {w},")
        if len(line) == 6:
            body.append("  " + " ".join(line))
            line = []
    if line:
        body.append("  " + " ".join(line))
    return (
        "// display_width 用の文字幅の表。scripts/gen_east_asian_width.py が作る（手で直さない）\n"
        f"// Unicode {unicodedata.unidata_version}（Python {platform.python_version()} の unicodedata）\n"
        "// [始め, 終わり, 幅] の 3 つ組を始めの昇順に並べたもの。ここに無い文字の幅は 1\n"
        f"export const UNICODE_VERSION = \"{unicodedata.unidata_version}\";\n"
        "\n"
        "export const WIDTH_RANGES: readonly number[] = [\n" + "\n".join(body) + "\n];\n"
    )


def main() -> int:
    text = render()
    if "--check" in sys.argv[1:]:
        current = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        if current != text:
            print(f"{OUT.relative_to(ROOT)} が古い。scripts/gen_east_asian_width.py を回す", file=sys.stderr)
            return 1
        return 0
    OUT.write_text(text, encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: Unicode {unicodedata.unidata_version}、{text.count(chr(10))} 行")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
