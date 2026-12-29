"""Send transactional emails via AWS SES.

Sending never raises: callers get an EmailResult and must act on it. A failed
send is the difference between a relative getting in and being locked out, so
it has to reach an admin rather than disappear into the server log.
"""

import asyncio
import logging
from dataclasses import dataclass
from html import escape

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EmailResult:
    sent: bool
    error: str | None = None


def _get_ses_client():
    return boto3.client(
        "ses",
        region_name=settings.aws_region,
        config=Config(connect_timeout=5, read_timeout=10, retries={"max_attempts": 2}),
    )


def _explain_ses_error(exc: ClientError) -> str:
    """Turn an SES error into something an admin can act on."""
    code = exc.response.get("Error", {}).get("Code", "Unknown")
    message = exc.response.get("Error", {}).get("Message", "")

    if code == "MessageRejected" and "not verified" in message:
        return (
            "Amazon SES refused the message because an address is not verified. "
            "Either SES is still in sandbox mode (it can then only email verified "
            "addresses) or the thirlwall.ca domain is not verified. "
            "Run `make ses-status` to see which."
        )
    if code in ("AccessDenied", "AccessDeniedException"):
        return "The server is not allowed to send email through SES (IAM permission missing)."
    if code in ("Throttling", "ThrottlingException", "LimitExceededException"):
        return "Amazon SES sending limit reached. Try again later."
    if code == "AccountSendingPausedException":
        return "Amazon SES has paused sending for this account."
    return f"Amazon SES error {code}: {message}"


def _send(to: str, subject: str, html: str, text: str) -> EmailResult:
    try:
        _get_ses_client().send_email(
            Source=settings.email_sender,
            Destination={"ToAddresses": [to]},
            Message={
                "Subject": {"Data": subject, "Charset": "UTF-8"},
                "Body": {
                    "Html": {"Data": html, "Charset": "UTF-8"},
                    "Text": {"Data": text, "Charset": "UTF-8"},
                },
            },
        )
    except ClientError as exc:
        logger.exception("SES rejected email to %s", to)
        return EmailResult(sent=False, error=_explain_ses_error(exc))
    except BotoCoreError as exc:
        # No credentials, no network, timeouts: not ClientErrors.
        logger.exception("Could not reach SES for email to %s", to)
        return EmailResult(sent=False, error=f"Could not reach Amazon SES: {exc}")

    logger.info("Email '%s' accepted by SES for %s", subject, to)
    return EmailResult(sent=True)


def _render(first_name: str, intro: str, button: str, link: str, footer: str) -> str:
    # first_name comes from a public form, so it must be escaped.
    return f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <div style="text-align: center; margin-bottom: 32px;">
            <h1 style="color: #241f19; font-size: 28px; margin: 0;">Thirlwall.ca</h1>
            <p style="color: #5f7a6b; font-size: 14px; margin-top: 4px;">Family History &amp; Heritage</p>
        </div>
        <div style="background: #f4f7f5; border-radius: 12px; padding: 32px; border: 1px solid #c5d6cb;">
            <h2 style="color: #241f19; font-size: 20px; margin-top: 0;">Hi {escape(first_name)},</h2>
            <p style="color: #3d5244; font-size: 16px; line-height: 1.6;">{intro}</p>
            <div style="text-align: center; margin: 32px 0;">
                <a href="{escape(link)}" style="display: inline-block; background: #1a5c30; color: white; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 16px; font-weight: 600;">{button}</a>
            </div>
            <p style="color: #5f7a6b; font-size: 13px; line-height: 1.5;">
                If the button doesn't work, copy this address into your browser:<br>
                <span style="word-break: break-all;">{escape(link)}</span>
            </p>
            <p style="color: #5f7a6b; font-size: 13px; line-height: 1.5;">{footer}</p>
        </div>
    </div>
    """


async def send_setup_email(email: str, first_name: str, link: str, *, is_reset: bool) -> EmailResult:
    """Email the link for choosing a password.

    is_reset: the person already has an account and is choosing a new password,
    as opposed to being welcomed after approval.
    """
    if is_reset:
        subject = "Choose a new password for Thirlwall.ca"
        intro = "Use the button below to choose a new password for the Thirlwall family site."
        button = "Choose a New Password"
        ignore = "If you didn't ask for this, you can safely ignore this email."
    else:
        subject = "You're approved: set up your Thirlwall.ca password"
        intro = (
            "Your request to join the Thirlwall family site has been approved! "
            "One step left: choose a password, and you can start exploring the family tree."
        )
        button = "Create Your Password"
        ignore = "If you didn't request access to Thirlwall.ca, you can safely ignore this email."
    footer = f"This link works once and expires in 7 days. {ignore}"

    if not settings.cognito_user_pool_id:
        logger.info("Dev mode: setup link for %s is %s", email, link)
        return EmailResult(sent=False, error="Email is turned off in development mode.")

    text = f"Hi {first_name},\n\n{intro}\n\n{button}: {link}\n\n{footer}\n\n- Thirlwall.ca"
    html = _render(first_name, intro, button, link, footer)
    # boto3 is blocking; keep it off the event loop.
    return await asyncio.to_thread(_send, email, subject, html, text)
