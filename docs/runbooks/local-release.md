# Runbook: rehearse a release locally, and develop without Node

Two Docker environments, both driven from bash (Git Bash on Windows). Neither needs Node on the
machine.

| | Local replica of production | Development environment |
|---|---|---|
| Command | `./script/local-release.sh` | `./script/dev.sh` |
| What runs | the built release, exactly as on the host | the source, with hot reload |
| Where | `deploy/local/` (Debian 13, Apache + `.htaccess`, PM2, MariaDB, SSH) | `infra/dev/` (Node 24, MariaDB, Mailpit) |
| URL | https://emr.localhost:8443 | http://localhost:5173 |
| Emails | http://localhost:8026 | http://localhost:8025 |
| State | `.local-release/` + volumes `emr-local_*` | `mjolnir.config`, `.dev-docker/` + volumes `emr-dev_*` |

## Before every push to `production`

```bash
./script/local-release.sh
```

Only when it ends with `smoke: N/N passed`, release as usual (CLAUDE.md "Branches and releases"):

```bash
git checkout production && git merge --ff-only develop && git push origin production && git checkout develop
```

What it does, with the same scripts as `.github/workflows/cd.yml`:

1. Starts the replica (`deploy/local/compose.yml`). The first start builds the image: a few
   minutes.
2. Builds the working tree in a `node:24` container with `deploy/package.sh`: config validation,
   API and panel build, tarball and `.env` files. Uncommitted changes are included, so commit
   first if you want to rehearse exactly what will be pushed.
3. Ships it with `deploy/ship.sh`: SSH with a pinned host key, then `deploy/release.sh` on the
   replica. The order is the same as in production: install, `migrate:system`, switch `current`,
   PM2 reload, `migrate:tenants`, panel link. The release fails if PM2 does not run the new
   release.
4. First release only: runs the seed, like the production runbook's "First release only". The
   owner's credentials go to `.local-release/owner.txt`.
5. Runs `deploy/smoke.mjs` through Apache. It covers:
   - the panel, the SPA fallback and the security headers;
   - the API proxy;
   - login and catalogs;
   - creating an organization and inviting a user (the email must reach Mailpit);
   - creating, editing and searching patients;
   - a mission with the whole screening circuit.

   The smoke test deletes its own data afterwards. It deactivates the test organization, which
   the API cannot delete.

The replica's configuration is `mjolnir.config.example` with the changes the production config
makes: `APP_ENV=production`, MariaDB, `SECURITY_TRUST_PROXY=127.0.0.1`, no managed services. It
points at `emr.localhost`, and its secrets are generated locally. It is rebuilt on every run, so new
keys in the example are picked up.

Other commands:

```bash
./script/local-release.sh smoke      # only the smoke test
./script/local-release.sh rollback   # deploy/release.sh rollback on the replica
./script/local-release.sh shell      # SSH as rotafeliz: pm2 status, pm2 logs emr-api, ls cleft-emr
./script/local-release.sh down       # stop (data kept)
./script/local-release.sh reset      # remove the replica, its database and .local-release/
```

The browser warns once about the local certificate (self-signed for `emr.localhost`). Browsers
resolve `*.localhost` to the machine itself, so no hosts file entry is needed.

### What it does not reproduce

- The production configuration and data. The replica has its own config and an empty database.
  A change that depends on production data still needs care.
- Virtualmin's Let's Encrypt certificate and the real domain.
- Postfix. Mailpit stands in for it at the platform SMTP default (127.0.0.1:1025).
- GitHub Actions itself: the CI suite still runs only on GitHub.

## Development environment

```bash
./script/dev.sh setup     # first time, and after pulling new dependencies or migrations
./script/dev.sh start     # api, worker, panel (./script/service.sh inside the container)
./script/dev.sh smoke     # the same smoke test against the dev panel
./script/dev.sh pnpm test # any pnpm command: lint, typecheck, db:status, openapi:emit…
./script/dev.sh status | logs api | stop | shell | down | reset
```

`setup` seeds `mjolnir.config` (if missing) so it points at the container's MariaDB and Mailpit,
then runs `./script/reconfigure.sh` with the defaults inside the container. The first owner's
credentials are kept in `.dev-docker/owner.txt`.

The container's specifics:

- The repository is bind-mounted, so edits on Windows apply at once.
- The watchers poll (`CHOKIDAR_USEPOLLING`), because Docker Desktop does not forward file events
  from Windows.
- Every `node_modules` is a named volume (`.dev-docker/volumes.yml`, regenerated on each call).
- Vite listens on 127.0.0.1 inside the container, and socat publishes it on port 5173.

With Node installed on the machine, use `./script/reconfigure.sh` and `./script/service.sh`
directly instead (spec §19). Do not mix the two on the same `mjolnir.config`: the seeded one
assumes the container's database.
