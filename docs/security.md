# Turning on the AWS protections

These settings are in Terraform but do nothing until they are applied. Apply them in this order, so photos never stop loading.

## 1. Deploy the site

It has to know about photo cookies before anything asks for them.

```bash
make deploy
```

## 2. Apply the network and CloudFront changes

```bash
terraform -chdir=terraform/environments/production init
```

```bash
terraform -chdir=terraform/environments/production plan -var-file=production.tfvars -target=module.network -target=module.cdn -out=security.tfplan
```

Terraform asks for `var.db_password`. For the server you have it changes nothing, so any answer will do, but give the real one if you have it. For a new server it becomes the database password.

It should destroy nothing and not mention `aws_instance`. If it does either, stop. Otherwise:

```bash
terraform -chdir=terraform/environments/production apply security.tfplan
```

This:

- limits the API server to traffic from CloudFront (`make ssh` still works)
- sends the usual browser security headers
- lets the API's own "not found" and "not allowed" answers through, instead of replacing them with the home page
- makes the key for photo cookies

To limit where SSH works from, put your address in `terraform/environments/production/local.auto.tfvars`:

```
allowed_ssh_cidr = "203.0.113.4/32"
```

Terraform reads that file by itself, and Git ignores it, because this repository is public. Anyone running Terraform from another computer needs the file too, or their apply opens SSH to everyone again. If your address changes, `make ssh`, `make logs`, `make deploy-be` and the backup commands that use the server stop connecting until you update the file, then plan and apply with `-target=module.network`. The site and the nightly backup aren't affected.

## 3. Require people to be signed in to see photos

`production.tfvars` has `require_signed_media = true`. The first time this is set up, or after replacing the key, set it to `false` until this check passes.

Wait at least 10 minutes after step 2, so the API has picked up the key. Sign in, then open any photo in its own tab, so the address starts with `https://thirlwall.ca/media/`. In that tab's developer tools, look under Application > Cookies (Storage in Firefox and Safari). There should be three whose names begin with `CloudFront-`. They belong to `/media`, so other pages don't list them.

Only then set it to `true` and repeat the plan and apply from step 2.

Check that photos load when you're signed in, and not in a private window. If photos stop loading, set it back to `false` and apply again.

Each visit renews the cookies for a week.
