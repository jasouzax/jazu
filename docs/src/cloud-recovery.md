# Cloud setup and recovery

Start from a clean checkout with Node dependencies installed, Terraform >=1.10 available on PATH (or `TERRAFORM_BIN` pointing to its executable), and a public `config.json` selecting the domain, Pages project, Worker, owner email and nodes. Put the bootstrap `CLOUDFLARE_API_TOKEN` in the private `.env`. Multiple accessible accounts require `CLOUDFLARE_ACCOUNT_ID`; otherwise the CLI discovers the account. It discovers the matching zone from the configured domain.

```powershell
node src/main.ts cloud verify
node src/main.ts cloud setup --dry_run
node src/main.ts cloud setup
node src/main.ts cloud plan
```

`cloud setup` (`-co`) provisions dedicated deployment and R2 credentials, generates missing application keys, discovers existing resources, imports their Terraform state and backs it up in a private R2 bucket. Setup does not upload the website, apply infrastructure, change deployed bindings or run database migrations. After reviewing `cloud plan`, run `cloud` to deploy. A fresh installation still needs Google OAuth inputs before authenticated deployment.

For an existing installation whose local state was lost:

```powershell
node src/main.ts cloud recover --dry_run
node src/main.ts cloud recover
node src/main.ts cloud plan
```

`cloud recover` (`-ca`) reuses the supplied credentials and imports existing provider resources; it does not mint API tokens or generate application secrets. If the private remote state is intact, it connects to it and imports discovered resources missing from that state, including after a partially completed apply. If state is absent, it reconstructs state using Terraform's import command, creates the private state bucket if needed, and pushes the recovered state with locking. Website, Worker and database resources are not applied during recovery. Successful imports survive an interrupted run, with the original local state backed up before each retry. A conflicting lineage, mismatched resource ID, ambiguous name, denied API response or unexpected Worker route stops recovery rather than assuming a new installation.

Both dry runs perform online GET requests and write only a public inventory report at `.cache/cloud/recovery.json`; they do not modify `.env`, Terraform state or provider resources. Ordinary `cloud --dry_run` remains the separate offline build preparation mode.

Backend handoff runs in an empty backend-only directory so Terraform never prompts to copy local state during unattended initialization. It pushes a private snapshot with locking, verifies every remote resource and output, and only then retires the default local state filename. The original bytes remain in `terraform.tfstate.before-remote-*`. If the process stops after uploading, its migration record permits a retry to verify that exact upload and finish connecting the main workspace, including S3's initialization of a fresh state lineage. It never forces an overwrite of an unrelated state.

The inventory uses the selected Worker's actual storage bindings and exact configured identities. It maps Pages, R2, KV, D1, Worker scripts/subdomain settings/routes, configured DNS records and supported node Access/Tunnel resources. Access applications match their exact configured hostname, including legacy display names. Existing A/AAAA/CNAME site records retain their type, target, proxy setting and TTL. Legacy node CNAME targets are retained when their installations are not managed by the installer, so enrolling another computer does not strand their active connectors. Worker Custom Domains are imported as domain resources instead of competing DNS records; an existing separate origin Worker is preserved only when the selected router already has a matching front route. Ambiguous address records and foreign routes stop discovery. Normal cloud plans and applies include declarative imports for missing resources, so enrollment also repairs partial state without a separate recovery command. Unrelated projects and staging resources are not adopted merely because they are in the account. Resources that do not yet exist remain creations for the later deployment plan. Large R2 asset objects are uploaded by the publication workflow; recovery does not enumerate or download their contents. Durable Object namespaces are retained through the Worker's existing identity; deployment inspects its migration metadata before proposing any namespace additions.

## Bootstrap permissions and generated credentials

Keep the configured account's Account Settings Read, Pages Edit, Workers Scripts Edit, R2 Storage Edit, KV Storage Edit, D1 Edit, Cloudflare Tunnel Edit, Access Apps and Policies Edit, and Access Service Tokens Edit permissions. The selected zone needs DNS Edit and Workers Routes Edit. Token inspection needs User API Tokens Read for user tokens, or Account API Tokens Read for account-owned tokens. Setup additionally needs **User API Tokens Edit**, or **Account API Tokens Edit** for an account-owned bootstrap token. Verification and recovery do not need token-creation permission.

The deployment token is limited to the selected account and zone, plus token-policy inspection. It cannot create additional tokens. Its value is saved as `JAZU_DEPLOY_API_TOKEN` and used by the Terraform subprocess. R2's separate credential uses the selected account's R2 storage grant and is saved as `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`. Existing nonempty private values are preserved. Created credentials are saved immediately; if persistence fails, setup attempts to revoke the unrecorded token. Lost one-time credential values cannot be retrieved: a fresh checkout can issue replacements using the bootstrap token. Old issued credentials are not silently revoked.

Keep `.env` private and retain a backup of the bootstrap credential. Local private files and Terraform state remain ignored by Git. Native R2/S3 state lockfiles and lineage checks protect state updates; the state bucket is separate from the public assets bucket and has Terraform deletion protection. A machine loss no longer needs to lose the provider resource mapping.

References: [Cloudflare token creation](https://developers.cloudflare.com/api/user/tokens/methods/create/), [R2 S3 credential derivation](https://developers.cloudflare.com/r2/api/tokens/), [Terraform import](https://developer.hashicorp.com/terraform/cli/import/usage).

## JWT and other existing secrets

Cloudflare exposes binding names, not saved secret values. Normal setup preserves existing deployed secrets with strict binding inheritance, including JWT, Google, VAPID and node keys that are unavailable locally. No secret-extraction endpoint is added. A fresh installation generates a cryptographically random 32-byte JWT key, HMAC/agent/recovery keys and a matching P-256 VAPID pair, once, in `.env`.

If the JWT is unavailable locally and you deliberately want a replacement rather than inheritance:

```powershell
node src/main.ts cloud setup --rotate_jwt
```

This prepares a random base64url JWT key locally; it becomes active only when a subsequent deployment applies it. Existing local keys are reused on retries. Existing access JWTs signed with the old key become invalid after rotation. Database records and registered passkeys are not deleted. Other deployed secrets are preserved; replacing them can require coordinating OAuth, push clients or node connectors.

## Human steps that APIs cannot remove

An owner must obtain the first Cloudflare credential and grant its scopes. The account must have the required products enabled, including R2, and control a Cloudflare-managed zone. A Cloudflare token cannot create a Google OAuth project, configure consent/redirect URIs, obtain its client secret, recover files on a formatted Pi, or recreate local-only content. Supply `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for a fresh authenticated installation; existing Worker bindings can be inherited. Ambiguous resources, locally managed tunnels and unrecoverable Access client secrets without reusable Worker bindings require explicit human resolution. The CLI prints the specific blocker without printing secret values.
