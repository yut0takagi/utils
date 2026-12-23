"""配列と辞書の操作。"""

from __future__ import annotations

import json
import math
import re
from typing import Any, Callable, Dict, List, Optional, Sequence, Union

__all__ = [
    "chunk",
    "uniq_by",
    "group_by",
    "count_by",
    "index_by",
    "sort_by",
    "pick",
    "omit",
    "deep_merge",
    "get_path",
]

# key は None（要素そのもの）・文字列（get_path の道筋）・関数のどれか
Key = Union[None, str, Callable[[Any], Any]]
PathSegment = Union[str, int]

_INDEX = re.compile(r"[0-9]+")


def _as_list(items: Any, name: str = "items") -> List[Any]:
    if not isinstance(items, (list, tuple)):
        raise ValueError(f"{name} はリストで渡す")
    return list(items)


def _key_getter(key: Key) -> Callable[[Any], Any]:
    if key is None:
        return lambda item: item
    if isinstance(key, str):
        return lambda item: get_path(item, key)
    if callable(key):
        return key
    raise ValueError("key は None・文字列・関数のどれか")


def _number_text(x: Union[int, float]) -> str:
    """数値を JavaScript の String(数値) と同じ表記にする（1.0 → '1'、1e21 → '1e+21'）。"""
    if isinstance(x, int):
        return str(x)
    if not math.isfinite(x):
        return "null"
    if x == 0:
        return "0"
    mantissa, _, exp = repr(abs(x)).partition("e")
    whole, _, frac = mantissa.partition(".")
    digits = whole + frac
    point = len(whole) + (int(exp) if exp else 0)
    stripped = digits.lstrip("0")
    point -= len(digits) - len(stripped)
    digits = stripped.rstrip("0")
    k, n = len(digits), point
    if k <= n <= 21:
        body = digits + "0" * (n - k)
    elif 0 < n <= 21:
        body = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        body = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        suffix = f"e{'+' if e >= 0 else '-'}{abs(e)}"
        body = (digits if k == 1 else digits[0] + "." + digits[1:]) + suffix
    return ("-" if x < 0 else "") + body


def _canonical(value: Any) -> str:
    """辞書のキーを並べ替えた JSON の文字列（比べる・キーにするため）。"""
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float)):
        return _number_text(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_canonical(v) for v in value) + "]"
    if isinstance(value, dict):
        pairs = sorted(((k if isinstance(k, str) else _canonical(k), v) for k, v in value.items()), key=lambda p: p[0])
        return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + _canonical(v) for k, v in pairs) + "}"
    raise ValueError(f"JSON にできない値: {type(value).__name__}")


def _group_key(value: Any) -> str:
    return value if isinstance(value, str) else _canonical(value)


def chunk(items: Sequence[Any], size: int) -> List[List[Any]]:
    """リストを size 個ずつに分ける（最後は余り）。"""
    lst = _as_list(items)
    if isinstance(size, bool) or not isinstance(size, (int, float)) or size != size // 1 or size < 1:
        raise ValueError(f"size は 1 以上の整数: {size!r}")
    n = int(size)
    return [lst[i : i + n] for i in range(0, len(lst), n)]


def uniq_by(items: Sequence[Any], key: Key) -> List[Any]:
    """key で重複を除く（最初に出たものを残す）。比べるのは JSON にした文字列。"""
    get = _key_getter(key)
    seen: set = set()
    out = []
    for item in _as_list(items):
        k = _canonical(get(item))
        if k not in seen:
            seen.add(k)
            out.append(item)
    return out


def group_by(items: Sequence[Any], key: Key) -> Dict[str, List[Any]]:
    """キーの文字列ごとに要素をまとめる（最初に出た順）。"""
    get = _key_getter(key)
    out: Dict[str, List[Any]] = {}
    for item in _as_list(items):
        out.setdefault(_group_key(get(item)), []).append(item)
    return out


def count_by(items: Sequence[Any], key: Key) -> Dict[str, int]:
    """キーの文字列ごとの件数を数える。"""
    get = _key_getter(key)
    out: Dict[str, int] = {}
    for item in _as_list(items):
        k = _group_key(get(item))
        out[k] = out.get(k, 0) + 1
    return out


