# First deploy

Production deployment is documented stage by stage as the pieces land (database, reverse proxy,
tenancy). This runbook currently covers the **development environment** only (spec §19.1).

## Development

### Requirements

| Tool | Version | Notes |
|---|---|---|
| Node.js | ≥ 24 (`.nvmrc` / `.node-version`) | `corepack enable` provides the pinned pnpm |
| pnpm | the version pinned in `package.json` (`packageManager`) | |
| bash | ≥ 5 | Linux/macOS: the system bash. Windows: **Git Bash** (ships with Git for Windows). PowerShell and cmd.exe are not supported for the scripts. |
| Docker with Compose v2 | any current release | Only needed for the managed services (`SERVICES_DB_MANAGED`, Mailpit, MinIO, Redis, LibreTranslate, observability). Without Docker point `DB_URL` at an external database and disable the managed services. |
| curl, openssl, sha256sum | | Present on Linux and in Git Bash; used by the scripts for health checks, secrets and the configuration hash. |

### First run

```
git clone … mjolnir.js && cd mjolnir.js
./script/reconfigure.sh        # answers become mjolnir.config; installs, generates, migrates, seeds
./script/service.sh start      # infra + api + worker + panel
./script/service.sh status
```

`reconfigure.sh` asks one question per configuration key, group by group, with the current
value (or the default from `mjolnir.config.example`) pre-filled. Press Enter to keep it. The
answers are written to `mjolnir.config`, the only file that is ever edited by hand; every
derived file (`apps/api/.env`, `apps/adminpanel/.env`, `infra/.env`, `packages/db/.env`,
`.run/config.hash`) is regenerated from it and carries a `GENERATED` header.

Open `APP_URL` (default `http://localhost:5173`). Mailpit UI at `http://localhost:8025`.
API docs at `http://localhost:5173/api/docs`.

### Non-interactive runs (CI, containers, provisioning)

When stdin is not a terminal, or when `MJOLNIR_ASSUME_DEFAULTS=1` is set, `reconfigure.sh`
takes every current value without asking and prints the value it used for each key. Secrets
are printed masked. Missing secrets (`SECURITY_ENCRYPTION_KEYS`, `SECURITY_STATE_SECRET`) are
generated on the first run and kept on the next ones.

```
MJOLNIR_ASSUME_DEFAULTS=1 ./script/reconfigure.sh
```

To change a value non-interactively edit `mjolnir.config` and run the script again.

### Changing configuration

1. Edit `mjolnir.config` (or run `./script/reconfigure.sh` and change the answer).
2. Run `./script/reconfigure.sh`. It rewrites the generated files and updates `.run/config.hash`.
3. `./script/service.sh restart`.

`service.sh start` refuses to run while `mjolnir.config` is newer than the generated files
(`mjolnir.config changed since the generated files were written: run ./script/reconfigure.sh`),
and the API refuses to boot for the same reason (spec §5.6). This is deliberate: a `.env` that
does not match `mjolnir.config` is the most common source of "works on my machine".

### Secret prompts

Secret keys are asked without echo. Enter keeps the current value, `-` clears it. Secrets never
reach `apps/adminpanel/.env`; the generator fails if a secret key is ever mapped to the panel.

### Services

```
./script/service.sh start   [db|infra|api|worker|panel|all]   # default all
./script/service.sh stop    [db|infra|api|worker|panel|all]
./script/service.sh restart [target]
./script/service.sh status
./script/service.sh logs    [api|worker|panel] [-f]
```

- `infra` is every managed Compose service enabled in `mjolnir.config`; `db` is the database
  alone. Compose reads `infra/.env` (`COMPOSE_PROFILES` selects the services).
- `api`, `worker` and `panel` run in the background with PID files in `.run/` and their stdout
  in `logs/<name>.out.log`. Structured logs go to `logs/*.jsonl` (spec §17.2).
- `status` prints one line per service with state, PID, port, health and log path, then whether
  `mjolnir.config` is fresh. Exit code 2 means at least one running service is unhealthy.
- `stop` sends SIGTERM and SIGKILL after 15 s. Under Git Bash the whole Windows process tree
  is terminated (`taskkill /T`), because signalling the MSYS wrapper would orphan the Node
  children. `docker compose stop` never removes volumes; data lives under `SERVICES_DATA_DIR`.
- `MJOLNIR_START_TIMEOUT` (seconds, default 90) bounds how long `start` waits for health.

### Windows notes

- Run the scripts from **Git Bash** (`bash ./script/reconfigure.sh` also works from
  PowerShell). Paths in `mjolnir.config` may use forward slashes; `infra/.env` receives the
  absolute host paths Compose needs (`SERVICES_DATA_DIR_ABS`, `LOG_DIR_ABS`).
