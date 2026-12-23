"""ハッシュ・待ち時間の計算・リトライ。"""

from __future__ import annotations

import hashlib
import hmac
import math
import time
from typing import Callable, TypeVar

__all__ = ["sha256_hex", "hmac_sha256_hex", "backoff_delays", "retry"]

T = TypeVar("T")


def _to_bytes(value: str | bytes | bytearray | memoryview, name: str) -> bytes:
    """文字列は UTF-8 のバイト列にし、バイト列はそのまま使う。"""
    if isinstance(value, str):
        try:
            return value.encode("utf-8")
        except UnicodeEncodeError as error:
            raise ValueError(f"{name} に UTF-8 にできない文字（対になっていないサロゲート）がある") from error
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value)
    raise ValueError(f"{name} は文字列かバイト列で渡す（{type(value).__name__} が来た）")


def sha256_hex(text: str | bytes) -> str:
    """文字列（UTF-8）かバイト列の SHA-256 を 16 進の小文字で返す。"""
    return hashlib.sha256(_to_bytes(text, "text")).hexdigest()


def hmac_sha256_hex(key: str | bytes, message: str | bytes) -> str:
    """HMAC-SHA256 を 16 進の小文字で返す（文字列は UTF-8 にしてから使う）。カタログ外の補助。"""
    return hmac.new(_to_bytes(key, "key"), _to_bytes(message, "message"), hashlib.sha256).hexdigest()


def _check_non_negative(value: object, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        raise ValueError(f"{name} は 0 以上の有限の数で渡す（{value!r} が来た）")
    return float(value)


def _check_count(value: object, name: str, minimum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise ValueError(f"{name} は {minimum} 以上の整数で渡す（{value!r} が来た）")
    return value


def backoff_delays(
    attempts: int,
    *,
    base: float = 1.0,
    factor: float = 2.0,
    max_delay: float | None = None,
) -> list[float]:
    """リトライの待ち時間（秒）を base × factor^i の順に attempts 個返す。max_delay を超える値は max_delay にする。"""
    count = _check_count(attempts, "attempts", 0)
    start = _check_non_negative(base, "base")
    step = _check_non_negative(factor, "factor")
    cap = None if max_delay is None else _check_non_negative(max_delay, "max_delay")
    delays: list[float] = []
    # factor^i は掛け算を重ねて作る（言語ごとの pow の誤差の違いを避ける）
    power = 1.0
    for _ in range(count):
        delay = start * power
        delays.append(cap if cap is not None and delay > cap else delay)
        power *= step
    return delays


def retry(
    fn: Callable[[], T],
    *,
    attempts: int = 3,
    base: float = 1.0,
    factor: float = 2.0,
    max_delay: float | None = None,
    retry_if: Callable[[Exception], bool] | None = None,
    sleep: Callable[[float], object] | None = None,
) -> T:
    """fn を最大 attempts 回呼び、失敗のたびに backoff_delays の順に待つ。最後の失敗はそのまま投げる。"""
    if not callable(fn):
        raise ValueError("fn は呼び出せるもので渡す")
    count = _check_count(attempts, "attempts", 1)
    delays = backoff_delays(count - 1, base=base, factor=factor, max_delay=max_delay)
    wait = time.sleep if sleep is None else sleep
    for i in range(count):
        try:
            return fn()
        except Exception as error:
            if retry_if is not None and not retry_if(error):
                raise
            if i == count - 1:
                raise
            wait(delays[i])
    raise AssertionError("ここには来ない")
