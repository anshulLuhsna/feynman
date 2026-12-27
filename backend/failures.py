"""Works out why an outside service failed, so that the UI can say something useful.

Sarvam: https://docs.sarvam.ai/api/getting-started/errors-troubleshooting.md
Exa: https://docs.exa.ai/reference/error-codes
"""
import asyncio

import httpx
from websockets.exceptions import ConnectionClosed, InvalidStatus

from backend.contract import ErrorInfo

# Any call would meet these, so they win over what the caller was doing. code: (HTTP status, message)
BLOCKING = {
    "credits_exhausted": (402, "Feynman is out of credits. Your progress is saved."),
    "rate_limited": (429, "Feynman is getting a lot of questions right now. Try again in a moment."),
    "not_configured": (503, "Feynman’s key was not accepted. Check the keys on the server."),
}
TOO_SLOW = "Feynman took too long to answer. Try again."
WAIT = 20.0  # seconds before trying again, when the service does not say


class ServiceError(Exception):
    """A service answered with an error of its own, outside of HTTP."""

    def __init__(self, text: str, code: str | int | None = None, status: int | None = None) -> None:
        super().__init__(text)
        self.code, self.status = str(code or ""), status


def _kind(status: int | None, text: str) -> str | None:
    """From an HTTP status, and the service's own error code or words."""
    text = text.lower()
    if status == 402 or any(x in text for x in ("insufficient_quota", "budget_exhausted", "quota", "credits")):
        return "credits_exhausted"
    if status == 429 or "rate_limit" in text or "rate limit" in text:
        return "rate_limited"
    if status in (401, 403) or "invalid_subscription_key" in text or "invalid_api_key" in text:
        return "not_configured"
    return "timeout" if status in (408, 504) else None


def _own_code(response: httpx.Response) -> str:
    try:
        body = response.json()
        error = body.get("error")
        return str((error.get("code") if isinstance(error, dict) else None) or body.get("tag") or "")
    except (ValueError, AttributeError, httpx.ResponseNotRead):
        return ""


def why(error: BaseException | None) -> tuple[str | None, float | None]:
    """(what went wrong, seconds to wait). It follows the causes of wrapped errors. None if it is nothing we know."""
    for _ in range(6):
        if error is None:
            break
        kind = wait = None
        if isinstance(error, httpx.HTTPStatusError):
            kind = _kind(error.response.status_code, _own_code(error.response))
            try:
                wait = float(error.response.headers.get("retry-after", ""))
            except ValueError:
                pass
        elif isinstance(error, InvalidStatus):
            kind = _kind(error.response.status_code, "")
        elif isinstance(error, ServiceError):
            kind = _kind(error.status, error.code)
        elif isinstance(error, ConnectionClosed) and error.rcvd:
            kind = _kind(None, error.rcvd.reason)
        elif isinstance(error, (httpx.TimeoutException, asyncio.TimeoutError, TimeoutError)):
            kind = "timeout"
        if kind:
            return kind, wait
        error = error.__cause__
    return None, None


def explain(error: BaseException, code: str, message: str, slow: bool = False) -> ErrorInfo:
    """What to tell the learner. `code` and `message` are for a failure with no clearer cause.

    With slow=True, a timeout gets its own code.
    """
    kind, wait = why(error)
    if kind in BLOCKING:
        after = min(max(wait or WAIT, 1), 120) if kind == "rate_limited" else None
        return ErrorInfo(code=kind, message=BLOCKING[kind][1], retryable=True, retry_after=after)
    if kind == "timeout" and slow:
        return ErrorInfo(code="timeout", message=TOO_SLOW, retryable=True)
    return ErrorInfo(code=code, message=message, retryable=True)


def blocks(error: BaseException) -> bool:
    """True if making do without this service would only hide the problem."""
    return why(error)[0] in BLOCKING
