# Deploy to production (CI/CD, Virtualmin host)

How `.github/workflows/cd.yml` ships a release to the Virtualmin host, what the host needs once,
and how to roll back. Spec §8.5 defines the order; this runbook is how it is executed. The host
runs no containers: Node processes under PM2 behind Apache, MariaDB on the same machine.

## What happens on a push to `production`

`develop` is the main branch. `production` is only ever a fast-forward of `develop`. Nothing is
committed or pushed to `production` directly, hotfixes included: a fix lands on `develop` first.
A release is:

```bash
git checkout production && git merge --ff-only develop && git push origin production && git checkout develop
```

If `--ff-only` refuses, `production` has a commit that `develop` lacks, which this rule forbids.
Find out how it got there before doing anything else.

Rehearse it first on the local replica of this host: `./script/local-release.sh` builds and
releases the working tree with the same scripts and must end with `smoke: N/N passed`
(docs/runbooks/local-release.md).

1. `verify` runs the full CI workflow (`ci.yml`, reused via `workflow_call`).
2. `release` on the runner:
   - writes `mjolnir.config` from the secret `MJOLNIR_CONFIG_PRODUCTION`;
   - `deploy/package.sh` runs `pnpm config:validate` and `pnpm config:generate`, builds
     `@mjolnir/api` (tsup bundle) and `@mjolnir/adminpanel` (static SPA), and packs the source
     tree plus both `dist/` folders into `<sha>.tgz`;
   - `deploy/ship.sh` uploads it with `deploy/release.sh` to `~/cleft-emr/incoming/`, and the
     generated `apps/api/.env` and `packages/db/.env` to `~/cleft-emr/env/`, then runs the
     release over SSH.
3. `release.sh <sha>` on the host follows spec §8.5: unpacks into `releases/<sha>` and runs
   `pnpm install --frozen-lockfile --shamefully-hoist`; runs `migrate:system`; switches the
   `current` link and reloads `emr-api` and `emr-worker` with PM2 (waits for `/health/live`); runs
   `migrate:tenants` (waits for `/health/ready`); points the panel docroot at the new build. Only
   the five newest releases are kept. `data/` (local file storage: photos, consents) and `logs/`
   of every release are links to `~/cleft-emr/shared/`, so they survive releases. Back up
   `~/cleft-emr/shared/data` together with the database.

### First release only: create the first user

The seed prints the first owner's password once, so it never runs in CI (it would land in the
Actions log). After the first successful release, on the host:

```bash
cd ~/cleft-emr/current/packages/db && pnpm run seed
```

Save the printed credentials in the password manager and change the password at first login.
The owner's email is `APP_OWNER_EMAIL` of the production config.

Run it by hand with **Actions → cd → Run workflow**.

## Host setup (once)

