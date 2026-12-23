"""Slack の書式と署名・URL の組み立てとリダイレクト先の確認。"""

from __future__ import annotations

import math
import re
import time
from typing import Any, Collection, Mapping, Sequence

from .formats import _quote, _to_text, to_query_string
from .runtime import hmac_sha256_hex

__all__ = [
    "slack_escape",
    "slack_link",
    "markdown_to_slack",
    "verify_slack_signature",
    "build_url",
    "is_safe_redirect",
]

# 空白（JavaScript の \s と同じ）と制御文字
_SPACE_OR_CONTROL = re.compile(r"[\x00-\x20\x7f-\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]")
_HTTP_URL = re.compile(r"https?://[^/?#]+", re.IGNORECASE | re.ASCII)


def slack_escape(text: str) -> str:
    """Slack に送る文字列の & < > を &amp; &lt; &gt; にする。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def slack_link(url: str, *, text: str | None = None) -> str:
    """Slack のリンク <url|text> を作る（url は http か https だけ）。"""
    if not isinstance(url, str) or not _HTTP_URL.match(url):
        raise ValueError("url は http:// か https:// で始まる URL で渡す")
    if _SPACE_OR_CONTROL.search(url):
        raise ValueError("url に空白や制御文字が入っている")
    # | < > は Slack の書式を壊すのでパーセントエンコードする
    url = url.replace("|", "%7C").replace("<", "%3C").replace(">", "%3E")
    if text is None or text == "":
        return f"<{url}>"
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    return f"<{url}|{slack_escape(text).replace('|', '｜')}>"


# ---- Markdown → mrkdwn ----

_FENCE_OPEN = re.compile(r"[ \t]*```[^`]*")
_FENCE_CLOSE = re.compile(r"[ \t]*```[ \t]*")
_HEADING = re.compile(r"#{1,6}[ \t]+([\s\S]*)")
_HEADING_CLOSE = re.compile(r"[ \t]+#+[ \t]*$")
_LIST = re.compile(r"([ \t]*)[-*+] ")
_LINK = re.compile(r"\[([^\]]*)\]\(([^() \t]+)\)")
_NB = r"[^ \t\u3000]"  # 空白でない 1 文字
_EMPHASIS = re.compile(
    r"(?<![A-Za-z0-9])(?:"
    rf"\*\*(?={_NB})([\s\S]+?)(?<={_NB})\*\*"
    rf"|__(?={_NB})([\s\S]+?)(?<={_NB})__"
    rf"|~~(?={_NB})([\s\S]+?)(?<={_NB})~~"
    rf"|\*(?={_NB})([\s\S]+?)(?<={_NB})\*"
    rf"|_(?={_NB})([\s\S]+?)(?<={_NB})_"
    r")(?![A-Za-z0-9])"
)
_CODE_MARK = re.compile("\ue000([0-9]+)\ue001")
_LINK_MARK = re.compile("\ue002([0-9]+)\ue003")


def _emphasis(text: str, in_bold: bool) -> str:
    """太字・斜体・取り消し線を mrkdwn にする。太字の中の太字の印は外す。"""

    def repl(m: re.Match[str]) -> str:
        bold = m.group(1) if m.group(1) is not None else m.group(2)
        if bold is not None:
            inner = _emphasis(bold, True)
            return inner if in_bold else "*" + inner + "*"
        if m.group(3) is not None:
            return "~" + _emphasis(m.group(3), in_bold) + "~"
        italic = m.group(4) if m.group(4) is not None else m.group(5)
        return "_" + _emphasis(italic, in_bold) + "_"

    return _EMPHASIS.sub(repl, text)


def _protect_code(text: str, codes: list[str]) -> str:
    """インラインコード（同じ数の ` で閉じた範囲）を目印に置き換える。"""
    out: list[str] = []
    i, n = 0, len(text)
    while i < n:
        if text[i] != "`":
            j = text.find("`", i)
            j = n if j < 0 else j
            out.append(text[i:j])
            i = j
            continue
        run_end = i
        while run_end < n and text[run_end] == "`":
            run_end += 1
        size = run_end - i
        close = -1
        k = run_end
        while k < n:
            start = text.find("`", k)
            if start < 0:
                break
            end = start
            while end < n and text[end] == "`":
                end += 1
            if end - start == size:
                close = end
                break
            k = end
        if close < 0:
            out.append(text[i:run_end])
            i = run_end
        else:
            codes.append(text[i:close])
            out.append(f"\ue000{len(codes) - 1}\ue001")
            i = close
    return "".join(out)


def _inline(text: str, in_bold: bool) -> str:
    codes: list[str] = []
    links: list[str] = []
    text = _protect_code(text, codes)

    def link(m: re.Match[str]) -> str:
        label = _emphasis(slack_escape(m.group(1)), in_bold).replace("|", "｜")
        url = slack_escape(m.group(2)).replace("|", "%7C")
        links.append(f"<{url}|{label}>" if label else f"<{url}>")
        return f"\ue002{len(links) - 1}\ue003"

    text = _LINK.sub(link, text)
    text = _emphasis(slack_escape(text), in_bold)
    text = _LINK_MARK.sub(lambda m: links[int(m.group(1))], text)
    return _CODE_MARK.sub(lambda m: codes[int(m.group(1))], text)


def _convert_line(line: str) -> str:
    heading = _HEADING.fullmatch(line)
    if heading:
        content = _HEADING_CLOSE.sub("", heading.group(1)).rstrip(" \t")
        if content:
            return "*" + _inline(content, True) + "*"
    bullet = _LIST.match(line)
    if bullet:
        return bullet.group(1) + "• " + _inline(line[bullet.end() :], False)
    return _inline(line, False)


