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

To limit where `make ssh` works from, set `allowed_ssh_cidr` when you plan, for example with `TF_VAR_allowed_ssh_cidr=203.0.113.4/32`. Set it every time, or the next apply undoes it. This repository is public, so keep your home address out of it.

## 3. Require people to be signed in to see photos

`production.tfvars` has `require_signed_media = true`. The first time this is set up, or after replacing the key, set it to `false` until this check passes.

Wait at least 10 minutes after step 2, so the API has picked up the key. Sign in, then open any photo in its own tab, so the address starts with `https://thirlwall.ca/media/`. In that tab's developer tools, look under Application > Cookies (Storage in Firefox and Safari). There should be three whose names begin with `CloudFront-`. They belong to `/media`, so other pages don't list them.

Only then set it to `true` and repeat the plan and apply from step 2.

Check that photos load when you're signed in, and not in a private window. If photos stop loading, set it back to `false` and apply again.

Each visit renews the cookies for a week.
