from datetime import datetime, timedelta, timezone

from scripts.check_backups import check_alerts, check_database, check_media

NOW = datetime(2026, 1, 2, tzinfo=timezone.utc)


class Fake:
    """Stands in for an S3 or SNS client: every listing returns the given pages."""

    def __init__(self, *pages):
        self.pages = pages

    def get_paginator(self, _name):
        return self

    def paginate(self, **_kwargs):
        return self.pages


def _dump(hours):
    return {"Key": "daily/x", "Size": 5_000_000, "LastModified": NOW - timedelta(hours=hours)}


def test_database_backup_must_exist_and_be_recent():
    assert not check_database(Fake({}), "b", NOW)[0]
    assert not check_database(Fake({"Contents": [_dump(31)]}), "b", NOW)[0]
    assert check_database(Fake({"Contents": [_dump(50)]}, {"Contents": [_dump(5)]}), "b", NOW)[0]


def test_every_photo_must_be_copied_at_the_same_size():
    photos = Fake({"Contents": [{"Key": "a", "Size": 1}]}, {"Contents": [{"Key": "b", "Size": 2}]})
    partial = Fake({"Contents": [{"Key": "a", "Size": 1}, {"Key": "b", "Size": 9}]})
    assert check_media(photos, photos, "m", "b")[0]
    ok, text = check_media(photos, partial, "m", "b")
    assert not ok and text.startswith("1 of 2")


def test_alerts_need_a_confirmed_subscriber():
    def subs(*arns):
        return Fake({"Subscriptions": [{"SubscriptionArn": a} for a in arns]})

    assert not check_alerts(subs(), "t")[0]
    assert not check_alerts(subs("PendingConfirmation"), "t")[0]
    assert check_alerts(subs("arn:aws:sns:x"), "t")[0]
