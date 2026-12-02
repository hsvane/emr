/**
 * Managed tenant databases on Postgres (spec §6.5). `DB_ADMIN_URL` is a role allowed to
 * `CREATE ROLE` / `CREATE DATABASE`; every managed tenant gets a dedicated login role with a
 * generated password and a database it owns, so a leaked tenant DSN reaches one database only.
 * Identifiers are validated against a strict pattern and quoted; nothing else is interpolated.
 */
import { randomBytes } from 'node:crypto';

import pg from 'pg';

/** `TENANCY_DB_NAME_PREFIX<slug>` and the role share this shape (63 bytes is the Postgres limit). */
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export interface AdminOptions {
  adminUrl: string;
  ssl: boolean;
  service: string;
}

export interface ManagedDatabaseSpec {
  /** Database name, `TENANCY_DB_NAME_PREFIX<slug>` with `-` folded to `_`. */
  database: string;
  /** Login role that owns the database; defaults to the database name. */
  role?: string;
}

export interface ManagedDatabase {
  database: string;
  role: string;
  /** DSN for the tenant role; `null` when the role already existed and its password is unknown. */
  url: string | null;
  created: { role: boolean; database: boolean };
}

export function managedDatabaseName(prefix: string, slug: string): string {
  const name = `${prefix}${slug}`.replace(/-/g, '_').toLowerCase();
  if (!IDENTIFIER.test(name)) throw new Error(`invalid managed database name: ${name}`);
  return name;
}

