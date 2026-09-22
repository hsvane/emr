// k6/lib/config.js — shared setup for every script in this directory (spec §17.5, plan Stage 9).
//
// Every script reads its target and credentials from the environment so the same script runs
// against a local dev API or a staging deployment without editing code:
//
//   k6 run -e BASE_URL=http://127.0.0.1:3000 -e K6_EMAIL=owner@example.com \
//     -e K6_PASSWORD=... k6/login.js
//
// Credentials default to nothing on purpose: there is no safe default password to bake in, and
// the seeded owner password is printed once by `./script/reconfigure.sh` and never stored.

export const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';
export const EMAIL = __ENV.K6_EMAIL || '';
export const PASSWORD = __ENV.K6_PASSWORD || '';
export const META_APP_SECRET = __ENV.K6_META_APP_SECRET || '';

// Every state-changing request needs this header (apps/api/src/plugins/security.ts CSRF check,
// spec §14.2) in addition to the session cookie or bearer token.
export const CSRF_HEADERS = { 'X-Requested-With': 'mjolnir' };

export function requireCredentials() {
  if (!EMAIL || !PASSWORD) {
    throw new Error(
      'K6_EMAIL and K6_PASSWORD must be set (the seeded owner credentials, or a dedicated load-test user). ' +
        'See docs/perf.md.',
    );
  }
}

// k6 only auto-attaches a Set-Cookie to the *next* request, not to every later request in the
// VU — cookies otherwise disappear as soon as the iteration that logged in ends. The fix is to
// obtain the VU's cookie jar once (only legal inside the VU context, not at module init time)
// and pass `{ jar }` explicitly on every request, login included, for the rest of the VU's life.
let jar;

/** The current VU's cookie jar, created on first use and cached for the VU's lifetime. */
export function vuJar(http) {
  if (!jar) jar = http.cookieJar();
  return jar;
}

/** Logs the current VU in; every later request must pass `{ jar: vuJar(http) }` to stay logged in. */
export function login(http, check) {
  requireCredentials();
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    {
      headers: { 'Content-Type': 'application/json', ...CSRF_HEADERS },
      tags: { name: 'auth_login' },
      jar: vuJar(http),
    },
  );
  check(res, {
    'login succeeded': (r) => r.status === 200,
    'session is active (no MFA enrolled)': (r) => {
      try {
        return JSON.parse(r.body).state === 'active';
      } catch {
        return false;
      }
    },
  });
  return res;
}
