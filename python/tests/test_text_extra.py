"""text の、共通テストケースに書きにくいものを Python だけで確かめる。

トークンの形をした文字列は、GitHub の秘密情報の検査に止められないよう、すべて連結で作る。
"""

from __future__ import annotations

import pytest

from takachanman_utils.text import mask, redact_secrets, slugify, strip_html, to_camel_case, to_snake_case, truncate

PEM_BEGIN = "-----BEGIN " + "RSA PRIV" + "ATE KEY-----"
PEM_END = "-----END " + "RSA PRIV" + "ATE KEY-----"

TOKENS = {
    "slack_bot": "xo" + "xb-" + "1234567890" + "-" + "1234567890123" + "-" + "a" * 24,
    "slack_user": "xo" + "xp-" + "1234567890" + "-" + "9" * 13 + "-" + "b" * 32,
    "slack_app": "xa" + "pp-1-" + "A" * 11 + "-" + "1" * 13 + "-" + "f" * 64,
    "slack_webhook": "https://hooks." + "slack.com/services/" + "T" + "0" * 8 + "/B" + "0" * 8 + "/" + "x" * 24,
    "openai": "s" + "k-" + "a" * 48,
    "openai_project": "s" + "k-proj-" + "a1B2" * 20,
    "anthropic": "s" + "k-ant-api03-" + "b" * 90 + "AA",
    "github_ghp": "gh" + "p_" + "a" * 36,
    "github_gho": "gh" + "o_" + "b" * 36,
    "github_ghu": "gh" + "u_" + "c" * 36,
    "github_ghs": "gh" + "s_" + "d" * 36,
    "github_ghr": "gh" + "r_" + "e" * 36,
    "github_pat": "github" + "_pat_" + "11" + "A" * 20 + "_" + "b" * 59,
    "google": "AI" + "za" + "S" * 35,
    "aws_akia": "AK" + "IA" + "A" * 16,
    "aws_asia": "AS" + "IA" + "B" * 16,
    "jwt": "ey" + "JhbGciOiJIUzI1NiJ9" + "." + "ey" + "JzdWIiOiIxMjMifQ" + "." + "c2lnbmF0dXJl",
    "pem": PEM_BEGIN + "\n" + "MIIB" + "x" * 60 + "\n" + "y" * 64 + "\n" + PEM_END,
}


@pytest.mark.parametrize("name", sorted(TOKENS))
def test_redacts_each_token(name: str) -> None:
    token = TOKENS[name]
    assert redact_secrets(token) == "[REDACTED]"
    assert redact_secrets(f"value={token} です") == "value=[REDACTED] です"
    assert redact_secrets(f"キーは{token}です") == "キーは[REDACTED]です"
    assert redact_secrets(f"({token})", replacement="<secret>") == "(<secret>)"


def test_redacts_bearer_and_multiple_tokens() -> None:
    text = "Authorization: Bearer " + TOKENS["jwt"] + "\n" + TOKENS["openai"] + " と " + TOKENS["aws_akia"]
    assert redact_secrets(text) == "Authorization: Bearer [REDACTED]\n[REDACTED] と [REDACTED]"


def test_redacts_pem_block_and_unterminated_pem() -> None:
    assert redact_secrets("before\n" + TOKENS["pem"] + "\nafter") == "before\n[REDACTED]\nafter"
    assert redact_secrets("x " + PEM_BEGIN + "\nMIIB" + "z" * 40) == "x [REDACTED]"


def test_does_not_redact_lookalikes() -> None:
    short = "s" + "k-" + "a" * 10
    inside_word = "ma" + "sk-" + "a" * 30
    glued = "x" + "gh" + "p_" + "a" * 36
    for text in (short, inside_word, glued, "AK" + "IA" + "abc", "eyJ だけ"):
        assert redact_secrets(text) == text


def test_truncate_and_mask_count_code_points() -> None:
    assert truncate("abcdef", 3, ellipsis="😀") == "ab😀"
    assert mask("abcdef", char="🔒") == "🔒🔒cdef"
    with pytest.raises(ValueError):
        truncate("abc", 1.5)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        truncate("abc", True)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        mask("abc", keep_last=True)  # type: ignore[arg-type]


def test_slugify_and_cases_outside_bmp() -> None:
    assert slugify("\U0001d407\U0001d41e\U0001d425\U0001d425\U0001d428 World") == "hello-world"
    assert to_snake_case("a😀b") == "a_b"
    assert to_camel_case("émile_zola") == "émileZola"


def test_strip_html_unclosed() -> None:
    assert strip_html("a<script>alert(1)") == "a"
    assert strip_html("a<!-- b <p>c</p>") == "a"
    assert strip_html('<p class="x">a</p><P>b</P>') == "a\nb"