### As the deploy user (`rotafeliz`), no root

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 24 && nvm alias default 24
corepack enable              # pnpm, version pinned in package.json
npm install -g pm2
pm2 startup                  # prints one sudo command: give it to root (below)
```

Non-interactive SSH sessions (the CI deploy) must find `node`, `pnpm` and `pm2`. Debian's
`~/.bashrc` returns early for them, so the nvm lines must come first. Put this block at the very
top of `~/.bashrc`:

```bash
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
```

Check from another machine: `ssh rotafeliz@host 'node -v && pnpm -v && pm2 -v'` prints three versions.

Directories (the first release also creates them):

```bash
mkdir -p ~/cleft-emr/{incoming,releases,env,shared/data,shared/logs}
chmod 750 ~/cleft-emr && chmod 700 ~/cleft-emr/env ~/cleft-emr/shared/data
```

### As root (once)

1. The command printed by `pm2 startup`, so PM2 brings the processes back after a reboot.
2. Apache modules `proxy`, `proxy_http`, `headers`, `rewrite` enabled (`apache2ctl -M`).
3. MariaDB database `emr` and user `emr`@`localhost` with rights on that database only:

   ```sql
   CREATE DATABASE IF NOT EXISTS emr CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER IF NOT EXISTS 'emr'@'localhost' IDENTIFIED BY '<password>';
   GRANT ALL PRIVILEGES ON emr.* TO 'emr'@'localhost';
   FLUSH PRIVILEGES;
   ```

   Check with `SHOW GRANTS FOR 'emr'@'localhost';`. It must list `ON emr.*` and no global
   (`ON *.*`) privilege other than `USAGE`.

### In Virtualmin

1. The virtual server of the domain under `rotafeliz`, with its Let's Encrypt certificate.
   Its `<Directory public_html>` keeps Virtualmin's default `AllowOverride All` and
   `+SymLinksIfOwnerMatch`. The release relies on both.
2. Move the welcome page aside once. Releases replace `~/public_html` with a link:
   `mv ~/public_html ~/public_html.virtualmin-default`.

No Apache directive is edited by hand. `deploy/panel.htaccess` ships in every release as the
panel's `.htaccess` and does the rest:

- redirects `www` to the bare domain and HTTP to HTTPS (except `/.well-known`);
- proxies `/api/*` to `127.0.0.1:3000`, with the prefix stripped and `X-Forwarded-*` headers;
- serves `index.html` for SPA routes;
- sets the CSP from `infra/caddy/` plus HSTS, `nosniff` and `Referrer-Policy`;
- sets the caching rules.

Apache can read it because the deploy user's group includes `www-data`, as Virtualmin sets up.

## GitHub configuration

Only two repository secrets (Settings → Secrets and variables → Actions). No GitHub environment
is used. Anyone who can push to `production` releases, so protect that branch
(Settings → Branches) if releases need a review.

| Secret | Value |
|---|---|
| `MJOLNIR_CONFIG_PRODUCTION` | The whole production `mjolnir.config`: `DB_DRIVER=mariadb`, the `DB_URL` for `emr`@`localhost`, `APP_URL`/`APP_API_URL` of the domain, `SECURITY_TRUST_PROXY=127.0.0.1`, the encryption keys and state secret. Keep a copy in a password manager. |
| `DEPLOY_SSH_PRIVATE_KEY` | Private key of a key pair made for deployments only. The public key goes in `~rotafeliz/.ssh/authorized_keys`. |

The rest is public and lives in the repo. Host, user, port and deploy path are in the `env:`
block of `.github/workflows/cd.yml`. The pinned host keys are in `deploy/known_hosts`. To change
the host keys, check the new fingerprint on the server itself
(`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) before committing it.

Changing configuration means updating the secret and running the workflow again. Never edit
`~/cleft-emr/env/*.env` by hand: the next release overwrites them.

## Operating

```bash
pm2 status
pm2 logs emr-api --lines 100
curl -fsS http://127.0.0.1:3000/health/ready
readlink ~/cleft-emr/current
readlink /proc/$(pm2 pid emr-api)/cwd   # must be the same release as `current`
```

PM2 must run the processes from `~/cleft-emr/current/apps/api` (`pm2 describe emr-api`, "exec cwd"),
never from a `releases/<tag>` directory: PM2 keeps the path a process was registered with, and a
reload would restart the old code. `deploy/ecosystem.config.cjs` uses the `current` link and
`release.sh` re-registers and checks both processes on every release.

## Rollback

Code-only. Migrations are never reversed (spec §8.5), and the previous code keeps working against
the new schema thanks to expand/contract (spec §8.4).

```bash
bash ~/cleft-emr/incoming/release.sh rollback
```

It swaps `current` and `previous`, points the panel at the previous build and reloads PM2.

## Known gaps

- The release installs the full workspace (dev dependencies included) on the host, because the
  migration CLI runs from source with `tsx` (`packages/db`). A bundled migrator would remove that.
- Certificates and the vhost itself are managed by Virtualmin, not by the pipeline.
- Server-sent events go through mod_proxy. If live updates (spec §12) stall behind Apache, the
  vhost needs `SetEnv proxy-sendchunked 1` or a `flushpackets=on` ProxyPass for `/api/`, which
  requires root.
- No public URL check after release, only the loopback health probe.
