# Backend in Docker: one image, zero-downtime deploys

`webcoop/esstrapis-back:v5-<sha>` is built by `.github/workflows/v5.yml` on every push to `main`, and deployed to every tenant on the VPS by the same workflow.

The admin panel is built once in the image. With the admin on the same origin as the API and `URL` without a sub-path, Strapi bakes only `"/"` as the backend URL, so one build serves every domain. Keep it that way: don't set `admin.url` to another host, don't add a path to `URL`, and don't add `STRAPI_ADMIN_*` variables.

## How it runs (`/var/www/esstrapis-back`)

```
nginx (domain) ──> 127.0.0.1:<port>  Caddy ("proxy" container)
                                        └──> <tenant>-blue  127.0.0.1:<port+10000>
                                         or  <tenant>-green 127.0.0.1:<port+20000>
```

- `tenants.conf` lists each tenant: `<name> <port> <uploads dir>`. See `tenants.conf.example`.
- `envs/<tenant>.env` holds the tenant's environment: database, `URL`, secrets, SMTP, `TICKETS_SSO_KEY`, `DOCS_SSO_KEY`. It was generated from the old PM2 config with `pm2-env-to-dotenv.js`. Its `PORT` is overridden per slot.
- `state/<tenant>` says which slot is live (`blue` or `green`).
- `render.sh` generates `docker-compose.yml` and `caddy/Caddyfile` from those files. Never edit the generated files.
- The backend services are in the `backends` profile, so `docker compose up -d` without names only starts the proxy. Always name backend services explicitly.
- Every container uses `network_mode: host`. MySQL is reached at `127.0.0.1`, and the tenant's uploads dir (`/var/www/<tenant>/uploads`) is mounted at `/opt/app/public/uploads`.
- Caddy trusts nginx's `X-Forwarded-*` headers, so Strapi still sees `https` and the client IP.

## Deploys

A push to `main` runs the tests, pushes the image, then SSHes to the VPS and runs `deploy.sh v5-<sha>`. The SSH key is restricted to that script (`command="/var/www/esstrapis-back/deploy.sh",restrict` in `authorized_keys`), and GitHub pins the host key.

