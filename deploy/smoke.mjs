#!/usr/bin/env node
// deploy/smoke.mjs — end-to-end smoke test of a deployed EMR, through Apache like a browser.
//
//   node deploy/smoke.mjs <base-url>            e.g. https://emr.localhost:8443
//
// Environment:
//   SMOKE_CREDENTIALS   file with the owner's "email: …" and "password: …" lines (the seed output)
//   SMOKE_MAILPIT_URL   optional Mailpit API base (http://127.0.0.1:8025): also checks that the
//                       worker delivered the invitation email
//   SMOKE_KEEP=1        keep the test data (default: delete patients, close the round, revoke the
//                       invitation, deactivate the organization). The organization (MRN prefix
//                       ZZSMOKE) and its mission are created once and reused by every run.
//
// Covers the flows the pilot depends on: panel served (SPA fallback, security headers), API
// proxied, login, catalogs, organization, invitation (user creation), patient create/edit/search
// with the minor-needs-guardian rule, a mission round and the whole screening circuit (every
// station, approve; walk-in put on hold with a coded reason and a next step).
// Invented data only (CLAUDE.md): every name starts with "ZZ Smoke". Exit code 1 on any failure.
import fs from 'node:fs';

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('usage: node deploy/smoke.mjs <base-url>');
  process.exit(2);
}
const credFile = process.env.SMOKE_CREDENTIALS;
if (!credFile) {
  console.error('SMOKE_CREDENTIALS is not set');
  process.exit(2);
}
const cred = fs.readFileSync(credFile, 'utf8');
const email = cred.match(/email:\s*(\S+)/i)?.[1];
const password = cred.match(/password:\s*(\S+)/i)?.[1];
if (!email || !password) {
  console.error(`${credFile} has no "email:" and "password:" lines`);
  process.exit(2);
}
const API = `${base}/api`;
const mailpit = process.env.SMOKE_MAILPIT_URL?.replace(/\/+$/, '');
const keep = process.env.SMOKE_KEEP === '1';

