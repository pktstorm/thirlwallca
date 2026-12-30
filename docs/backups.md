# Backups

| What | How | Kept |
|---|---|---|
| Database | Dumped on the server every night at 08:00 UTC | Daily for 35 days, the 1st of each month for 400 days |
| Photos and files | S3 copies each one shortly after it is uploaded or changed | Until you delete them. Replaced versions are kept too |

Both are stored encrypted and private in `us-west-2`; the site runs in `us-east-1`. The server can add database backups but can't read or delete them.

Photos deleted from the site **stay in the backup**. If someone asks for a photo to be removed for good, delete it, and all its versions, from the backup bucket as well. The live bucket keeps its own old copy for 90 days.

Not covered: Cognito passwords (people would set a new one), and losing the whole AWS account.

## Setting up

Terraform creates the buckets, then:

1. `make backup-install` installs the nightly job and runs it once
2. `make backup-media` copies the photos that already exist
3. `make backup-alerts EMAIL=you@example.com` emails you if a night is missed
4. `make backup-status` checks all of it
5. `make db-up`, then `make restore-test`, proves the backup can be restored

Run `make backup-install` again after changing `ops/backup/` or rebuilding the server.

Do 4 and 5 every few months. A backup nobody has restored is only a hope.

## Getting the database back

```bash
make backup-download
make restore-production FILE=backups/latest.dump
make deploy-be
```

The backup is restored beside the live database, and they are swapped only if that works. The site is down for a few seconds. The old database stays on the server, named `thirlwall_before_<time>`, until you remove it. `make deploy-be` applies any migrations newer than the backup.

For an older backup, download it from the database backup bucket and pass it as `FILE`. Delete `backups/` afterwards: it holds private family data.

If the server itself is gone, create a new one with Terraform and deploy to it first. `terraform/modules/compute` has `prevent_destroy` and ignores changes to the setup script, so read the plan carefully.

## Getting photos back

One photo that was deleted or rotated: in the S3 console, open the media bucket, turn on **Show versions** and restore the old one. After 90 days, copy it from the backup bucket.

All of them:

```bash
aws s3 sync "s3://$(terraform -chdir=terraform/environments/production output -raw media_backup_bucket)" s3://thirlwall-media --source-region us-west-2 --region us-east-1
```

This also brings back photos that were deleted on purpose.