function quoteIdentifier(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`invalid identifier: ${name}`);
  return `"${name}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function withAdmin<T>(
  options: AdminOptions,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({
    connectionString: options.adminUrl,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    application_name: `mjolnir-${options.service}-admin`,
    statement_timeout: 60_000,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Builds the tenant DSN from the admin DSN: same host, port and options, new credentials and database. */
export function tenantUrlFrom(
  adminUrl: string,
  role: string,
  password: string,
  database: string,
): string {
  const url = new URL(adminUrl);
  url.username = encodeURIComponent(role);
  url.password = encodeURIComponent(password);
  url.pathname = `/${database}`;
  return url.toString();
}

/**
 * Creates the role and the database when they do not exist (idempotent: a retried
 * `create_db` step finds both and skips). The password is generated here and returned only
 * inside `url`; the caller encrypts it at once (spec §6.5 step 3).
 */
export async function createManagedDatabase(
  options: AdminOptions,
  spec: ManagedDatabaseSpec,
): Promise<ManagedDatabase> {
  const database = spec.database;
  const role = spec.role ?? database;
  const password = randomBytes(24).toString('base64url');
  return withAdmin(options, async (client) => {
    const roleExists = await client.query('select 1 from pg_roles where rolname = $1', [role]);
    let roleCreated = false;
    if (roleExists.rowCount === 0) {
      await client.query(
        `create role ${quoteIdentifier(role)} login password ${quoteLiteral(password)} nosuperuser nocreatedb nocreaterole noinherit`,
      );
      roleCreated = true;
    }
    const dbExists = await client.query('select 1 from pg_database where datname = $1', [database]);
    let dbCreated = false;
    if (dbExists.rowCount === 0) {
      await client.query(
        `create database ${quoteIdentifier(database)} owner ${quoteIdentifier(role)} template template0 encoding 'UTF8'`,
      );
      // Only the owner (and superusers) may connect; `public` loses the default grant.
      await client.query(`revoke connect on database ${quoteIdentifier(database)} from public`);
      dbCreated = true;
    }
    return {
      database,
      role,
      url: roleCreated ? tenantUrlFrom(options.adminUrl, role, password, database) : null,
      created: { role: roleCreated, database: dbCreated },
    };
  });
}

/** Resets the password of an existing managed role and returns the new DSN (recovery path). */
export async function resetManagedPassword(
  options: AdminOptions,
  spec: ManagedDatabaseSpec,
): Promise<string> {
  const role = spec.role ?? spec.database;
  const password = randomBytes(24).toString('base64url');
  await withAdmin(options, async (client) => {
    await client.query(`alter role ${quoteIdentifier(role)} password ${quoteLiteral(password)}`);
  });
  return tenantUrlFrom(options.adminUrl, role, password, spec.database);
}

/**
 * Drops the database and the role (idempotent). Open connections of the tenant are terminated
 * first; the API and worker pools were closed by the registry invalidation before this runs.
 */
export async function dropManagedDatabase(
  options: AdminOptions,
  spec: ManagedDatabaseSpec,
): Promise<{ dropped: { role: boolean; database: boolean } }> {
  const database = spec.database;
  const role = spec.role ?? database;
  return withAdmin(options, async (client) => {
    const dbExists = await client.query('select 1 from pg_database where datname = $1', [database]);
    let dbDropped = false;
    if ((dbExists.rowCount ?? 0) > 0) {
      await client.query(
        'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
        [database],
      );
      await client.query(`drop database ${quoteIdentifier(database)}`);
      dbDropped = true;
    }
    const roleExists = await client.query('select 1 from pg_roles where rolname = $1', [role]);
    let roleDropped = false;
    if ((roleExists.rowCount ?? 0) > 0) {
      await client.query(`drop role ${quoteIdentifier(role)}`);
      roleDropped = true;
    }
    return { dropped: { role: roleDropped, database: dbDropped } };
  });
}

export interface DsnCheck {
  ok: boolean;
  /** `empty`, `mjolnir` (has the migrations table) or `foreign` (other tables present). */
  content: 'empty' | 'mjolnir' | 'foreign';
  /** Tenant schema version found in the migrations table, 0 when absent. */
  schemaVersion: number;
  /** The role may create tables in the `public` schema. */
  canCreate: boolean;
  serverVersion: string | null;
  error: string | null;
}

/**
 * Validates an external DSN (spec §6.5 step 1): it connects, the database is empty or already
 * a Cleft Care EMR tenant database, and the role has DDL rights. Never runs DDL itself.
 */
export async function validateExternalDsn(
  url: string,
  options: { ssl: boolean; service: string },
): Promise<DsnCheck> {
  const client = new pg.Client({
    connectionString: url,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    application_name: `mjolnir-${options.service}-dsn-check`,
    statement_timeout: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  const failed = (error: string): DsnCheck => ({
    ok: false,
    content: 'empty',
    schemaVersion: 0,
    canCreate: false,
    serverVersion: null,
    error,
  });
  try {
    await client.connect();
  } catch (err) {
    return failed(err instanceof Error ? err.message : String(err));
  }
  try {
    const version = await client.query<{ v: string }>('select version() as v');
    const tables = await client.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
    );
    const names = new Set(tables.rows.map((row) => row.table_name));
    let content: DsnCheck['content'] = 'empty';
    let schemaVersion = 0;
    if (names.has('schema_migrations')) {
      content = 'mjolnir';
      const rows = await client.query<{ n: string }>(
        "select count(*)::text as n from schema_migrations where group_name = 'tenant'",
      );
      schemaVersion = Number(rows.rows[0]?.n ?? 0);
    } else if (names.size > 0) {
      content = 'foreign';
    }
    const create = await client.query<{ ok: boolean }>(
      "select has_schema_privilege(current_user, 'public', 'CREATE') as ok",
    );
    const canCreate = create.rows[0]?.ok === true;
    const ok = canCreate && content !== 'foreign';
    return {
      ok,
      content,
      schemaVersion,
      canCreate,
      serverVersion: version.rows[0]?.v ?? null,
      error: ok
        ? null
        : content === 'foreign'
          ? 'database is not empty'
          : 'role cannot create tables',
    };
  } catch (err) {
    return failed(err instanceof Error ? err.message : String(err));
  } finally {
    await client.end();
  }
}
