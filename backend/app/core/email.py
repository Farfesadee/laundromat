"""Transactional email through SMTP. Failures never break the user flow."""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from app.core.config import settings

log = logging.getLogger("spinease.email")


def send_email(to: str, subject: str, text: str) -> bool:
    """Send one plain text email. Returns True when it was accepted."""
    if not to or "@" not in to or not settings.email_configured:
        log.warning("Email skipped: recipient or SMTP settings missing (to=%s)", to)
        return False
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.SMTP_FROM
    message["To"] = to
    message.set_content(text)
    try:
        if settings.SMTP_PORT == 465:
            client = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)
        else:
            client = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)
        with client:
            if settings.SMTP_PORT != 465 and settings.SMTP_USE_TLS:
                client.starttls()
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                client.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            client.send_message(message)
        log.info("Email accepted by SMTP for %s", to)
        return True
    except Exception:
        log.exception("Could not send email to %s", to)
        return False


def welcome_email(to: str, name: str) -> bool:
    who = (name or "there").strip()
    text = (
        f"Hi {who},\n\n"
        "Welcome to SpinEase.\n\n"
        "Your account is ready. You can join the queue, book a drop-off, add a coffee "
        "and see every wash in one place.\n\n"
        "Open your account: https://spineaselaundry.com/login\n\n"
        "We are at 7 Bajulaye Street, Shomolu, Lagos.\n\n"
        "Go gently. Come back soon.\n"
        "SpinEase Laundromat and Cafe\n"
    )
    return send_email(to, "Welcome to SpinEase", text)


def password_reset_email(to: str, name: str, link: str) -> bool:
    who = (name or "there").strip()
    text = (
        f"Hi {who},\n\n"
        "We received a request to reset your SpinEase password.\n\n"
        f"Reset it here: {link}\n\n"
        "This link expires in 30 minutes. If you did not ask for a reset, you can ignore this email.\n\n"
        "Go gently. Come back soon.\n"
        "SpinEase Laundromat and Cafe\n"
    )
    return send_email(to, "Reset your SpinEase password", text)


def promotional_email(to: str, name: str, subject: str, message: str) -> bool:
    who = (name or "there").strip()
    text = (
        f"Hi {who},\n\n{message}\n\n"
        "You are receiving this because you asked for news and updates from SpinEase. "
        "You can change this any time in your account.\n\n"
        "Go gently. Come back soon.\n"
        "SpinEase Laundromat and Cafe\n"
    )
    return send_email(to, subject, text)


def order_email(to: str, name: str, order_no: int, total_naira: str) -> bool:
    who = (name or "there").strip()
    text = (
        f"Hi {who},\n\n"
        f"Your SpinEase order {order_no} is confirmed.\n"
        f"Total: {total_naira}\n\n"
        "You can follow your wash here: https://spineaselaundry.com/orders\n\n"
        "Be here ten minutes before your turn. If you are online, we add you to the queue "
        "once payment is confirmed.\n\n"
        "Go gently. Come back soon.\n"
        "SpinEase Laundromat and Cafe\n"
    )
    return send_email(to, f"SpinEase order {order_no} confirmed", text)