def markdown_to_slack(text: str) -> str:
    """Markdown を Slack の mrkdwn にする（コードの中は変えず、コードの外の & < > はエスケープ）。"""
    if not isinstance(text, str):
        raise ValueError("text は文字列で渡す")
    out: list[str] = []
    in_fence = False
    for raw in text.split("\n"):
        line, cr = (raw[:-1], "\r") if raw.endswith("\r") else (raw, "")
        if in_fence:
            in_fence = not _FENCE_CLOSE.fullmatch(line)
            out.append(raw)
        elif _FENCE_OPEN.fullmatch(line):
            in_fence = True
            out.append(raw)
        else:
            out.append(_convert_line(line) + cr)
    return "\n".join(out)


# ---- 署名 ----


def _same(expected: str, actual: str) -> bool:
    """expected の長さだけ回して比べる（actual の長さや中身で時間が変わらない）。"""
    diff = len(expected) ^ len(actual)
    for i, char in enumerate(expected):
        other = ord(actual[i]) if i < len(actual) else 0
        diff |= ord(char) ^ other
    return diff == 0


def verify_slack_signature(
    signing_secret: str,
    timestamp: str | int,
    body: str | bytes,
    signature: str | None,
    *,
    now: float | None = None,
    tolerance: float = 300,
) -> bool:
    """Slack からのリクエストの署名（v0）と時刻を確かめる。"""
    if not isinstance(signing_secret, str) or signing_secret == "":
        raise ValueError("signing_secret は空でない文字列で渡す")
    if not isinstance(body, (str, bytes, bytearray)):
        raise ValueError("body は文字列かバイト列で渡す")
    if isinstance(tolerance, bool) or not isinstance(tolerance, (int, float)) or not tolerance >= 0:
        raise ValueError("tolerance は 0 以上の数で渡す")
    if now is None:
        current: float = time.time()
    elif isinstance(now, bool) or not isinstance(now, (int, float)) or not math.isfinite(now):
        raise ValueError("now はエポック秒の有限の数で渡す")
    else:
        current = now
    if isinstance(timestamp, int) and not isinstance(timestamp, bool):
        stamp = str(timestamp)
    elif isinstance(timestamp, float) and timestamp.is_integer():
        stamp = str(int(timestamp))
    elif isinstance(timestamp, str):
        stamp = timestamp
    else:
        return False
    if not stamp.isascii() or not stamp.isdigit() or not isinstance(signature, str):
        return False
    if abs(current - int(stamp)) > tolerance:
        return False
    if isinstance(body, str):
        message: str | bytes = f"v0:{stamp}:{body}"
    else:
        message = b"v0:" + stamp.encode("ascii") + b":" + bytes(body)
    return _same("v0=" + hmac_sha256_hex(signing_secret, message), signature)


# ---- URL ----


def _path_segment(value: Any) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        raise ValueError(f"path の要素は文字列か数で渡す（{value!r}）")
    return _quote(_to_text(value))


def build_url(
    base: str,
    *,
    path: str | Sequence[str | int | float] | None = None,
    query: Mapping[str, Any] | None = None,
) -> str:
    """ベース URL にパス（'/' をちょうど 1 つ挟む）とクエリをつなぐ。"""
    if not isinstance(base, str) or base == "":
        raise ValueError("base は空でない文字列で渡す")
    head, hash_mark, fragment = base.partition("#")
    q = head.find("?")
    prefix, search = (head, "") if q < 0 else (head[:q], head[q:])
    if path is not None:
        if isinstance(path, str):
            joined = path
        elif isinstance(path, (list, tuple)):
            joined = "/".join(_path_segment(p) for p in path)
        else:
            raise ValueError("path は文字列か、文字列のリストで渡す")
        prefix = prefix.rstrip("/") + "/" + joined.lstrip("/")
    if query is not None:
        qs = to_query_string(query)
        if qs:
            if search == "":
                search = "?" + qs
            elif search.endswith(("?", "&")):
                search += qs
            else:
                search += "&" + qs
    return prefix + search + hash_mark + fragment


def is_safe_redirect(url: Any, *, allowed_hosts: Collection[str] | None = ()) -> bool:
    """リダイレクト先が自サイトの相対パスか、allowed_hosts のホストへの http(s) の URL なら true。"""
    if allowed_hosts is None:
        allowed_hosts = ()
    if isinstance(allowed_hosts, str) or not isinstance(allowed_hosts, (list, tuple, set, frozenset)):
        raise ValueError("allowed_hosts は文字列のリストで渡す")
    if not all(isinstance(h, str) for h in allowed_hosts):
        raise ValueError("allowed_hosts は文字列のリストで渡す")
    if not isinstance(url, str) or url == "" or "\\" in url or _SPACE_OR_CONTROL.search(url):
        return False
    if url.startswith("/"):
        return not url.startswith("//")
    scheme = _HTTP_URL.match(url)
    if not scheme:
        return False
    authority = re.split(r"[/?#]", url[url.index("//") + 2 :], maxsplit=1)[0]
    host = authority.rpartition("@")[2]
    if host.startswith("["):
        end = host.find("]")
        host = host[: end + 1] if end > 0 else ""
    else:
        host = host.partition(":")[0]
    host = host.lower()
    return host != "" and host in {h.lower() for h in allowed_hosts}