def index_by(items: Sequence[Any], key: Key) -> Dict[str, Any]:
    """キーの文字列から要素を引ける辞書にする（同じキーは後のものが勝つ）。"""
    get = _key_getter(key)
    out: Dict[str, Any] = {}
    for item in _as_list(items):
        out[_group_key(get(item))] = item
    return out


def _sort_kind(value: Any) -> str:
    if isinstance(value, bool):
        return "bool"
    if isinstance(value, (int, float)):
        if isinstance(value, float) and math.isnan(value):
            raise ValueError("NaN では並べ替えられない")
        return "number"
    if isinstance(value, str):
        return "string"
    raise ValueError(f"並べ替えのキーは数値・文字列・真偽値: {value!r}")


def sort_by(items: Sequence[Any], key: Key, *, reverse: bool = False) -> List[Any]:
    """key で安定に並べ替えた新しいリスト。キーが None の要素は reverse に関係なく最後。"""
    get = _key_getter(key)
    keyed = []
    missing = []
    for item in _as_list(items):
        k = get(item)
        if k is None:
            missing.append(item)
        else:
            keyed.append((k, item))
    if len({_sort_kind(k) for k, _ in keyed}) > 1:
        raise ValueError("並べ替えのキーに種類の違う値（数値と文字列など）が混ざっている")
    keyed.sort(key=lambda pair: pair[0], reverse=bool(reverse))
    return [item for _, item in keyed] + missing


def pick(obj: Dict[Any, Any], keys: Sequence[Any]) -> Dict[Any, Any]:
    """keys にあるキーだけを keys の順に取り出した新しい辞書（無いキーは飛ばす）。"""
    if not isinstance(obj, dict):
        raise ValueError("obj は辞書で渡す")
    try:
        return {k: obj[k] for k in _as_list(keys, "keys") if k in obj}
    except TypeError as exc:
        raise ValueError(f"キーに使えない値がある: {exc}") from None


def omit(obj: Dict[Any, Any], keys: Sequence[Any]) -> Dict[Any, Any]:
    """keys にあるキーを除いた新しい辞書（順は元のまま）。"""
    if not isinstance(obj, dict):
        raise ValueError("obj は辞書で渡す")
    try:
        drop = set(_as_list(keys, "keys"))
    except TypeError as exc:
        raise ValueError(f"キーに使えない値がある: {exc}") from None
    return {k: v for k, v in obj.items() if k not in drop}


def _clone(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _clone(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_clone(v) for v in value]
    return value


def deep_merge(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
    """辞書を入れ子まで重ねた新しい辞書。両方が辞書のキーだけ再帰し、それ以外は override で置き換える。"""
    if not isinstance(base, dict) or not isinstance(override, dict):
        raise ValueError("base と override は辞書で渡す")
    out = {k: _clone(v) for k, v in base.items()}
    for k, v in override.items():
        if k in out and isinstance(out[k], dict) and isinstance(v, dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = _clone(v)
    return out


def _segments(path: Any) -> List[PathSegment]:
    if isinstance(path, str):
        return path.split(".") if path else []
    if isinstance(path, (list, tuple)):
        for seg in path:
            if isinstance(seg, bool) or not isinstance(seg, (str, int)):
                raise ValueError(f"道筋の区切りは文字列か整数: {seg!r}")
        return list(path)
    raise ValueError("path は '.' 区切りの文字列かリストで渡す")


def get_path(obj: Any, path: Union[str, Sequence[PathSegment]], *, default: Any = None) -> Any:
    """'a.b.0.c' のような道筋で値を取り出す。数字の区切りはリストの添字。途中で無ければ default。"""
    cur = obj
    for seg in _segments(path):
        if isinstance(cur, dict):
            k = seg if isinstance(seg, str) else str(seg)
            if k not in cur:
                return default
            cur = cur[k]
        elif isinstance(cur, (list, tuple)):
            if isinstance(seg, int):
                idx: Optional[int] = seg if seg >= 0 else None
            else:
                idx = int(seg) if _INDEX.fullmatch(seg) else None
            if idx is None or idx >= len(cur):
                return default
            cur = cur[idx]
        else:
            return default
    return cur
