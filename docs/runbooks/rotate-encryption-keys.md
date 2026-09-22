# Rotate encryption keys

Every secret at rest — tenant DSNs, secret settings, MFA/TOTP secrets, channel access tokens —
is encrypted with a key from `SECURITY_ENCRYPTION_KEYS` (spec §14.4). Rotating means: add a new
key, re-encrypt everything still on the old one, then retire the old one. `crypto.rotate` does
the re-encryption and retirement; adding the new key is a config change you make first.

## 1. Add the new key

1. Generate 32 random bytes, base64-encoded, e.g. `openssl rand -base64 32`.
2. In `mjolnir.config`, append it to `SECURITY_ENCRYPTION_KEYS` under a new kid and point
   `SECURITY_ENCRYPTION_ACTIVE_KID` at it:

   ```
   SECURITY_ENCRYPTION_KEYS=k1:<existing base64>,k2:<new base64>
   SECURITY_ENCRYPTION_ACTIVE_KID=k2
   ```

3. Run `./script/reconfigure.sh` and restart the API and the worker. From this point every new
   or updated secret is written under `k2`; existing values stay readable — a `KeyProvider`
   holds every non-retired key, not just the active one.

## 2. Run `crypto.rotate`

Platform panel → *Jobs → Tasks → Run a task* → `crypto.rotate`, or:

```
POST /v1/tasks
{ "taskKey": "crypto.rotate", "params": {} }
```

Requires `platform.settings.write` (the `platform_admin` role, system tenant only — the seeded
tenant `owner` role does not carry it, see spec §9.7) and step-up (a recent password re-entry);
called from any other tenant it fails with `403 forbidden`. The task re-encrypts, in order: its
own bootstrap metadata row per kid, every tenant's DSN, the system database's settings/MFA
secrets/channel tokens, then each active tenant database's same three tables — reporting
progress per tenant. Track it from *Tasks* or `GET /v1/tasks/{id}`.

## 3. Check the result

The task result (`result` on the finished `Task`):

```jsonc
{
  "dsnRotated": 3,
  "systemTenant": { "settings": 1, "mfaMethods": 2, "channels": 0 },
  "tenants": {
    "<tenantId>": { "settings": 1, "mfaMethods": 0, "channels": 1 },
    "<otherTenantId>": { "skipped": "suspended" }
  },
  "retiredKids": ["k1"],
  "uncoveredTenantIds": ["<otherTenantId>"]
}
```

- A tenant is **skipped**, not failed, when it's unavailable (`suspended`, `provisioning`,
  `deleting`, `schema_behind` or `no_database` — the same reasons `TenantDbManager.gate` refuses
  routing elsewhere in the system). Its id lands in `uncoveredTenantIds`.
- The old key is only marked retired in `encryption_keys` (system database) when
  `uncoveredTenantIds` is empty — rotation never retires a key while some tenant might still hold
  a secret only that key can decrypt. `retiredKids` is empty until then.
- If tenants were skipped, resolve why (reactivate, finish provisioning, run its pending
  migration) and **run the task again**. It's idempotent: already-current values are left alone
  (`rotateStoredValue`/`rotateTotpSecret`/`rotateAccessToken`/`rotateDbUrls` are all no-ops on a
  value already encrypted under the active kid), so a re-run only touches what's still on the
  retired key and costs nothing extra for tenants already covered.

## 4. Remove the retired key

Once `retiredKids` includes the old kid, it's no longer used to encrypt or required to decrypt
anything live. You can drop it from `SECURITY_ENCRYPTION_KEYS` in a later `reconfigure.sh` run —
there's no rush; a retired-but-still-configured key is inert, just extra `KeyProvider` state.

## Caveats

- **Attribution across tenants.** Inside the system tenant, audit entries use the task's real
  triggering actor. Per-tenant fan-out writes its own audit entry directly to that tenant's
  database (outside `ctx`, since `Task Context` doesn't carry the triggering actor across
  tenants) and attributes to `system` rather than the admin who ran the task. This is a known
  limitation, not a bug — the platform audit log's `crypto.rotate.secrets`/`crypto.rotate.retire`
  entries carry the real actor; only the per-tenant copies don't.
- **Never delete a key that's still in `SECURITY_ENCRYPTION_KEYS` without retiring it first.**
  Removing a kid the `KeyProvider` doesn't know about turns every value still encrypted under it
  — including any tenant `crypto.rotate` skipped — permanently undecryptable.
- **Cancelling a run.** The task checks `task.signal.aborted` between tenants; cancelling stops
  it before the next tenant, not mid-transaction. A cancelled run leaves some tenants rotated and
  others not — `uncoveredTenantIds` on the next run will show exactly which ones, and re-running
  is always safe (see idempotency above).
- Pending manual verification: not run against a real multi-node deployment with tenant pools
  under load — only against the embedded-Postgres integration suite (`apps/api/test/crypto.test.ts`)
  in this environment.
