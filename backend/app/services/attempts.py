"""Slow down guessing on the public forms."""

import time
from collections import deque

from fastapi import HTTPException


class AttemptLimit:
    """At most `limit` failures per `window` seconds, counted for everyone together.

    Counting per visitor would mean trusting an address the visitor can make up.
    Hitting the limit only pauses signup codes; asking for access still works.
    """

    def __init__(self, limit: int, window: int):
        self.limit, self.window = limit, window
        self._failures: deque[float] = deque()

    def check(self) -> None:
        while self._failures and self._failures[0] < time.monotonic() - self.window:
            self._failures.popleft()
        if len(self._failures) >= self.limit:
            raise HTTPException(
                status_code=429,
                detail="Too many wrong codes have been tried. Wait a few minutes, or ask for access without a code.",
            )

    def failed(self) -> None:
        self._failures.append(time.monotonic())

    def reset(self) -> None:
        self._failures.clear()


signup_code_attempts = AttemptLimit(limit=20, window=15 * 60)
