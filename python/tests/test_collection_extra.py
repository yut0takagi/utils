"""collection の Python だけのテスト（関数の key・入力を変えないこと・タプル）。"""

from __future__ import annotations

import copy

import pytest

from takachanman_utils.collection import (
    chunk,
    count_by,
    deep_merge,
    get_path,
    group_by,
    index_by,
    omit,
    pick,
    sort_by,
    uniq_by,
)

PEOPLE = [
    {"name": "Sato", "age": 30, "team": {"id": 2}},
    {"name": "suzuki", "age": 25, "team": {"id": 1}},
    {"name": "SATO", "age": 41, "team": {"id": 2}},
    {"name": "Tanaka", "age": None, "team": {"id": 1}},
]


def test_function_keys() -> None:
    lower = lambda p: p["name"].lower()  # noqa: E731
    assert uniq_by(PEOPLE, lower) == [PEOPLE[0], PEOPLE[1], PEOPLE[3]]
    assert group_by([1, 2, 3, 4, 5], lambda n: n % 2 == 0) == {"false": [1, 3, 5], "true": [2, 4]}
    assert count_by(PEOPLE, lambda p: p["team"]) == {'{"id":2}': 2, '{"id":1}': 2}
    assert index_by(PEOPLE, lower) == {"sato": PEOPLE[2], "suzuki": PEOPLE[1], "tanaka": PEOPLE[3]}
    assert sort_by(PEOPLE, lambda p: p["age"], reverse=True) == [PEOPLE[2], PEOPLE[0], PEOPLE[1], PEOPLE[3]]


def test_function_key_returning_tuple_is_compared_as_list() -> None:
    assert uniq_by([(1, 2), [1, 2], (2, 1)], None) == [(1, 2), (2, 1)]


def test_key_value_that_is_not_json_raises() -> None:
    with pytest.raises(ValueError):
        uniq_by([1, 2], lambda n: {n})
    with pytest.raises(ValueError):
        group_by([1], lambda n: object())


def test_inputs_are_not_changed() -> None:
    people = copy.deepcopy(PEOPLE)
    sort_by(people, "age")
    group_by(people, "team.id")
    pick(people[0], ["name"])
    omit(people[0], ["name"])
    assert people == PEOPLE

    base = {"a": {"b": [1, 2]}, "c": 1}
    override = {"a": {"d": {"e": 1}}}
    merged = deep_merge(base, override)
    merged["a"]["b"].append(3)
    merged["a"]["d"]["e"] = 99
    assert base == {"a": {"b": [1, 2]}, "c": 1}
    assert override == {"a": {"d": {"e": 1}}}


def test_results_are_new_objects() -> None:
    items = [1, 2, 3]
    parts = chunk(items, 3)
    parts[0].append(4)
    assert items == [1, 2, 3]
    obj = {"a": 1}
    assert pick(obj, ["a"]) is not obj
    assert omit(obj, []) is not obj
    assert sort_by(items, None) is not items


def test_tuples_are_accepted_as_lists() -> None:
    assert chunk((1, 2, 3), 2) == [[1, 2], [3]]
    assert get_path({"a": (10, 20)}, "a.1") == 20
    assert pick({"a": 1, "b": 2}, ("b",)) == {"b": 2}


def test_get_path_segments() -> None:
    data = {"a": [{"b": 1}], "1": "one"}
    assert get_path(data, ["a", 0, "b"]) == 1
    assert get_path(data, [1]) == "one"  # 辞書では整数も文字列のキーとして引く
    assert get_path(data, ["a", -1, "b"]) is None
    with pytest.raises(ValueError):
        get_path(data, ["a", True])
    with pytest.raises(ValueError):
        get_path(data, ["a", 1.5])


def test_sort_by_nan_raises() -> None:
    with pytest.raises(ValueError):
        sort_by([1.0, float("nan")], None)


def test_unhashable_keys_raise_value_error() -> None:
    with pytest.raises(ValueError):
        pick({"a": 1}, [["a"]])
    with pytest.raises(ValueError):
        omit({"a": 1}, [["a"]])
