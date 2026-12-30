"""Say plainly whether the database and photos are backed up."""

import argparse
import sys
from datetime import datetime, timedelta, timezone

import boto3

MAX_AGE = timedelta(hours=30)


def _objects(s3, bucket, prefix=""):
    pages = s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix)
    return [o for page in pages for o in page.get("Contents", [])]


def check_database(s3, bucket, now):
    dumps = _objects(s3, bucket, "daily/")
    if not dumps:
        return False, "No database backup yet. Run: make backup-install"
    latest = max(dumps, key=lambda o: o["LastModified"])
    hours = (now - latest["LastModified"]) / timedelta(hours=1)
    text = f"Latest database backup is {hours:.0f}h old, {latest['Size'] / 1e6:.1f} MB ({len(dumps)} kept)"
    return hours * timedelta(hours=1) <= MAX_AGE, text


def check_media(source, backup, media_bucket, backup_bucket):
    copied = {o["Key"]: o["Size"] for o in _objects(backup, backup_bucket)}
    photos = _objects(source, media_bucket)
    missing = [o["Key"] for o in photos if copied.get(o["Key"]) != o["Size"]]
    if missing:
        return False, f"{len(missing)} of {len(photos)} photos and files are not backed up. Run: make backup-media"
    return True, f"All {len(photos)} photos and files are backed up"


def check_alerts(sns, topic):
    pages = sns.get_paginator("list_subscriptions_by_topic").paginate(TopicArn=topic)
    subs = [s for page in pages for s in page["Subscriptions"]]
    if any(s["SubscriptionArn"].startswith("arn:") for s in subs):
        return True, "Someone will be emailed if a nightly backup is missed"
    if subs:
        return False, "The alert email is waiting to be confirmed: click the link AWS sent"
    return False, "Nobody is told if backups stop. Run: make backup-alerts EMAIL=you@example.com"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--region", required=True)
    p.add_argument("--backup-region", required=True)
    p.add_argument("--media-bucket", required=True)
    p.add_argument("--media-backup", required=True)
    p.add_argument("--database-backup", required=True)
    p.add_argument("--topic", required=True)
    a = p.parse_args()
    source = boto3.client("s3", region_name=a.region)
    backup = boto3.client("s3", region_name=a.backup_region)
    results = [
        check_database(backup, a.database_backup, datetime.now(timezone.utc)),
        check_media(source, backup, a.media_bucket, a.media_backup),
        check_alerts(boto3.client("sns", region_name=a.region), a.topic),
    ]
    for ok, text in results:
        print(f"  {'OK  ' if ok else 'FAIL'}  {text}")
    return 0 if all(ok for ok, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
