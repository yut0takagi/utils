"""runtime の Python だけのテスト（長い入力・バイト列・HMAC・リトライ）。"""

from __future__ import annotations

import pytest

from takachanman_utils import runtime
from takachanman_utils.runtime import backoff_delays, hmac_sha256_hex, retry, sha256_hex


def test_sha256_million_a() -> None:
    # NIST FIPS 180-4 の例: 'a' を 100 万個
    assert sha256_hex("a" * 1_000_000) == "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"


def test_sha256_bytes_matches_str() -> None:
    assert sha256_hex(b"abc") == sha256_hex("abc")
    assert sha256_hex(bytearray("日本語".encode())) == sha256_hex("日本語")


# RFC 4231 の 4.2〜4.8（Test Case 1〜7）
RFC4231 = [
    (bytes([0x0B]) * 20, b"Hi There", "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"),
    (b"Jefe", b"what do ya want for nothing?", "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"),
    (bytes([0xAA]) * 20, bytes([0xDD]) * 50, "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe"),
    (bytes(range(1, 26)), bytes([0xCD]) * 50, "82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b"),
    # Test Case 5 は先頭 128 ビットだけが示されている
    (bytes([0x0C]) * 20, b"Test With Truncation", "a3b6167473100ee06e0c796c2955552b"),
    (
        bytes([0xAA]) * 131,
        b"Test Using Larger Than Block-Size Key - Hash Key First",
        "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
    ),
    (
        bytes([0xAA]) * 131,
        b"This is a test using a larger than block-size key and a larger than block-size data."
        b" The key needs to be hashed before being used by the HMAC algorithm.",
        "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2",
    ),
]


@pytest.mark.parametrize(("key", "data", "expected"), RFC4231)
def test_hmac_rfc4231(key: bytes, data: bytes, expected: str) -> None:
    assert hmac_sha256_hex(key, data).startswith(expected)


def test_hmac_str_is_utf8() -> None:
    assert hmac_sha256_hex("Jefe", "what do ya want for nothing?") == RFC4231[1][2]
    assert hmac_sha256_hex("鍵", "本文") == hmac_sha256_hex("鍵".encode(), "本文".encode())


@pytest.mark.parametrize(("key", "message"), [("\ud800", "x"), ("k", "\udc00"), (1, "x"), ("k", None)])
def test_hmac_rejects_bad_input(key: object, message: object) -> None:
    with pytest.raises(ValueError):
        hmac_sha256_hex(key, message)  # type: ignore[arg-type]


class Boom(Exception):
    pass


class Flaky:
    """指定した回数だけ失敗してから値を返す。"""

    def __init__(self, failures: int, errors: list[Exception] | None = None) -> None:
        self.failures = failures
        self.calls = 0
        self.errors = errors or [Boom(f"失敗 {i}") for i in range(failures)]

    def __call__(self) -> str:
        self.calls += 1
        if self.calls <= self.failures:
            raise self.errors[self.calls - 1]
        return "ok"


def test_retry_returns_first_success_without_sleep() -> None:
    sleeps: list[float] = []
    fn = Flaky(0)
    assert retry(fn, sleep=sleeps.append) == "ok"
    assert fn.calls == 1
    assert sleeps == []


def test_retry_waits_in_backoff_order() -> None:
    sleeps: list[float] = []
    fn = Flaky(2)
    assert retry(fn, attempts=3, sleep=sleeps.append) == "ok"
    assert fn.calls == 3
    assert sleeps == [1.0, 2.0]


def test_retry_raises_last_error_as_is() -> None:
    sleeps: list[float] = []
    fn = Flaky(3)
    with pytest.raises(Boom) as info:
        retry(fn, attempts=3, base=0.5, factor=3, sleep=sleeps.append)
    assert info.value is fn.errors[-1]
    assert fn.calls == 3
    assert sleeps == [0.5, 1.5]


def test_retry_caps_with_max_delay() -> None:
    sleeps: list[float] = []
    fn = Flaky(4)
    assert retry(fn, attempts=5, base=1, factor=10, max_delay=5, sleep=sleeps.append) == "ok"
    assert sleeps == [1, 5, 5, 5]


def test_retry_if_false_rethrows_immediately() -> None:
    sleeps: list[float] = []
    error = KeyError("やり直さない")
    fn = Flaky(2, [error, Boom("ここまで来ない")])
    with pytest.raises(KeyError) as info:
        retry(fn, retry_if=lambda e: not isinstance(e, KeyError), sleep=sleeps.append)
    assert info.value is error
    assert fn.calls == 1
    assert sleeps == []


def test_retry_if_true_keeps_retrying() -> None:
    seen: list[Exception] = []
    sleeps: list[float] = []
    fn = Flaky(2)

    def retry_if(e: Exception) -> bool:
        seen.append(e)
        return True

    assert retry(fn, retry_if=retry_if, sleep=sleeps.append) == "ok"
    assert seen == fn.errors
    assert sleeps == [1.0, 2.0]


def test_retry_single_attempt_does_not_sleep() -> None:
    sleeps: list[float] = []
    with pytest.raises(Boom):
        retry(Flaky(1), attempts=1, sleep=sleeps.append)
    assert sleeps == []


@pytest.mark.parametrize("attempts", [0, -1, 1.5, True])
def test_retry_rejects_bad_attempts_before_calling(attempts: object) -> None:
    fn = Flaky(0)
    with pytest.raises(ValueError):
        retry(fn, attempts=attempts)  # type: ignore[arg-type]
    assert fn.calls == 0


def test_retry_does_not_catch_keyboard_interrupt() -> None:
    sleeps: list[float] = []

    def fn() -> None:
        raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        retry(fn, sleep=sleeps.append)
    assert sleeps == []


def test_retry_default_sleep_is_time_sleep(monkeypatch: pytest.MonkeyPatch) -> None:
    sleeps: list[float] = []
    monkeypatch.setattr(runtime.time, "sleep", sleeps.append)
    assert retry(Flaky(1), base=0.25) == "ok"
    assert sleeps == [0.25]


def test_backoff_delays_inf_cap() -> None:
    # 大きくなりすぎても max_delay で止まる
    assert backoff_delays(3, base=1, factor=1e308, max_delay=60) == [1, 60, 60]
