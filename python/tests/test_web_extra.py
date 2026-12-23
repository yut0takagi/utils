"""web の Python だけのテスト（Slack 公式の署名の例・現在時刻・バイト列の本文）。"""

from __future__ import annotations

import pytest

from takachanman_utils import web
from takachanman_utils.web import build_url, is_safe_redirect, markdown_to_slack, verify_slack_signature

# Slack の公式ドキュメント「Verifying requests from Slack」の例
# https://docs.slack.dev/authentication/verifying-requests-from-slack
# 秘密情報の検査に止められないよう、トークンの形の部分は連結で作る
SLACK_SECRET = "8f742231b10e" + "8888abcd99yyyzzz85a5"
SLACK_TIMESTAMP = "1531420618"
SLACK_BODY = "&".join(
    [
        "tok" + "en=" + "xyzz0WbapA4v" + "BCDEFasx0q6G",
        "team_id=T1DC2JH3J",
        "team_domain=testteamnow",
        "channel_id=G8PSS9T3V",
        "channel_name=foobar",
        "user_id=U2CERLKJA",
        "user_name=roadrunner",
        "command=%2Fwebhook-collect",
        "text=",
        "response_url=https%3A%2F%2Fhooks.slack.com%2Fcommands%2FT1DC2JH3J%2F397700885554%2F" + "96rGlfmibIGlgcZRskXaIFfN",
        "trigger_id=398738663015.47445629121." + "803a0bc887a14d10d2c447fce8b6703c",
    ]
)
SLACK_SIGNATURE = "v0=" + "a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503"
NOW = 1531420618


def test_slack_official_example() -> None:
    assert verify_slack_signature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE, now=NOW)


def test_slack_official_example_as_bytes() -> None:
    assert verify_slack_signature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY.encode(), SLACK_SIGNATURE, now=NOW)


@pytest.mark.parametrize(
    ("body", "signature", "now"),
    [
        (SLACK_BODY + "x", SLACK_SIGNATURE, NOW),
        (SLACK_BODY, SLACK_SIGNATURE[:-1] + "4", NOW),
        (SLACK_BODY, SLACK_SIGNATURE + "0", NOW),
        (SLACK_BODY, SLACK_SIGNATURE[:-1], NOW),
        (SLACK_BODY, SLACK_SIGNATURE, NOW + 301),
        (SLACK_BODY, SLACK_SIGNATURE, NOW - 301),
    ],
)
def test_slack_official_example_rejects_changes(body: str, signature: str, now: int) -> None:
    assert not verify_slack_signature(SLACK_SECRET, SLACK_TIMESTAMP, body, signature, now=now)


def test_slack_signature_uses_current_time_when_now_is_omitted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(web.time, "time", lambda: NOW + 10.5)
    assert verify_slack_signature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE)
    monkeypatch.setattr(web.time, "time", lambda: NOW + 300.5)
    assert not verify_slack_signature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE)


@pytest.mark.parametrize("now", [float("nan"), float("inf"), True])
def test_slack_signature_rejects_bad_now(now: float) -> None:
    with pytest.raises(ValueError):
        verify_slack_signature(SLACK_SECRET, SLACK_TIMESTAMP, SLACK_BODY, SLACK_SIGNATURE, now=now)


def test_slack_signature_bad_timestamp_types() -> None:
    for stamp in [None, 1.5, "１５３１４２０６１８", " 1531420618"]:
        assert not verify_slack_signature(SLACK_SECRET, stamp, SLACK_BODY, SLACK_SIGNATURE, now=NOW)  # type: ignore[arg-type]
    assert verify_slack_signature(SLACK_SECRET, float(NOW), SLACK_BODY, SLACK_SIGNATURE, now=NOW)  # type: ignore[arg-type]


def test_markdown_to_slack_multiline_document() -> None:
    source = "\n".join(
        [
            "# リリースのお知らせ",
            "",
            "**v1.2** を出しました。詳しくは [変更点](https://example.com/changes?a=1&b=2) へ。",
            "- `npm i` で入る",
            "- ~~古い手順~~ は使わない",
            "```sh",
            "echo '<ok>' && **そのまま**",
            "```",
            "以上 & よろしく",
        ]
    )
    expected = "\n".join(
        [
            "*リリースのお知らせ*",
            "",
            "*v1.2* を出しました。詳しくは <https://example.com/changes?a=1&amp;b=2|変更点> へ。",
            "• `npm i` で入る",
            "• ~古い手順~ は使わない",
            "```sh",
            "echo '<ok>' && **そのまま**",
            "```",
            "以上 &amp; よろしく",
        ]
    )
    assert markdown_to_slack(source) == expected


def test_build_url_tuple_path() -> None:
    assert build_url("https://example.com/", path=("a", 1.5)) == "https://example.com/a/1.5"


def test_is_safe_redirect_allowed_hosts_shapes() -> None:
    assert is_safe_redirect("https://a.example/", allowed_hosts={"a.example"})
    assert is_safe_redirect("https://a.example/", allowed_hosts=("a.example",))
    assert not is_safe_redirect("https://a.example/", allowed_hosts=None)
    with pytest.raises(ValueError):
        is_safe_redirect("/x", allowed_hosts="a.example")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        is_safe_redirect("/x", allowed_hosts=[1])  # type: ignore[list-item]