let cookie = '';
async function api(method, path, body) {
  // CSRF: state-changing requests carry the panel's header and the panel's origin.
  const headers = { origin: base, 'x-requested-with': 'mjolnir' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await fetch(API + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const pair = c.split(';')[0];
    if (pair.includes('sid_')) cookie = pair;
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

const results = [];
function check(name, ok, info = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` — ${info}` : ''}`);
  return Boolean(ok);
}
const brief = (x) => JSON.stringify(x)?.slice(0, 300);
const fail = (r) => (r.status >= 300 ? `HTTP ${r.status} ${brief(r.body)}` : `HTTP ${r.status}`);
const items = (b) => (Array.isArray(b) ? b : (b?.items ?? []));
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const cardOf = (board, patientId) =>
  [
    ...(board?.notArrived ?? []),
    ...(board?.columns ?? []).flatMap((c) => c.cards),
    ...(board?.done ?? []),
  ].find((c) => c.patient?.id === patientId);

const SMOKE_MRN_PREFIX = 'ZZSMOKE';
const SMOKE_ROUND_NAME = 'ZZ Smoke mission';
const created = { org: null, patients: [], round: null, invitation: null };

try {
  // --- the panel through Apache -----------------------------------------------------------------
  let res = await fetch(`${base}/`);
  const html = await res.text();
  check('panel index', res.status === 200 && html.includes('<div id="root"'), `HTTP ${res.status}`);
  // Set by Apache (deploy/panel.htaccess), so only behind it; the Vite dev server sends none.
  if (base.startsWith('https:')) {
    check(
      'security headers',
      res.headers.get('content-security-policy')?.includes("default-src 'self'") &&
        res.headers.get('x-content-type-options') === 'nosniff',
    );
  }
  res = await fetch(`${base}/patients/does-not-exist`);
  check(
    'SPA fallback',
    res.status === 200 && (await res.text()).includes('<div id="root"'),
    `HTTP ${res.status}`,
  );
  res = await fetch(`${API}/health/ready`);
  const health = await res.json().catch(() => null);
  check(
    'API proxied and ready',
    res.status === 200 && health?.status === 'ok',
    `HTTP ${res.status}`,
  );

  // --- login ------------------------------------------------------------------------------------
  let r = await api('POST', '/auth/login', { email, password });
  check('login', r.status === 200 && r.body?.state === 'active', fail(r));
  r = await api('GET', '/auth/me');
  const me = r.body;
  check('session (/auth/me)', r.status === 200 && me?.user?.id, fail(r));

  // --- catalogs -----------------------------------------------------------------------------------
  const cat = {};
  for (const name of ['specialty', 'relationship', 'screening_station', 'hold_reason']) {
    r = await api('GET', `/v1/catalogs/${name}`);
    cat[name] = items(r.body);
    check(
      `catalog ${name}`,
      r.status === 200 && cat[name].length > 0,
      `${cat[name].length} entries`,
    );
  }
  const specialty = cat.specialty.find((e) => e.code === 'surgery') ?? cat.specialty[0];
  const guardian = cat.relationship.find((e) => e.code === 'MTH') ?? cat.relationship[0];
  const holdReason = cat.hold_reason[0];

  // --- organization -------------------------------------------------------------------------------
  // The API cannot delete organizations or rounds (clinical history), so every run reuses the same
  // ones: one organization with the fixed MRN prefix ZZSMOKE and one mission in it. The first run
  // creates them; later runs reactivate them. Nothing piles up from run to run.
  r = await api('GET', '/v1/organizations');
  const existingOrg = items(r.body).find((o) => o.mrnPrefix === SMOKE_MRN_PREFIX);
  if (existingOrg) {
    r = await api('PATCH', `/v1/organizations/${existingOrg.id}`, { active: true });
    created.org = r.status === 200 ? existingOrg.id : null;
    check('reuse the smoke organization', created.org, fail(r));
  } else {
    r = await api('POST', '/v1/organizations', {
      name: 'ZZ Smoke test organization',
      kind: 'local',
      country: 'BO',
      timezone: 'America/La_Paz',
      defaultLocale: 'es',
      mrnPrefix: SMOKE_MRN_PREFIX,
    });
    created.org = r.body?.id ?? null;
    check('create organization', r.status === 201 && created.org, fail(r));
  }
  const orgId = created.org;
  if (orgId) {
    r = await api('PUT', `/v1/organizations/${orgId}/members/${me.user.id}`, {});
    check('add the owner as member', r.status < 300, fail(r));
  }

  // --- users: invitation --------------------------------------------------------------------------
  r = await api('GET', '/v1/roles');
  const role = items(r.body).find((x) => x.key === 'data_registration');
  check('role data_registration exists', r.status === 200 && role, fail(r));
  const inviteTo = `zz-smoke-${Date.now()}@example.com`;
  if (role) {
    r = await api('POST', '/v1/invitations', { email: inviteTo, roleId: role.id });
    created.invitation = r.body?.id ?? null;
    check('invite a user', r.status === 201, fail(r));
  }

  // --- patients -----------------------------------------------------------------------------------
  const child = {
    organizationId: orgId,
    givenNames: 'ZZ Smoke',
    fatherFamily: 'Child',
    motherFamily: 'Test',
    birthDate: '2022-03-10',
    sex: 'female',
    country: 'BO',
    nextStep: { what: 'ZZ Smoke screening', specialtyCode: specialty?.code },
  };
  r = await api('POST', '/v1/patients', { ...child, contacts: [] });
  check(
    'minor without a legal guardian is rejected',
    r.status === 422 && r.body?.code === 'guardian_required',
    fail(r),
  );
  if (r.body?.patient?.id) created.patients.push(r.body.patient.id);

  r = await api('POST', '/v1/patients', {
    ...child,
    contacts: [
      {
        relationshipCode: guardian?.code,
        name: 'ZZ Smoke Guardian',
        phone: '+591 70000000',
        isLegalGuardian: true,
      },
    ],
  });
  const p1 = r.body?.patient?.id;
  if (p1) created.patients.push(p1);
  check(
    'create a minor with a guardian',
    r.status === 201 && p1,
    r.status === 201 ? `MRN ${r.body.patient.mrn}` : fail(r),
  );

  if (p1) {
    r = await api('PATCH', `/v1/patients/${p1}`, { nameUse: 'ZZ Smokey', phone: '+591 71111111' });
    check('edit the patient', r.status === 200, fail(r));
    r = await api('GET', `/v1/patients/${p1}`);
    check('the edit is stored', r.body?.patient?.nameUse === 'ZZ Smokey', fail(r));
    r = await api('GET', `/v1/patients?q=${encodeURIComponent('ZZ Smoke')}`);
    check(
      'search finds the patient',
      items(r.body).some((x) => x.id === p1),
      fail(r),
    );
  }

  r = await api('POST', '/v1/patients', {
    organizationId: orgId,
    givenNames: 'ZZ Smoke',
    fatherFamily: 'Adult',
    birthDate: '1995-07-01',
    sex: 'male',
    country: 'BO',
    contacts: [],
    nextStep: { what: 'ZZ Smoke screening', specialtyCode: specialty?.code },
  });
  const p2 = r.body?.patient?.id;
  if (p2) created.patients.push(p2);
  check('create an adult without contacts', r.status === 201 && p2, fail(r));

  // --- mission and screening ------------------------------------------------------------------------
  // Reused like the organization: the patients of earlier runs are deleted, and the screening
  // board leaves deleted patients out, so the old visits do not show.
  const roundDates = { screeningDate: day(0), surgeryStartDate: day(1), surgeryEndDate: day(5) };
  let roundId = null;
  if (orgId) {
    r = await api('GET', `/v1/rounds?organizationId=${orgId}`);
    const existingRound = items(r.body).find((x) => x.name === SMOKE_ROUND_NAME);
    if (existingRound) {
      r = await api('PATCH', `/v1/rounds/${existingRound.id}`, {
        ...roundDates,
        status: 'planning',
      });
      roundId = r.status === 200 ? existingRound.id : null;
      check('reopen the smoke mission', roundId, fail(r));
    } else {
      r = await api('POST', '/v1/rounds', {
        organizationId: orgId,
        type: 'mission',
        name: SMOKE_ROUND_NAME,
        hospital: 'ZZ Smoke hospital',
        ...roundDates,
      });
      roundId = r.body?.id ?? null;
      check('create a mission', r.status === 201 && roundId, fail(r));
    }
  }
  created.round = roundId;
  let stations = [];
  if (roundId) {
    r = await api('GET', `/v1/rounds/${roundId}`);
    stations = (r.body?.stations ?? []).filter((s) => s.active).sort((a, b) => a.sort - b.sort);
    check('mission stations', stations.length > 0, stations.map((s) => s.code).join(' → '));
  }

  if (roundId && p1 && stations.length) {
    r = await api('POST', `/v1/rounds/${roundId}/candidates`, { patientIds: [p1] });
    check('preload a candidate', r.status < 300, fail(r));
    r = await api('POST', `/v1/rounds/${roundId}/screening/arrive`, { patientId: p1 });
    const card = cardOf(r.body, p1);
    check(
      'candidate arrives',
      r.status === 200 && card?.visitId,
      `station ${card?.stationCode ?? '?'}`,
    );
    if (card?.visitId) {
      const order = stations.map((s) => s.code);
      for (const station of order.slice(Math.max(0, order.indexOf(card.stationCode)) + 1)) {
        r = await api('POST', `/v1/screening-visits/${card.visitId}/advance`, {
          toStation: station,
        });
        if (!check(`advance to ${station}`, r.status === 200, fail(r))) break;
      }
      r = await api('POST', `/v1/screening-visits/${card.visitId}/advance`, { result: 'approved' });
      check('approve at the end of the circuit', r.status === 200, fail(r));
      r = await api('GET', `/v1/patients/${p1}`);
      check(
        'candidacy is ready for surgery',
        r.body?.patient?.candidacyStatus === 'ready',
        `status ${r.body?.patient?.candidacyStatus}`,
      );
    }
  }

  if (roundId && p2) {
    r = await api('POST', `/v1/rounds/${roundId}/screening/arrive`, { patientId: p2 });
    const card = cardOf(r.body, p2);
    check('walk-in arrives without preload', r.status === 200 && card?.visitId, fail(r));
    if (card?.visitId) {
      r = await api('POST', `/v1/screening-visits/${card.visitId}/advance`, { result: 'on_hold' });
      check('on hold without a reason is rejected', r.status === 422, fail(r));
      r = await api('POST', `/v1/screening-visits/${card.visitId}/advance`, {
        result: 'on_hold',
        holdReasonCode: holdReason?.code,
        nextStep: {
          what: 'ZZ Smoke come back in 3 months',
          specialtyCode: specialty?.code,
          dueDate: day(90),
        },
      });
      check('on hold with a coded reason and a next step', r.status === 200, fail(r));
      r = await api('GET', `/v1/patients/${p2}/next-steps`);
      check(
        'the next step exists',
        JSON.stringify(r.body).includes('come back in 3 months'),
        fail(r),
      );
    }
  }

  // --- the worker sends the invitation email (only where a Mailpit is reachable) ---------------------
  if (mailpit && created.invitation) {
    let found = false;
    for (let i = 0; i < 15 && !found; i++) {
      const m = await fetch(
        `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${inviteTo}`)}`,
      )
        .then((x) => x.json())
        .catch(() => null);
      found = (m?.messages_count ?? m?.total ?? 0) > 0;
      if (!found) await new Promise((ok) => setTimeout(ok, 2000));
    }
    check('invitation email delivered by the worker', found, inviteTo);
  }
} catch (err) {
  check('unexpected exception', false, err?.stack ?? String(err));
} finally {
  if (!keep) {
    for (const id of created.patients) await api('DELETE', `/v1/patients/${id}`);
    if (created.round) await api('PATCH', `/v1/rounds/${created.round}`, { status: 'closed' });
    if (created.invitation) await api('DELETE', `/v1/invitations/${created.invitation}`);
    if (created.org) await api('PATCH', `/v1/organizations/${created.org}`, { active: false });
  }
  const failed = results.filter((x) => !x.ok);
  console.log(`\nsmoke: ${results.length - failed.length}/${results.length} passed`);
  for (const f of failed) console.log(`  ✗ ${f.name}`);
  process.exitCode = failed.length ? 1 : 0;
}
