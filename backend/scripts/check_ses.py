"""Work out why approval emails are not arriving.

Run with admin AWS credentials (not the server's role, which can only send):

    make ses-status
    make ses-test TO=someone@example.com      # also sends a real test email
"""

import argparse
import sys

import boto3
from botocore.exceptions import BotoCoreError, ClientError

DOMAIN = "thirlwall.ca"
SENDER = f"Thirlwall.ca <noreply@{DOMAIN}>"

problems: list[str] = []


def report(ok: bool, label: str, fix: str = "") -> None:
    print(f"  {'OK  ' if ok else 'FAIL'}  {label}")
    if not ok:
        problems.append(fix or label)


def check_account(ses) -> None:
    account = ses.get_account()
    quota = account.get("SendQuota", {})
    report(
        account.get("ProductionAccessEnabled", False),
        "SES has production access (out of sandbox)",
        "SES is in SANDBOX mode: it only delivers to addresses you have verified by hand, so every "
        "approval email to a relative is rejected.\n"
        "     Fix: SES console > Account dashboard > Request production access (choose Transactional).",
    )
    report(
        account.get("SendingEnabled", False),
        "Sending is enabled",
        "Sending is paused for this account. See the SES console > Reputation metrics.",
    )
    print(f"        {quota.get('SentLast24Hours', 0):.0f} sent in the last 24h, limit {quota.get('Max24HourSend', 0):.0f}")


def check_domain(ses) -> None:
    try:
        identity = ses.get_email_identity(EmailIdentity=DOMAIN)
    except ses.exceptions.NotFoundException:
        report(False, f"{DOMAIN} exists in SES in this region",
               f"{DOMAIN} is not set up in SES in this region. Run terraform apply, or check AWS_REGION.")
        return
    report(
        identity.get("VerifiedForSendingStatus", False),
        f"{DOMAIN} is verified for sending",
        f"{DOMAIN} is not verified. SES gives up after 72 hours if the DNS records were not visible in time "
        "(likely if the nameservers moved to Route53 later).\n"
        "     Fix: check the nameservers point at Route53, then re-create the identity: "
        "terraform apply -replace=module.email.aws_ses_domain_identity.main",
    )
    dkim = identity.get("DkimAttributes", {}).get("Status")
    report(dkim == "SUCCESS", f"DKIM signing ({dkim})",
           "DKIM is not verified, so Gmail and Outlook may send mail to spam. Check the _domainkey CNAMEs.")
    mail_from = identity.get("MailFromAttributes", {}).get("MailFromDomainStatus")
    report(mail_from == "SUCCESS", f"Custom MAIL FROM / SPF ({mail_from or 'not configured'})",
           "SPF is not aligned with the domain. Run terraform apply to add the mail.thirlwall.ca records.")


def check_recipient(ses, to: str) -> None:
    try:
        entry = ses.get_suppressed_destination(EmailAddress=to)["SuppressedDestination"]
    except ses.exceptions.NotFoundException:
        report(True, f"{to} is not on the suppression list")
        return
    report(False, f"{to} is not on the suppression list",
           f"SES silently drops mail to {to} after an earlier {entry['Reason']}.\n"
           f"     Fix: aws sesv2 delete-suppressed-destination --email-address {to}")


def send_test(ses, to: str) -> None:
    try:
        ses.send_email(
            FromEmailAddress=SENDER,
            Destination={"ToAddresses": [to]},
            Content={"Simple": {
                "Subject": {"Data": "Thirlwall.ca test email"},
                "Body": {"Text": {"Data": "If you can read this, Thirlwall.ca email is working."}},
            }},
        )
        report(True, f"Test email accepted for {to} (check the inbox and spam folder)")
    except ClientError as exc:
        report(False, "Test email accepted", f"Test email refused: {exc.response['Error']['Message']}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--to", help="also check this recipient and send them a test email")
    args = parser.parse_args()

    ses = boto3.client("sesv2", region_name=args.region)
    print(f"\nSES status for {DOMAIN} ({args.region})\n")
    try:
        check_account(ses)
        check_domain(ses)
        if args.to:
            check_recipient(ses, args.to)
            send_test(ses, args.to)
    except (ClientError, BotoCoreError) as exc:
        print(f"\nCould not query SES: {exc}")
        return 2

    if not problems:
        print("\nEverything looks healthy.")
        return 0
    print("\nWhat to fix:")
    for i, problem in enumerate(problems, 1):
        print(f"  {i}. {problem}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
