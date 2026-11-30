import re

_KEY_QUERY_RE = re.compile(r"([?&](?:key|api_key|apikey|token|access_token)=)[^&\s'\"]+", re.IGNORECASE)
_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._\-+/=]+", re.IGNORECASE)
_HEADER_SECRET_RE = re.compile(
    r"((?:api-subscription-key|x-goog-api-key|apikey)['\":=\s]+)[^\s,'\";]+",
    re.IGNORECASE,
)


def sanitize_error_message(raw: str | BaseException, *, max_len: int = 240) -> str:
    """Strip credentials, query keys, and bearer tokens before returning or storing error text."""
    text = str(raw or "").strip()
    if not text:
        return "Unexpected upstream service failure."
    text = _KEY_QUERY_RE.sub(r"\1[REDACTED]", text)
    text = _BEARER_RE.sub(r"\1[REDACTED]", text)
    text = _HEADER_SECRET_RE.sub(r"\1[REDACTED]", text)
    text = " ".join(text.split())
    if len(text) > max_len:
        return f"{text[:max_len - 3]}..."
    return text