For each tenant, `deploy.sh`:
1. starts the new build in the idle slot;
2. waits until it answers `/_health` (204; Strapi's own probe, no database read);
3. switches Caddy to it with a graceful reload;
4. lets the old slot drain for 10 s, then stops it.

The site never stops answering. The canary `demo` goes first, then the rest one at a time (two at a time ran the VPS out of memory on 2026-10-23). If a new slot doesn't become healthy, it is stopped (the old slot kept serving), every tenant already switched in that run goes back to its previous slot (also without downtime), and the job fails. The deployed tag is kept in `.env` (`BACK_TAG`). The log is in `deploy.log`.

Cron jobs take a MySQL lock per tenant database (`src/services/cron-lock.js`), so the few seconds where old and new slots overlap never run a job twice.

```bash
./deploy.sh v5-<sha>                   # every tenant (what CI runs)
./deploy.sh v5-<sha> demo diligencia   # only some (doesn't change BACK_TAG)
./deploy.sh v5-<previous sha>          # roll everything back
docker compose logs -f demo-$(cat state/demo)
```

### Redesign builds on some tenants

A push to the `redesign` branch publishes `esstrapis-back:redesign-<sha>` and never deploys. Put it on chosen tenants by hand, always together with their front (`esstrapis-front:redesign-<sha>`): a redesign front against a main backend, or the reverse, breaks.

```bash
./deploy.sh redesign-<sha> ladili_test webcoop   # pins them: written to pinned.conf
./deploy.sh v5-<sha> webcoop                     # back to main: unpins it
```

A deploy without a tenant list (what CI runs) skips the tenants in `pinned.conf`. A redesign build needs a tenant list, and the canary `demo` can't take it. Going back to main is not free: its schema sync may drop the columns only the redesign has, with their data.

The scripts on the server are copies of `deploy/docker/`. After changing them here, copy them to `/var/www/esstrapis-back`. Pushes that only touch `deploy/`, `docs/` or Markdown files don't build or deploy.

Secrets in GitHub: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`. Add required reviewers to the `production` environment to approve each deploy by hand.

## Access logs (response times and sizes)

Caddy logs every API request as one JSON line on the proxy's stdout (`docker logs esstrapis-back-proxy`): tenant (logger `http.log.access.<tenant>`), method, URI, status, `duration` (seconds) and `size` (bytes sent, gzipped when compressed). Request and response headers are not logged, the client IP is cut to /16 and tokens in the query string are replaced by `REDACTED` (see the `access_log` snippet in `render.sh`). The proxy's Docker log is capped at 3 × 10 MB.

They reach Grafana through the host promtail, like the backend logs:

- `logging/promtail-caddy-access.yaml`: the `caddy-access` job to append under `scrape_configs:` in `/etc/promtail/promtail-config.yaml` (then `sudo systemctl restart promtail`). Labels `job="caddy"`, `instance="<tenant>"`; other Caddy lines (admin API health checks, reloads) are dropped.
- `logging/caddy-access-dashboard.json`: the "API requests — duration & size" dashboard. Copy it to `~/centralized-logging/grafana/dashboards/`; Grafana loads it within 30 s. It shows requests, p95 duration, 5xx and response size per tenant, the slowest and largest endpoints (ids collapsed to `:id`), and the requests slower than a threshold.

## Adding a tenant

Point the domain's DNS at the VPS, then on the server:

```bash
cd /var/www/esstrapis-back
./create-tenant.sh <name> <domain> --user-email <e-mail> --dry-run   # shows the ports and paths it would use
./create-tenant.sh <name> <domain> --user-email <e-mail>
```

`create-tenant.sh`:
1. writes `envs/<name>.env`: the shared settings (SMTP, API keys) copied from `envs/_shared.env` (see below), new secrets, a new database password, and the tenant's own `TICKETS_SSO_KEY` and `DOCS_SSO_KEY` from `tenant-sso-keys.sh` (see "SSO keys");
2. creates the empty database `<name>_v5` and the MySQL user `<name>` (it asks for the MySQL admin password);
3. adds the tenant to `tenants.conf` on the next free port, starts `<name>-blue`, waits for it and points the proxy at it;
4. creates the front in `/var/www/projectes-<name>/docker`, starts it and adds it to the front's `sites.conf`;
5. installs the nginx site and runs certbot (asks for the sudo password; with `--skip-nginx` it prints the commands instead).

Each step is skipped when already done, so a run that failed halfway is simply run again. It never drops or overwrites anything, and refuses a name whose database, MySQL user, directory or env file already exists.

No other tenant is copied. The database starts empty: the first boot creates the tables and seeds what an instance needs (catalogs, Configuració General with demo values, home menu, the current year and its invoice series; see `src/services/seed-new-database.js`). With `--user-email`, that boot also creates a first app user with the `admin` permission; the script prints its generated password once and then removes `SEED_USER_*` from the env file. The Strapi admin user is created from the command line, `docker exec esstrapis-back-<name>-blue npx strapi admin:create-user --email … --firstname … --password …`: nginx refuses `/admin/register-admin`, so a new site can't be claimed by whoever reaches it first (issues/393). Ports: the front container listens on 127.0.0.1 only and every backend gets `HOST=127.0.0.1` from render.sh.

`envs/_shared.env` holds only what every tenant shares: SMTP and e-mail settings, API keys (`ZAI_API_KEY`, `SENDGRID_API_KEY`), database host/client/pool, log settings, `IS_PROXIED`. It never holds the SSO keys. No tenant uses it (render.sh reads `envs/<name>.env` by tenant name, and `_shared` can't be a tenant name). When a shared value changes, change it there too. Anything tenant-specific in it is dropped by `create-tenant.sh` anyway (URL, database name/user/password, secrets).

It holds the deploy lock while the backend starts (a few minutes on the first boot), so a CI deploy arriving in that window fails with "Another deploy is running" and has to be rerun.

### Removing a tenant

```bash
cd /var/www/esstrapis-back
./remove-tenant.sh <name> --dry-run   # what it would do
./remove-tenant.sh <name>
```

It makes a last full dump of the database into `~/arxiu-tenants/<name>-<date>/`, stops and removes the backend slots and the front container, takes the tenant out of `tenants.conf`, the front's `sites.conf`, `pinned.conf` and `tenant-dumps.skip` (so no more nightly dumps), reruns `render.sh` and reloads the proxy, and moves its env file, state, `/var/www/projectes-<name>` (uploads + front) and its nightly dump folder into the same archive. It refuses the deploy canary. It does not drop the database nor touch nginx (both need root/the MySQL admin): it prints those commands at the end.

`buida` (the old empty template tenant) was removed this way on 2026-10-26; new tenants come from `create-tenant.sh` and the seed.

`migrate-to-proxy.sh` did the one-time move from one container per port to this setup (2026-10-09). It is kept for reference.

## «Còpia de seguretat»: last night's database for each tenant

App admins download last night's dump of their own database from Administració › Còpia de seguretat (`GET /api/backup/latest`, `GET /api/backup/latest/download`, isAdmin).

- `tenant-dumps.sh` (installed at `/usr/local/sbin/`, run as root from `backup-storagebox.sh` right before borg, ~03:00) dumps every tenant in `tenants.conf` **one after the other**, with `nice`/`ionice`, to `/var/backups/tenant-dumps/<tenant>/latest.sql.gz` (owner uid 1000 = the image's `node`, mode 600). Tonight's copy replaces last night's; a failed dump keeps the previous one and fails the run (healthchecks).
- Left out: the Strapi admin panel (`admin_*`), API/transfer tokens and `strapi_sessions`. Strapi recreates them on boot, so the dump restores into a working database.
- `render.sh` mounts each tenant's folder **read-only** at `/opt/app/backups` (`TENANT_DUMPS` overrides the root), so a backend never sees another tenant's copy. Without a file the page says there's no copy yet.
- Install once (needs sudo): copy `render.sh`, `tenant-dumps.sh` and `install-tenant-dumps.sh` to `/var/www/esstrapis-back`, run `sudo bash install-tenant-dumps.sh` (patches `backup-storagebox.sh`, backup next to it, and makes a first run), then deploy so the containers get the new mount.
- Run by hand: `sudo /usr/local/sbin/tenant-dumps.sh [tenant ...]`.
- Tenants with no downloadable copy (e.g. `demo`): one name per line in `/var/www/esstrapis-back/tenant-dumps.skip`. `tenant-dumps.sh` skips them and removes their folder, `render.sh` doesn't mount it (on the next deploy), and the page says the entity has no copies.

## Rolling back

```bash
./deploy.sh v5-<earlier sha>              # every tenant, zero downtime
./deploy.sh v5-<earlier sha> diligencia   # just one
```

Every `main` commit has its image on Docker Hub (`webcoop/esstrapis-back:v5-<sha>`); `deploy.log` lists what was deployed when. There is no PM2 fallback any more: since 2026-10-09 the tenant directories hold only `uploads/` (and the fronts' `docker/`), not the backend code.

Migrations only go forward, so not every older image can come back:

- **Before issues/328 (back `179d1d2`, 2026-10-24)**: those images read the project totals and `dirty` from columns of `projects`. issues/328 moved them to `project_totals`, and issues/329 (migration `2026.10.30T00.00.00.drop-old-project-total-columns`) dropped the old columns, so an image from before 328 fails on every project read. Rolling back that far means adding the columns back first (the types are in `createTable`, `src/api/project/services/project-totals.js`), copying the values from `project_totals`, and `UPDATE projects SET dirty = 1` so its cron recomputes them.

## SSO keys (tickets and docs)

Each site keeps a **master key** in its own `.env` (`/var/www/tiquets`, `/var/www/docs`). A tenant only holds the key derived from it for its own SSO tenant, so reading one tenant's env doesn't let anyone sign in as another (issues/404). Its tokens start with the tenant (`<tenant>.<token>`) and the site checks the tenant inside matches. Never copy a master key to `envs/`.

- `./tenant-sso-keys.sh <tenant>...` sets a tenant's keys; `create-tenant.sh` runs it. The user running it must be able to read both sites' `.env`. If it warns, fix that and run it by hand.
- `./tenant-sso-keys.sh --all` does every tenant in `tenants.conf`.
- `./tenant-sso-keys.sh --rotate` makes new master keys, turns off the old shared key (`SSO_SHARED_KEY_ALLOWED=0`), restarts both sites and does every tenant. SSO fails until the next backend deploy loads the new envs: do it right before one. Rotate if a master key may have leaked.

A tenant on a preview build older than these tokens can't open Tiquets or Documentació until that build has main merged.

The same e-mail can be in several tenants: the tickets site keeps one user, and each session only reaches the tickets of the tenant it came from.

## Invoice inbox by e-mail (`factures+<tenant>@esstrapis.org`, issues/493)

One mailbox, `factures@esstrapis.org` (DonDominio, plus addressing works), for
every tenant. The `mail-inbox` service (`scripts/mail-inbox/fetch.js`, same
image as the backends) reads it by IMAP every 5 minutes and POSTs each e-mail
to `http://127.0.0.1:<port>/api/invoice-inboxes/email` of the tenant in the
address. The tenant checks the sender (its users, or «Remitents» in its
settings), reads each PDF/photo with the invoice parser and files it in its
inbox for review. In the mailbox, messages move to `Importats` or `Rebutjats`
(no tenant, not exactly one From address, sender not verified or not allowed,
no invoice attached, over 30 MB). Any other answer of the tenant (401, 404/405
of a tenant pinned to an older image, 5xx) leaves them in INBOX, retried every
round and logged as `ERROR`: look at `docker logs esstrapis-mail-inbox`. A
message that cannot be read three rounds in a row goes to `Rebutjats`; it never
holds up the others. Only the verified From address is sent to the tenant.

Setting it up: `./mail-inbox-setup.sh` does all of it (rerunnable), once the
CI has deployed an image with `scripts/mail-inbox` and the new scripts are
copied here. By hand:

1. `./mail-inbox-tokens.sh --all`: creates `envs/_mail-inbox.env` (mode 600,
   with a new master key `MAIL_INBOX_SECRET`) and writes each tenant's own
   `MAIL_INBOX_TOKEN` (HMAC of its name) into `envs/<t>.env`.
2. Fill in `INVOICE_HOST` and `INVOICE_EMAIL_PASSWORD` in `envs/_mail-inbox.env`.
3. `./render.sh && docker compose up -d mail-inbox`, then
   `docker logs -f esstrapis-mail-inbox`.
4. Tenants read their token on the next deploy. `deploy.sh` recreates
   `mail-inbox` on the new image after a deploy to every tenant.

A new tenant gets its token from `create-tenant.sh` (once `envs/_mail-inbox.env`
exists); the service rereads `tenants.conf` every round. A tenant without
`MAIL_INBOX_TOKEN` refuses the route (401): its e-mails wait in INBOX (logged
as `ERROR`) until it has one.

Reading the invoices: a tenant uses its own «Lector de PDF» settings, else
`INVOICE_PARSER_API_URL` / `INVOICE_PARSER_API_TOKEN` from its env. Put both in
`envs/_shared.env` so that new tenants get them.

Spam: DonDominio's antispam moves what it is sure of to `Spam` (never read) and
marks the rest (`X-Spam-Status`); `Yes` goes to `Rebutjats`, as a DMARC fail
does. What remains has to come from one of the tenant's users or listed
senders, checked before the parser is called (no cost for the rest). Empty
`Rebutjats` and `Importats` now and then: the mailbox has a quota.

## Tenant isolation, phase 1 (2026-12)

One compromised tenant must not reach the others' data. The backends run with
`network_mode: host`, so "127.0.0.1 only" does not protect anything from them.
Phase 1, in this order (each script explains itself when run without arguments):

1. `./parser-tokens.sh set` (webcoop): an invoice-parser token per tenant
   instead of the shared one. Loaded on the next deploy.
2. `sudo ./rotate-db-passwords.sh check`, then `sudo ./rotate-db-passwords.sh rotate`:
   a unique MySQL password per tenant (several shared one). MySQL 8 dual
   passwords: new and old both work until every tenant runs the new env, so no
   downtime. It deploys each tenant with its current image (this also loads the
   parser tokens of step 1), then drops the old passwords. A tenant whose
   deploy fails keeps both: fix, deploy, `sudo ./rotate-db-passwords.sh finish`.
3. `./parser-tokens.sh finish`: the parser stops accepting the old shared token.
4. `./lock-internal-services.sh all` (webcoop): Loki (logs of every tenant) and
   Mailpit (ladili_test's mail) behind a password. Loki only through a Caddy
   gate (`loki-gate`) with the users of `/etc/nginx/.htpasswd.loki` and
   `LOKI_USER`/`LOKI_PASSWORD` of `~/centralized-logging/.env`; queries through
   an SSH tunnel need that user now. `rollback` undoes it.

`sudo ./security-check.sh` reports repeated `DATABASE_PASSWORD` and
`INVOICE_PARSER_API_TOKEN` too.

## Checklist for a new tenant

After `create-tenant.sh`:

1. Copies on the server: the scripts here are copied by hand (`render.sh`, `deploy.sh`, `create-tenant.sh`, `remove-tenant.sh`, `tenant-dumps.sh`, `tenant-sso-keys.sh`, `security-check.sh`). A push doesn't update them.
2. Create the first Strapi admin from the command line, as the script prints. Web registration is blocked.
3. Open the app, then **Tiquets** and **Documentació**, as a user of the tenant.
4. `sudo ./security-check.sh --fix`: deletes Strapi's default API tokens (a new tenant always gets them, and they skip the app's permissions) and sets the env file to 600. Then check it reports no secret shared with another tenant.
5. `docker ps --format '{{.Names}}\t{{.Ports}}'`: the new front must show `127.0.0.1:<port>`. Docker publishes ports past UFW.

`--fix` also adds `/etc/nginx/conf.d/esstrapis-security.conf` (no nginx version, HSTS) once for all sites. Sites created by `create-tenant.sh` already have these and `client_max_body_size 100m`.

Caddy's admin API is a socket inside the proxy container (`/config/caddy-admin.sock`), so `caddy reload` only works through `docker compose exec`.