- Docker Desktop must share the drive that holds the repository for the bind mounts.
- `chmod 600` on `mjolnir.config` and the generated `.env` files is a no-op on NTFS; protect the
  checkout with filesystem permissions instead.
- Line endings: the scripts strip `\r` from `mjolnir.config`, but keep `.gitattributes`
  (`* text=auto eol=lf`) so the repository stays LF.

### Verifying the environment

```
pnpm config:validate           # ok: N keys
./script/service.sh status     # everything running, config fresh
curl -s http://127.0.0.1:3000/health/live
curl -s http://127.0.0.1:3000/health/ready
```

`pnpm dev` runs api, worker and panel in the foreground through Turborepo when the background
processes of `service.sh` are not wanted (for example inside an IDE terminal).

## Production

### Images

`apps/api/Dockerfile` builds one image shared by the api and worker processes (spec §8.5); only
the command differs:

```
docker build -f apps/api/Dockerfile -t mjolnir-api .
docker run mjolnir-api                                  # api (default CMD)
docker run mjolnir-api node apps/api/dist/worker.js      # worker
```

`apps/adminpanel/Dockerfile` builds the static SPA and serves it with Caddy on port 8080 (no TLS —
terminate that upstream, at the reverse proxy of `infra/caddy/Caddyfile.path` or
`Caddyfile.subdomain`, or at a load balancer):

```
docker build -f apps/adminpanel/Dockerfile -t mjolnir-panel .
```

Both are multi-stage, non-root (a dedicated `mjolnir`/`caddy` user, never root) and run correctly
under `docker run --read-only` — verified by actually running each image that way, not just
building it. The api/worker image needs two directories mounted writable even under
`--read-only`: `/app/logs` (`LOG_DIR`) and `/app/data` (local file storage, the platform setting
`platform.storage.local_root`, when `platform.storage.driver` is `local`; irrelevant with `s3`). The panel image needs
`/config/caddy` and `/data/caddy` (Caddy's own runtime state).

`--frozen-intrinsics` (an earlier draft of this section, before the image was actually run) turned
out to be **incompatible with this stack**: pino, this app's logger and a hard dependency
(CLAUDE.md rule 13), writes `Error.prepareStackTrace` at startup to capture caller info, which a
frozen `Error` intrinsic makes read-only, crashing the process before the first log line. It is
deliberately not used; see the comment above `CMD` in `apps/api/Dockerfile` if this is ever worth
re-checking (a pino upgrade, or Node changing what frozen-intrinsics locks down).

### Configuration in a container

Neither image ever bakes in `mjolnir.config` or a generated `.env` (hard rule 1) — secrets have no
business inside a versioned image layer. Instead:

1. Generate the environment's files from a `mjolnir.config` holding real values, wherever your
   toolchain runs (a release step, CI job, or a one-off `pnpm config:generate` outside the
   container): `apps/api/.env` for the api/worker image, `apps/adminpanel/.env` for the panel one.
2. Mount `apps/api/.env` read-only into the api/worker container at `/app/apps/api/.env` (a
   Kubernetes Secret volume, a Docker/Swarm secret, or an orchestrator-native config mechanism —
   whatever your platform provides for "a file only this container can read").
3. The panel is different: Vite bakes `VITE_*` variables into the built JS at *build* time, so
   `apps/adminpanel/.env` must exist in the build context *before* `docker build`, not mounted at
   run time — there is no way to change them after the image exists. Building one image per
   environment (or per config that affects `VITE_*` values) is the tradeoff of a static SPA.

### Deployment order (spec §8.5)

1. Build the `api` and `panel` images.
2. Run `pnpm --filter @mjolnir/db migrate:system` once, from a job or init container with the
   production system database's connection string — before anything else touches it.
3. Deploy the new `api` and `worker`.
4. Run `pnpm --filter @mjolnir/db migrate:tenants` (tenants are gated — see `/health/ready` and
   the tenant registry — until migrated). Large fleets batch this:
   `pnpm db:migrate:tenants --concurrency 8` (default is sequential); `--tenant <slug>` migrates
   one tenant by hand, e.g. to retry a single failure without re-running the whole fleet.
5. Deploy the panel build.

Rollback is code-only; migrations are never rolled back automatically (expand/contract, spec
§8.4) — a bad deploy rolls the images back, not the schema.

### Backups

The starter does not take backups itself; `docs/runbooks/restore-from-backup.md` documents what a
dump needs to contain (the system database, and every tenant database in multi-tenant mode) and
how to plug a restored one back in. Wire your platform's own backup tooling (managed Postgres
snapshots, `pg_dump` on a schedule, …) against that shape before going live.

### Redis and the read-only replica

Optional in every environment; see `docs/runbooks/enable-redis.md` (what moves to Redis, and what
a Redis outage looks like once it's load-bearing) and `docs/runbooks/enable-readonly-replica.md`
(reads degrade to the primary, with a caveat about the window right after boot or right after the
replica goes down).
