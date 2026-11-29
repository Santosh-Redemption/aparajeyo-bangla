"""How a failed YouTube call is classified (Guide §9.1).

The step functions know nothing of Hatchet: the wiring maps NonRetryableException to its
non-retryable error and lets everything else be retried.
"""

from __future__ import annotations


class YouTubeUnavailable(RuntimeError):
    """YouTube did not answer properly. Worth retrying."""


class NonRetryableException(Exception):
    """Retrying cannot help: dead-letter it at once."""


class YouTubeRejected(NonRetryableException):
    """YouTube refused the request."""


class YouTubeQuotaRejected(YouTubeRejected):
    """YouTube says the project's quota for the day is spent."""
