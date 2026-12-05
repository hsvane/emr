/**
 * Isolation manifest (spec §18.3, CLAUDE.md rule 12): every `/v1/*` route of the API, with the
 * factory that creates the resource the suite will try to reach from another tenant. The suite
 * itself (cross-tenant calls as user and API key, `X-Tenant` mismatch, cache/storage/job prefix
 * checks) lives in `suite.test.ts`; `manifest.test.ts` proves that no route is missing here.
 */
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';

import { newId } from '@mjolnir/db';
import { contacts, contentTranslations } from '@mjolnir/db/schema/tenant';

import type { TestApp } from '../support/app.js';
import { asOwner, call, inviteAndAccept, login, stepUp, type Agent } from '../support/auth.js';
import { multipartBody, PNG_1X1 } from '../support/multipart.js';

export interface IsolationEntry {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Route pattern as registered in Fastify (`/v1/users/:id`). */
  url: string;
  /**
   * Creates a resource in tenant A and returns the path parameters (and body, for mutations)
   * the suite will replay from tenant B. `null` for routes without per-resource state.
   */
  factory: ((t: TestApp, tenant: string) => Promise<IsolationFixture>) | null;
  /**
   * The route accepts requests without a resolved tenant (`config.tenant: false`): the suite
   * only checks that nothing it stores is attributed to a tenant it did not name.
   */
  tenantless?: true;
  /**
   * Serializes tenant A's resource for the before/after comparison when it has no list route to
   * read it from (the default reads `<list url>?limit=100` and finds the row by `id`/`key`).
   */
  snapshot?: (t: TestApp, tenant: string, params: Record<string, string>) => Promise<string>;
}

export interface IsolationFixture {
  params?: Record<string, string>;
  body?: unknown;
}

// --- factories (resources created in tenant A through its own API, as the seeded owner) -------

/** Every factory creates through the API; a refused creation is a bug in the suite, not isolation. */
function createdId(res: LightMyRequestResponse, what: string): string {
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`${what} factory failed with ${res.statusCode}: ${res.body}`);
  }
  return (res.json() as { id: string }).id;
}

function ownerPassword(t: TestApp, tenant: string): string {
  return (t.owners[tenant] ?? t.owner).password;
}

async function aRole(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/roles',
    payload: {
      key: `iso_${Date.now().toString(36)}`,
      name: 'Isolation',
      permissions: ['users.read'],
    },
  });
  return { params: { id: createdId(res, 'role') }, body: { name: 'renamed' } };
}

async function aUser(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const user = await inviteAndAccept(t, owner, {
    email: `iso-${Date.now().toString(36)}@example.test`,
    roleKey: 'viewer',
  });
  return { params: { id: user.id }, body: { name: 'renamed' } };
}

/** A user of tenant A and a valid new password: tenant B must not be able to set it. */
async function aUserPassword(t: TestApp, tenant: string): Promise<IsolationFixture> {
  return { ...(await aUser(t, tenant)), body: { password: 'Isolation-Passw0rd-42' } };
}

/** A user of tenant A signed in once, so it has a session to list or revoke. */
async function aUserSession(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const user = await inviteAndAccept(t, owner, {
    email: `iso-s-${Date.now().toString(36)}@example.test`,
    roleKey: 'viewer',
  });
  await login(t, { email: user.email, password: user.password }, tenant);
  const res = await call(t, owner, { url: `/v1/users/${user.id}/sessions` });
  const [session] = res.json() as { id: string }[];
  if (!session) throw new Error(`user session factory failed: ${res.statusCode} ${res.body}`);
  return { params: { id: user.id, sessionId: session.id } };
}

async function anInvitation(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const roles = await call(t, owner, { url: '/v1/roles' });
  const viewer = (roles.json() as { id: string; key: string }[]).find((r) => r.key === 'viewer');
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/invitations',
    payload: { email: `iso-${Date.now().toString(36)}@example.test`, roleId: viewer?.id ?? '' },
  });
  return { params: { id: createdId(res, 'resource') } };
}

async function anApiKey(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await stepUp(t, await asOwner(t, tenant), ownerPassword(t, tenant));
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/api-keys',
    payload: { name: 'isolation', scopes: ['users.read'] },
  });
  return { params: { id: createdId(res, 'resource') } };
}

/** Settings are keyed by name, not by id: the fixture only names a tenant key with a valid value. */
async function aSetting(): Promise<IsolationFixture> {
  return { params: { key: 'general.name' }, body: { value: 'Tenant A' } };
}

async function aFile(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const form = multipartBody([
    { name: 'file', value: PNG_1X1, filename: 'iso.png', contentType: 'image/png' },
  ]);
  const res = await call(t, owner, { method: 'POST', url: '/v1/files', ...form });
  return { params: { id: createdId(res, 'resource') }, body: { visibility: 'public' } };
}

async function aRoutine(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/scheduled-tasks',
    payload: {
      name: 'Isolation routine',
      taskKey: 'audit.export',
      params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
      schedule: '0 6 * * 1',
    },
  });
  return { params: { id: createdId(res, 'resource') }, body: { name: 'renamed' } };
}

async function aTask(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/tasks',
    payload: {
      taskKey: 'audit.export',
      params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
    },
  });
  return { params: { id: createdId(res, 'resource') } };
}

/** Crons are keyed by their registry key; the fixture names a tenant-adjustable one. */
async function aCron(): Promise<IsolationFixture> {
  return { params: { key: 'audit.retention' }, body: { enabled: true, schedule: '0 5 * * *' } };
}

async function aLesson(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/ai/lessons',
    payload: { summary: 'Isolation lesson', instruction: 'Answer in one sentence.' },
  });
  return { params: { id: createdId(res, 'resource') }, body: { summary: 'renamed' } };
}

/**
 * A contact with notes in tenant A, created through the data layer: contacts only come from
 * inbound webhooks, and the suite has no Meta channel. The params point the translation routes at
 * its `notes`; from tenant B the contact does not exist, so both routes must answer 404.
 */
async function aContactNote(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const record = await t.data.tenants.resolve({ slug: tenant });
  if (!record) throw new Error(`tenant ${tenant} missing`);
  const db = await t.data.tenants.routerFor(record);
  const id = newId();
  const at = new Date();
  await db.write.insert(contacts).values({
    id,
    name: 'Isolation',
    picture: null,
    sourceLocale: 'es',
    timezone: null,
    notes: 'Cliente preferente, prefiere llamadas por la tarde.',
    notesLocale: 'es',
    createdAt: at,
    updatedAt: at,
  });
  return {
    params: { entityType: 'contact', entityId: id, field: 'notes' },
    body: { targetLocale: 'en', text: 'Preferred customer, prefers afternoon calls.' },
  };
}

/** Tenant A's contact and every translation row of it, read straight from its database. */
async function contactNoteSnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  const record = await t.data.tenants.resolve({ slug: tenant });
  if (!record) throw new Error(`tenant ${tenant} missing`);
  const db = await t.data.tenants.routerFor(record);
  const entityId = params.entityId ?? '';
  const contact = await db.write.select().from(contacts).where(eq(contacts.id, entityId));
  const rows = await db.write
    .select()
    .from(contentTranslations)
    .where(eq(contentTranslations.entityId, entityId));
  if (contact.length !== 1) throw new Error('contact note fixture missing');
  return JSON.stringify({ contact, rows });
}

// --- Cleft Care EMR (Stages 14–15): organizations are rows inside tenant A -------------------

const isoStep = { what: 'Isolation follow-up', specialtyCode: 'pediatrics', dueDate: '2027-01-10' };
const isoStudy = {
  kind: 'physical',
  physicalLocation: 'Archive',
  studyType: 'xray',
  specialtyCode: 'pediatrics',
  studyDate: '2026-01-01',
};
const isoRx = { specialtyCode: 'pediatrics', medication: 'Iron', dose: '1 ml' };
const isoNote = { specialtyCode: 'pediatrics', body: 'Isolation note' };

async function anOrganization(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/organizations',
    payload: {
      name: `Iso org ${newId().slice(-8)}`,
      kind: 'local',
      country: 'BO',
      timezone: 'America/La_Paz',
      defaultLocale: 'es',
      mrnPrefix: `I${newId().slice(-5).toUpperCase()}`,
    },
  });
  return { params: { id: createdId(res, 'organization') }, body: { name: 'renamed' } };
}

async function anOrgMember(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const org = await anOrganization(t, tenant);
  const user = await aUser(t, tenant);
  const owner = await asOwner(t, tenant);
  const orgId = org.params?.id ?? '';
  const userId = user.params?.id ?? '';
  const res = await call(t, owner, {
    method: 'PUT',
    url: `/v1/organizations/${orgId}/members/${userId}`,
  });
  if (res.statusCode !== 204)
    throw new Error(`member factory failed: ${res.statusCode} ${res.body}`);
  return { params: { id: orgId, userId } };
}

/**
 * Snapshots run between the cross-tenant calls and the audit count: they must not sign in again
 * (a login is audited), so they reuse one owner session per tenant.
 */
const snapshotOwners = new Map<string, Agent>();
async function snapshotOwner(t: TestApp, tenant: string): Promise<Agent> {
  let agent = snapshotOwners.get(tenant);
  if (!agent) {
    agent = await asOwner(t, tenant);
    snapshotOwners.set(tenant, agent);
  }
  return agent;
}

/** The owner writes clinical records only in their own specialties (product rule). */
const specialtyOwners = new Set<string>();
async function ownerWithSpecialty(t: TestApp, tenant: string): Promise<void> {
  if (specialtyOwners.has(tenant)) return;
  const owner = await asOwner(t, tenant);
  const email = (t.owners[tenant] ?? t.owner).email;
  const users = (await call(t, owner, { url: '/v1/users?limit=100' })).json() as {
    items: { id: string; email: string }[];
  };
  const me = users.items.find((user) => user.email === email);
  if (!me) throw new Error('owner not found');
  const res = await call(t, owner, {
    method: 'PUT',
    url: `/v1/users/${me.id}/specialties`,
    payload: { specialties: ['pediatrics'] },
  });
  if (res.statusCode !== 200)
    throw new Error(`specialty factory failed: ${res.statusCode} ${res.body}`);
  specialtyOwners.add(tenant);
}

/** An adult patient (no guardian needed) of a fresh organization of tenant A. */
async function aPatient(t: TestApp, tenant: string): Promise<{ params: Record<string, string> }> {
  await ownerWithSpecialty(t, tenant);
  const org = await anOrganization(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/patients',
    payload: {
      organizationId: org.params?.id,
      givenNames: 'Iso',
      fatherFamily: 'Fixture',
      birthDate: '1990-01-01',
      sex: 'female',
      country: 'BO',
      contacts: [],
      nextStep: isoStep,
    },
  });
  if (res.statusCode !== 201)
    throw new Error(`patient factory failed: ${res.statusCode} ${res.body}`);
  const id = (res.json() as { patient: { id: string } }).patient.id;
  return { params: { id, patientId: id } };
}

function patientWith(body: unknown) {
  return async (t: TestApp, tenant: string): Promise<IsolationFixture> => ({
    ...(await aPatient(t, tenant)),
    body,
  });
}

/**
 * Creates one row through `POST /v1/patients/:id/<collection>` and addresses it either as
 * `/v1/patients/:id/<collection>/:childId` or, with `top`, as `/v1/<collection>/:id`.
 */
function aPatientChild(collection: string, create: unknown, body?: unknown, top = false) {
  return async (t: TestApp, tenant: string): Promise<IsolationFixture> => {
    const patient = await aPatient(t, tenant);
    const patientId = patient.params.id ?? '';
    const owner = await asOwner(t, tenant);
    const res = await call(t, owner, {
      method: 'POST',
      url: `/v1/patients/${patientId}/${collection}`,
      payload: create,
    });
    const childId = createdId(res, collection);
    const params = top ? { id: childId, patientId } : { id: patientId, patientId, childId };
    return { params, ...(body !== undefined ? { body } : {}) };
  };
}

async function aPatientMedia(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const file = await aFile(t, tenant);
  const create = { fileId: file.params?.id, session: 'registration', viewCode: 'frontal' };
  return aPatientChild('media', create, undefined, true)(t, tenant);
}

async function aNextStep(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const patient = await aPatient(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, { url: `/v1/patients/${patient.params.id}/next-steps` });
  const [first] = res.json() as { id: string }[];
  if (!first) throw new Error(`next step factory failed: ${res.statusCode} ${res.body}`);
  return {
    params: { id: first.id, patientId: patient.params.id ?? '' },
    body: { what: 'renamed' },
  };
}

async function aSavedList(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const org = await anOrganization(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/saved-lists',
    payload: { organizationId: org.params?.id, name: 'Iso list', filter: { list: 'active' } },
  });
  return { params: { id: createdId(res, 'saved list') } };
}

async function aCatalogEntry(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/catalogs/study_type',
    payload: { code: `iso_${newId().slice(-6)}`, labels: { en: 'Iso', es: 'Iso' } },
  });
  return {
    params: { catalog: 'study_type', id: createdId(res, 'catalog entry') },
    body: { labels: { en: 'Renamed', es: 'Renombrado' } },
  };
}

async function aUserWithSpecialties(t: TestApp, tenant: string): Promise<IsolationFixture> {
  return { ...(await aUser(t, tenant)), body: { specialties: ['pediatrics'] } };
}

/** Tenant A's chart, plus one child collection, as tenant A reads them. */
function patientSnapshot(collection?: string) {
  return async (t: TestApp, tenant: string, params: Record<string, string>): Promise<string> => {
    const owner = await snapshotOwner(t, tenant);
    const patientId = params.patientId ?? params.id ?? '';
    const chart = await call(t, owner, { url: `/v1/patients/${patientId}` });
    if (chart.statusCode !== 200) throw new Error(`patient snapshot failed: ${chart.statusCode}`);
    const children = collection
      ? await call(t, owner, { url: `/v1/patients/${patientId}/${collection}` })
      : null;
    // Signed file URLs (`url`, `photoUrl`) carry an expiry that moves between two reads.
    return JSON.stringify(
      { chart: chart.json() as unknown, children: children?.json() as unknown },
      (key, value: unknown) => (key === 'url' || key === 'photoUrl' ? undefined : value),
    );
  };
}

async function catalogSnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  const owner = await snapshotOwner(t, tenant);
  const res = await call(t, owner, { url: `/v1/catalogs/${params.catalog ?? ''}` });
  const items = res.json() as { id: string }[];
  const item = items.find((row) => row.id === params.id);
  if (!item) throw new Error('catalog entry fixture missing');
  return JSON.stringify(item);
}

const chart = patientSnapshot();

// --- Cleft Care EMR rounds (Stage 16) ---------------------------------------------------------

const isoRoundDay = '2027-01-11';

/** A local round of a fresh organization, plus an adult patient preloaded as candidate. */
async function aRoundWithPatient(
  t: TestApp,
  tenant: string,
): Promise<{ roundId: string; patientId: string }> {
  const patient = await aPatient(t, tenant);
  const patientId = patient.params.id ?? '';
  const owner = await asOwner(t, tenant);
  const chart = (await call(t, owner, { url: `/v1/patients/${patientId}` })).json() as {
    patient: { organizationId: string };
  };
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/rounds',
    payload: {
      organizationId: chart.patient.organizationId,
      type: 'local',
      name: 'Iso round',
      hospital: 'Iso hospital',
      surgeryStartDate: isoRoundDay,
      surgeryEndDate: isoRoundDay,
    },
  });
  const roundId = createdId(res, 'round');
  const added = await call(t, owner, {
    method: 'POST',
    url: `/v1/rounds/${roundId}/candidates`,
    payload: { patientIds: [patientId] },
  });
  if (added.statusCode !== 200) throw new Error(`candidate factory failed: ${added.body}`);
  return { roundId, patientId };
}

function aRound(body?: unknown) {
  return async (t: TestApp, tenant: string): Promise<IsolationFixture> => {
    const { roundId, patientId } = await aRoundWithPatient(t, tenant);
    return { params: { id: roundId, patientId }, ...(body !== undefined ? { body } : {}) };
  };
}

/** QR card linked to every isolation visit (each round is new, so it never collides). */
const ISO_CARD = 'IsoCard00001';

/** A screening visit (the patient arrived) addressed by its id. */
async function aVisit(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const { roundId, patientId } = await aRoundWithPatient(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: `/v1/rounds/${roundId}/screening/arrive`,
    payload: { patientId, cardCode: ISO_CARD },
  });
  const board = res.json() as { columns: { cards: { visitId: string }[] }[] };
  const visitId = board.columns.flatMap((column) => column.cards)[0]?.visitId;
  if (!visitId) throw new Error(`visit factory failed: ${res.statusCode} ${res.body}`);
  return { params: { id: visitId, roundId }, body: { toStation: 'triage' } };
}

/** A scheduled case: arrived, approved, then placed on table 1. */
async function aCase(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const visit = await aVisit(t, tenant);
  const roundId = visit.params?.roundId ?? '';
  const owner = await asOwner(t, tenant);
  await call(t, owner, {
    method: 'POST',
    url: `/v1/screening-visits/${visit.params?.id ?? ''}/advance`,
    payload: { result: 'approved' },
  });
  const board = await call(t, owner, { url: `/v1/rounds/${roundId}/planning` });
  const patientId = (board.json() as { ready: { id: string }[] }).ready[0]?.id;
  const res = await call(t, owner, {
    method: 'PUT',
    url: `/v1/rounds/${roundId}/planning`,
    payload: {
      patientId,
      caseDate: isoRoundDay,
      tableNo: 1,
      index: 0,
      procedures: ['palatoplasty'],
    },
  });
  const caseId = (res.json() as { cases: { id: string }[] }).cases[0]?.id;
  if (!caseId) throw new Error(`case factory failed: ${res.statusCode} ${res.body}`);
  return { params: { id: caseId, roundId }, body: { adjustMinutes: 15 } };
}

async function aRoundDocument(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const { roundId } = await aRoundWithPatient(t, tenant);
  const file = await aFile(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: `/v1/rounds/${roundId}/documents`,
    payload: { fileId: file.params?.id, categoryCode: 'other', title: 'Iso document' },
  });
  return { params: { id: createdId(res, 'round document'), roundId } };
}

/** Tenant A's view of a round sub-resource (`screening`, `planning`, `documents`…). */
function roundSnapshot(view: string) {
  return async (t: TestApp, tenant: string, params: Record<string, string>): Promise<string> => {
    const owner = await snapshotOwner(t, tenant);
    const roundId = params.roundId ?? params.id ?? '';
    const res = await call(t, owner, { url: `/v1/rounds/${roundId}/${view}` });
    if (res.statusCode !== 200) throw new Error(`round snapshot failed: ${res.statusCode}`);
    // Signed URLs change on every read; the resource itself must not.
    return JSON.stringify(res.json(), (key, value: unknown) => (key === 'url' ? undefined : value));
  };
}

// --- Cleft Care EMR post-op (Stage 17) --------------------------------------------------------

async function aReviewDay(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const org = await anOrganization(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/review-days',
    payload: { organizationId: org.params?.id, date: '2099-01-01', place: 'Iso place' },
  });
  return { params: { id: createdId(res, 'review day'), organizationId: org.params?.id ?? '' } };
}

async function reviewDaySnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  const owner = await snapshotOwner(t, tenant);
  const res = await call(t, owner, {
    url: `/v1/review-days?organizationId=${params.organizationId ?? ''}&from=2000-01-01`,
  });
  const item = (res.json() as { id: string }[]).find((row) => row.id === params.id);
  if (!item) throw new Error('review day fixture missing');
  return JSON.stringify(item);
}

/** Organization configuration replaced by `PUT` (`followup-rules`, `protocols`). */
function orgConfig(path: string, body: (organizationId: string) => unknown) {
  return async (t: TestApp, tenant: string): Promise<IsolationFixture> => {
    const org = await anOrganization(t, tenant);
    const organizationId = org.params?.id ?? '';
    return { params: { organizationId, path }, body: body(organizationId) };
  };
}

async function orgConfigSnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  const owner = await snapshotOwner(t, tenant);
  const res = await call(t, owner, {
    url: `/v1/${params.path ?? ''}?organizationId=${params.organizationId ?? ''}`,
  });
  if (res.statusCode !== 200) throw new Error(`config snapshot failed: ${res.statusCode}`);
  return res.body;
}

/** Post-op view of the round that holds the case. */
async function postopSnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  return roundSnapshot('postop')(t, tenant, params);
}

// --- Cleft Care EMR WhatsApp (Stage 18) -------------------------------------------------------

/** An organization with one WhatsApp-reachable guardian, a sender and a template. */
async function aWaSetup(t: TestApp, tenant: string): Promise<Record<string, string>> {
  const org = await anOrganization(t, tenant);
  const organizationId = org.params?.id ?? '';
  const owner = await asOwner(t, tenant);
  const suffix = newId().replace(/\D/g, '').slice(-7).padStart(7, '1');
  const patient = await call(t, owner, {
    method: 'POST',
    url: '/v1/patients',
    payload: {
      organizationId,
      givenNames: 'Iso',
      fatherFamily: 'Fixture',
      birthDate: '1990-01-01',
      sex: 'female',
      country: 'BO',
      contacts: [
        {
          relationshipCode: 'MTH',
          name: 'Iso Mother',
          phone: `+591${suffix}`,
          whatsapp: true,
          isLegalGuardian: true,
        },
      ],
      nextStep: isoStep,
    },
  });
  if (patient.statusCode !== 201) throw new Error(`wa patient factory failed: ${patient.body}`);
  const sender = await call(t, owner, {
    method: 'POST',
    url: '/v1/wa/senders',
    payload: { organizationId, phone: `+5917${suffix}`, label: 'Iso sender' },
  });
  const template = await call(t, owner, {
    method: 'POST',
    url: '/v1/wa/templates',
    payload: { organizationId, name: 'Iso', locale: 'es', variants: ['Hola {guardian}'] },
  });
  return {
    organizationId,
    senderId: createdId(sender, 'wa sender'),
    templateId: createdId(template, 'wa template'),
  };
}

function campaignBody(setup: Record<string, string>) {
  return {
    organizationId: setup.organizationId,
    senderId: setup.senderId,
    templateId: setup.templateId,
    filter: {},
    values: {},
  };
}

async function aCampaign(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const setup = await aWaSetup(t, tenant);
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/wa/campaigns',
    payload: campaignBody(setup),
  });
  return { params: { id: createdId(res, 'wa campaign'), ...setup } };
}

async function waSnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  const owner = await snapshotOwner(t, tenant);
  const org = params.organizationId ?? '';
  const parts = await Promise.all(
    ['senders', 'templates', 'campaigns'].map(async (what) => {
      const res = await call(t, owner, { url: `/v1/wa/${what}?organizationId=${org}` });
      return res.body;
    }),
  );
  return parts.join('\n');
}

export const manifest: IsolationEntry[] = [
  { method: 'GET', url: '/v1/audit', factory: null },
  { method: 'POST', url: '/v1/client-errors', factory: null, tenantless: true },
  { method: 'POST', url: '/v1/client-perf', factory: null, tenantless: true },
  { method: 'GET', url: '/v1/roles', factory: null },
  { method: 'POST', url: '/v1/roles', factory: null },
  { method: 'GET', url: '/v1/roles/:id', factory: aRole },
  { method: 'PATCH', url: '/v1/roles/:id', factory: aRole },
  { method: 'DELETE', url: '/v1/roles/:id', factory: aRole },
  { method: 'GET', url: '/v1/users', factory: null },
  { method: 'POST', url: '/v1/users', factory: null },
  { method: 'GET', url: '/v1/users/:id', factory: aUser },
  { method: 'PATCH', url: '/v1/users/:id', factory: aUser },
  { method: 'PUT', url: '/v1/users/:id/password', factory: aUserPassword },
  { method: 'POST', url: '/v1/users/:id/logout', factory: aUser },
  { method: 'PUT', url: '/v1/users/:id/avatar', factory: aUser },
  { method: 'DELETE', url: '/v1/users/:id/avatar', factory: aUser },
  { method: 'GET', url: '/v1/users/:id/sessions', factory: aUserSession },
  { method: 'DELETE', url: '/v1/users/:id/sessions/:sessionId', factory: aUserSession },
  { method: 'GET', url: '/v1/invitations', factory: null },
  { method: 'POST', url: '/v1/invitations', factory: null },
  { method: 'DELETE', url: '/v1/invitations/:id', factory: anInvitation },
  { method: 'GET', url: '/v1/api-keys', factory: null },
  { method: 'POST', url: '/v1/api-keys', factory: null },
  { method: 'DELETE', url: '/v1/api-keys/:id', factory: anApiKey },
  { method: 'GET', url: '/v1/settings', factory: null },
  { method: 'GET', url: '/v1/dashboard', factory: null },
  { method: 'PUT', url: '/v1/settings/:key', factory: aSetting },
  { method: 'GET', url: '/v1/files', factory: null },
  { method: 'POST', url: '/v1/files', factory: null },
  { method: 'GET', url: '/v1/files/:id', factory: aFile },
  { method: 'PATCH', url: '/v1/files/:id', factory: aFile },
  { method: 'GET', url: '/v1/files/:id/url', factory: aFile },
  { method: 'DELETE', url: '/v1/files/:id', factory: aFile },
  { method: 'GET', url: '/v1/email/log', factory: null },
  { method: 'POST', url: '/v1/email/test', factory: null },
  { method: 'GET', url: '/v1/crons', factory: null },
  { method: 'POST', url: '/v1/crons/preview', factory: null },
  { method: 'GET', url: '/v1/crons/:key', factory: aCron },
  { method: 'PUT', url: '/v1/crons/:key', factory: aCron },
  { method: 'DELETE', url: '/v1/crons/:key', factory: aCron },
  { method: 'POST', url: '/v1/crons/:key/run', factory: aCron },
  { method: 'GET', url: '/v1/crons/:key/runs', factory: aCron },
  { method: 'GET', url: '/v1/scheduled-tasks', factory: null },
  { method: 'POST', url: '/v1/scheduled-tasks', factory: null },
  { method: 'PATCH', url: '/v1/scheduled-tasks/:id', factory: aRoutine },
  { method: 'DELETE', url: '/v1/scheduled-tasks/:id', factory: aRoutine },
  { method: 'POST', url: '/v1/scheduled-tasks/:id/run', factory: aRoutine },
  { method: 'GET', url: '/v1/task-types', factory: null },
  { method: 'GET', url: '/v1/tasks', factory: null },
  { method: 'POST', url: '/v1/tasks', factory: null },
  { method: 'GET', url: '/v1/tasks/:id', factory: aTask },
  { method: 'POST', url: '/v1/tasks/:id/cancel', factory: aTask },
  { method: 'GET', url: '/v1/tasks/:id/result', factory: aTask },
  { method: 'GET', url: '/v1/jobs', factory: null },
  { method: 'GET', url: '/v1/events', factory: null },
  // Inbox and channels routes (Stage 7)
  { method: 'GET', url: '/v1/inbox', factory: null },
  { method: 'GET', url: '/v1/inbox/:id', factory: null },
  { method: 'PATCH', url: '/v1/inbox/:id', factory: null },
  { method: 'POST', url: '/v1/inbox/:id/read', factory: null },
  { method: 'POST', url: '/v1/inbox/:id/messages', factory: null },
  { method: 'GET', url: '/v1/contacts/:id', factory: null },
  { method: 'PATCH', url: '/v1/contacts/:id', factory: null },
  { method: 'POST', url: '/v1/contacts/:id/merge', factory: null },
  { method: 'POST', url: '/v1/inbox/:id/translate-reply', factory: null },
  { method: 'GET', url: '/v1/channels', factory: null },
  { method: 'GET', url: '/v1/channels/:id', factory: null },
  { method: 'PATCH', url: '/v1/channels/:id', factory: null },
  { method: 'DELETE', url: '/v1/channels/:id', factory: null },
  { method: 'GET', url: '/v1/channels/:id/templates', factory: null },
  { method: 'GET', url: '/v1/channels/:id/templates/sync', factory: null },
  { method: 'GET', url: '/v1/integrations/meta/authorize', factory: null },
  // The callback's tenant travels in the signed OAuth `state`, not a resolved hint (route-policy.ts).
  { method: 'GET', url: '/v1/integrations/meta/callback', factory: null, tenantless: true },
  { method: 'POST', url: '/v1/integrations/meta/assets/select', factory: null },
  // AI routes (Stage 12); mounted only when `AI_ENABLED` is on.
  { method: 'POST', url: '/v1/ai/run', factory: null },
  { method: 'GET', url: '/v1/ai/status', factory: null },
  { method: 'POST', url: '/v1/ai/test', factory: null },
  { method: 'GET', url: '/v1/ai/interactions', factory: null },
  // No factory: an `ai_interactions` row is only ever written by a call that reached a provider
  // (engine.ts refuses before recording when none is configured), and the suite has none.
  { method: 'GET', url: '/v1/ai/interactions/:id', factory: null },
  { method: 'POST', url: '/v1/ai/interactions/:id/feedback', factory: null },
  { method: 'GET', url: '/v1/ai/lessons', factory: null },
  { method: 'POST', url: '/v1/ai/lessons', factory: null },
  { method: 'PUT', url: '/v1/ai/lessons/:id', factory: aLesson },
  { method: 'DELETE', url: '/v1/ai/lessons/:id', factory: aLesson },
  // Content translation routes (Stage 11). Translations are rows about another tenant's entity:
  // the entity id factory is a contact, whose notes are the translatable field.
  { method: 'GET', url: '/v1/translations/review-queue', factory: null },
  { method: 'POST', url: '/v1/translations/health', factory: null },
  {
    method: 'POST',
    url: '/v1/translations/:entityType/:entityId/:field',
    factory: aContactNote,
    snapshot: contactNoteSnapshot,
  },
  {
    method: 'PUT',
    url: '/v1/translations/:entityType/:entityId/:field',
    factory: aContactNote,
    snapshot: contactNoteSnapshot,
  },
  // Cleft Care EMR. Organization scope inside a tenant is covered by emr-patients.test.ts; here
  // tenant B replays tenant A's ids.
  { method: 'GET', url: '/v1/me/emr', factory: null },
  { method: 'GET', url: '/v1/organizations', factory: null },
  { method: 'POST', url: '/v1/organizations', factory: null },
  { method: 'GET', url: '/v1/organizations/:id', factory: anOrganization },
  { method: 'PATCH', url: '/v1/organizations/:id', factory: anOrganization },
  {
    method: 'PUT',
    url: '/v1/organizations/:id/links',
    factory: async (t, tenant) => ({
      ...(await anOrganization(t, tenant)),
      body: { organizationIds: [] },
    }),
  },
  { method: 'GET', url: '/v1/organizations/:id/members', factory: anOrganization },
  { method: 'PUT', url: '/v1/organizations/:id/members/:userId', factory: anOrgMember },
  { method: 'DELETE', url: '/v1/organizations/:id/members/:userId', factory: anOrgMember },
  { method: 'GET', url: '/v1/users/:id/specialties', factory: aUser },
  { method: 'PUT', url: '/v1/users/:id/specialties', factory: aUserWithSpecialties },
  { method: 'GET', url: '/v1/catalogs/:catalog', factory: null },
  { method: 'POST', url: '/v1/catalogs/:catalog', factory: null },
  {
    method: 'PATCH',
    url: '/v1/catalogs/:catalog/:id',
    factory: aCatalogEntry,
    snapshot: catalogSnapshot,
  },
  { method: 'GET', url: '/v1/icd10', factory: null },
  { method: 'GET', url: '/v1/patients', factory: null },
  { method: 'POST', url: '/v1/patients', factory: null },
  { method: 'GET', url: '/v1/patients/:id', factory: aPatient, snapshot: chart },
  {
    method: 'PATCH',
    url: '/v1/patients/:id',
    factory: patientWith({ givenNames: 'Renamed' }),
    snapshot: chart,
  },
  { method: 'DELETE', url: '/v1/patients/:id', factory: aPatient, snapshot: chart },
  {
    method: 'PUT',
    url: '/v1/patients/:id/contacts',
    factory: patientWith({ contacts: [] }),
    snapshot: chart,
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/conditions',
    factory: patientWith({ icd10Code: 'Q35.9' }),
    snapshot: chart,
  },
  {
    method: 'PUT',
    url: '/v1/patients/:id/conditions/:childId',
    factory: aPatientChild('conditions', { icd10Code: 'Q35.9' }, { icd10Code: 'Q35.1' }),
    snapshot: chart,
  },
  {
    method: 'DELETE',
    url: '/v1/patients/:id/conditions/:childId',
    factory: aPatientChild('conditions', { icd10Code: 'Q35.9' }),
    snapshot: chart,
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/allergies',
    factory: patientWith({ substance: 'Latex' }),
    snapshot: chart,
  },
  {
    method: 'DELETE',
    url: '/v1/patients/:id/allergies/:childId',
    factory: aPatientChild('allergies', { substance: 'Latex' }),
    snapshot: chart,
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/identifiers',
    factory: patientWith({ type: 'ci', country: 'BO', value: '1234567' }),
    snapshot: chart,
  },
  {
    method: 'DELETE',
    url: '/v1/patients/:id/identifiers/:childId',
    factory: aPatientChild('identifiers', { type: 'ci', country: 'BO', value: '7654321' }),
    snapshot: chart,
  },
  { method: 'GET', url: '/v1/patients/:id/candidacy', factory: aPatient, snapshot: chart },
  {
    method: 'POST',
    url: '/v1/patients/:id/candidacy',
    factory: patientWith({ status: 'on_hold', holdReasonCode: 'E44.0', nextStep: isoStep }),
    snapshot: chart,
  },
  {
    method: 'GET',
    url: '/v1/patients/:id/next-steps',
    factory: aPatient,
    snapshot: patientSnapshot('next-steps'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/next-steps',
    factory: patientWith(isoStep),
    snapshot: patientSnapshot('next-steps'),
  },
  {
    method: 'PATCH',
    url: '/v1/next-steps/:id',
    factory: aNextStep,
    snapshot: patientSnapshot('next-steps'),
  },
  { method: 'GET', url: '/v1/external-providers', factory: null },
  { method: 'POST', url: '/v1/external-providers', factory: null },
  { method: 'GET', url: '/v1/saved-lists', factory: null },
  { method: 'POST', url: '/v1/saved-lists', factory: null },
  { method: 'DELETE', url: '/v1/saved-lists/:id', factory: aSavedList },
  {
    method: 'GET',
    url: '/v1/patients/:id/notes',
    factory: aPatient,
    snapshot: patientSnapshot('notes'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/notes',
    factory: patientWith(isoNote),
    snapshot: patientSnapshot('notes'),
  },
  {
    method: 'PATCH',
    url: '/v1/notes/:id',
    factory: aPatientChild('notes', isoNote, { body: 'changed' }, true),
    snapshot: patientSnapshot('notes'),
  },
  {
    method: 'GET',
    url: '/v1/patients/:id/observations',
    factory: aPatient,
    snapshot: patientSnapshot('observations'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/observations',
    factory: patientWith({
      code: '29463-7',
      value: '8.2',
      unit: 'kg',
      specialtyCode: 'pediatrics',
    }),
    snapshot: patientSnapshot('observations'),
  },
  {
    method: 'GET',
    url: '/v1/patients/:id/prescriptions',
    factory: aPatient,
    snapshot: patientSnapshot('prescriptions'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/prescriptions',
    factory: patientWith(isoRx),
    snapshot: patientSnapshot('prescriptions'),
  },
  {
    method: 'PATCH',
    url: '/v1/prescriptions/:id',
    factory: aPatientChild('prescriptions', isoRx, { status: 'ended' }, true),
    snapshot: patientSnapshot('prescriptions'),
  },
  {
    method: 'GET',
    url: '/v1/patients/:id/studies',
    factory: aPatient,
    snapshot: patientSnapshot('studies'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/studies',
    factory: patientWith(isoStudy),
    snapshot: patientSnapshot('studies'),
  },
  {
    method: 'DELETE',
    url: '/v1/studies/:id',
    factory: aPatientChild('studies', isoStudy, undefined, true),
    snapshot: patientSnapshot('studies'),
  },
  {
    method: 'GET',
    url: '/v1/patients/:id/media',
    factory: aPatient,
    snapshot: patientSnapshot('media'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/media',
    factory: patientWith({ fileId: newId(), session: 'registration' }),
    snapshot: patientSnapshot('media'),
  },
  {
    method: 'DELETE',
    url: '/v1/media/:id',
    factory: aPatientMedia,
    snapshot: patientSnapshot('media'),
  },
  {
    method: 'GET',
    url: '/v1/patients/:id/consents',
    factory: aPatient,
    snapshot: patientSnapshot('consents'),
  },
  {
    method: 'POST',
    url: '/v1/patients/:id/consents',
    factory: patientWith({ type: 'surgery' }),
    snapshot: patientSnapshot('consents'),
  },
  { method: 'GET', url: '/v1/patients/:id/timeline', factory: aPatient, snapshot: chart },
  // Rounds, screening and planning (Stage 16).
  { method: 'GET', url: '/v1/rounds', factory: null },
  { method: 'POST', url: '/v1/rounds', factory: null },
  { method: 'GET', url: '/v1/rounds/:id', factory: aRound() },
  { method: 'PATCH', url: '/v1/rounds/:id', factory: aRound({ name: 'renamed' }) },
  {
    method: 'PUT',
    url: '/v1/rounds/:id/durations',
    factory: aRound({ durations: { palatoplasty: 60 } }),
  },
  {
    method: 'PUT',
    url: '/v1/rounds/:id/stations',
    factory: aRound({
      stations: [
        { code: 'registration', labels: { en: 'R', es: 'R' }, kind: 'required', active: true },
      ],
    }),
  },
  { method: 'POST', url: '/v1/rounds/:id/stations/reset', factory: aRound() },
  {
    method: 'GET',
    url: '/v1/rounds/:id/candidates',
    factory: aRound(),
    snapshot: roundSnapshot('candidates'),
  },
  {
    method: 'POST',
    url: '/v1/rounds/:id/candidates',
    factory: aRound({ patientIds: [newId()] }),
    snapshot: roundSnapshot('candidates'),
  },
  {
    method: 'DELETE',
    url: '/v1/rounds/:id/candidates/:patientId',
    factory: aRound(),
    snapshot: roundSnapshot('candidates'),
  },
  {
    method: 'GET',
    url: '/v1/rounds/:id/screening',
    factory: aRound(),
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'POST',
    url: '/v1/rounds/:id/screening/arrive',
    factory: async (t, tenant) => {
      const fixture = await aRound()(t, tenant);
      return { ...fixture, body: { patientId: fixture.params?.patientId } };
    },
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'POST',
    url: '/v1/screening-visits/:id/advance',
    factory: aVisit,
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'GET',
    url: '/v1/rounds/:id/screening/cards/:code',
    factory: async (t, tenant) => {
      const visit = await aVisit(t, tenant);
      return { params: { id: visit.params?.roundId ?? '', code: ISO_CARD } };
    },
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'GET',
    url: '/v1/rounds/:id/screening/patients/:patientId',
    factory: aRound(),
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'PUT',
    url: '/v1/screening-visits/:id/card',
    factory: async (t, tenant) => ({ ...(await aVisit(t, tenant)), body: { cardCode: null } }),
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'PUT',
    url: '/v1/screening-visits/:id/station-state',
    factory: async (t, tenant) => ({
      ...(await aVisit(t, tenant)),
      body: { stationCode: 'registration', covered: true },
    }),
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'POST',
    url: '/v1/screening-visits/:id/cover',
    factory: async (t, tenant) => ({
      ...(await aVisit(t, tenant)),
      body: { stationCode: 'registration' },
    }),
    snapshot: roundSnapshot('screening'),
  },
  {
    method: 'GET',
    url: '/v1/rounds/:id/planning',
    factory: aRound(),
    snapshot: roundSnapshot('planning'),
  },
  {
    method: 'PUT',
    url: '/v1/rounds/:id/planning',
    factory: async (t, tenant) => {
      const fixture = await aRound()(t, tenant);
      const body = {
        patientId: fixture.params?.patientId,
        caseDate: isoRoundDay,
        tableNo: 1,
        index: 0,
        procedures: ['palatoplasty'],
      };
      return { ...fixture, body };
    },
    snapshot: roundSnapshot('planning'),
  },
  { method: 'PATCH', url: '/v1/cases/:id', factory: aCase, snapshot: roundSnapshot('planning') },
  {
    method: 'GET',
    url: '/v1/rounds/:id/daily-plan',
    factory: aRound(),
    snapshot: roundSnapshot('planning'),
  },
  {
    method: 'GET',
    url: '/v1/rounds/:id/documents',
    factory: aRound(),
    snapshot: roundSnapshot('documents'),
  },
  {
    method: 'POST',
    url: '/v1/rounds/:id/documents',
    factory: aRound({ fileId: newId(), categoryCode: 'other', title: 'x' }),
    snapshot: roundSnapshot('documents'),
  },
  {
    method: 'DELETE',
    url: '/v1/round-documents/:id',
    factory: aRoundDocument,
    snapshot: roundSnapshot('documents'),
  },
  // Post-op, review days, follow-up rules, protocols (Stage 17).
  {
    method: 'GET',
    url: '/v1/rounds/:id/postop',
    factory: aRound(),
    snapshot: roundSnapshot('postop'),
  },
  {
    method: 'POST',
    url: '/v1/cases/:id/operative-note',
    factory: async (t, tenant) => ({
      ...(await aCase(t, tenant)),
      body: { procedurePerformed: 'Iso' },
    }),
    snapshot: postopSnapshot,
  },
  {
    method: 'POST',
    url: '/v1/cases/:id/pacu-notes',
    factory: async (t, tenant) => ({ ...(await aCase(t, tenant)), body: { body: 'Iso' } }),
    snapshot: postopSnapshot,
  },
  {
    method: 'POST',
    url: '/v1/cases/:id/discharge',
    factory: async (t, tenant) => {
      const { params } = await aCase(t, tenant);
      return { params: params ?? {} };
    },
    snapshot: postopSnapshot,
  },
  { method: 'GET', url: '/v1/review-days', factory: null },
  { method: 'POST', url: '/v1/review-days', factory: null },
  {
    method: 'PATCH',
    url: '/v1/review-days/:id',
    factory: async (t, tenant) => ({
      ...(await aReviewDay(t, tenant)),
      body: { place: 'renamed' },
    }),
    snapshot: reviewDaySnapshot,
  },
  {
    method: 'PUT',
    url: '/v1/review-days/:id/patients',
    factory: async (t, tenant) => ({ ...(await aReviewDay(t, tenant)), body: { patientIds: [] } }),
    snapshot: reviewDaySnapshot,
  },
  { method: 'GET', url: '/v1/followup-rules', factory: null },
  {
    method: 'PUT',
    url: '/v1/followup-rules',
    factory: orgConfig('followup-rules', (organizationId) => ({ organizationId, rules: [] })),
    snapshot: orgConfigSnapshot,
  },
  { method: 'GET', url: '/v1/protocols', factory: null },
  {
    method: 'PUT',
    url: '/v1/protocols',
    factory: orgConfig('protocols', (organizationId) => ({ organizationId, steps: [] })),
    snapshot: orgConfigSnapshot,
  },
  { method: 'GET', url: '/v1/patients/:id/protocol', factory: aPatient, snapshot: chart },
  // WhatsApp (Stage 18).
  { method: 'GET', url: '/v1/wa/senders', factory: null },
  { method: 'POST', url: '/v1/wa/senders', factory: null },
  {
    method: 'PATCH',
    url: '/v1/wa/senders/:id',
    factory: async (t, tenant) => {
      const setup = await aWaSetup(t, tenant);
      return { params: { id: setup.senderId ?? '', ...setup }, body: { label: 'renamed' } };
    },
    snapshot: waSnapshot,
  },
  { method: 'GET', url: '/v1/wa/templates', factory: null },
  { method: 'POST', url: '/v1/wa/templates', factory: null },
  {
    method: 'PATCH',
    url: '/v1/wa/templates/:id',
    factory: async (t, tenant) => {
      const setup = await aWaSetup(t, tenant);
      return { params: { id: setup.templateId ?? '', ...setup }, body: { name: 'renamed' } };
    },
    snapshot: waSnapshot,
  },
  {
    method: 'POST',
    url: '/v1/wa/campaigns/preview',
    factory: async (t, tenant) => {
      const setup = await aWaSetup(t, tenant);
      return { params: setup, body: campaignBody(setup) };
    },
    snapshot: waSnapshot,
  },
  {
    method: 'POST',
    url: '/v1/wa/campaigns',
    factory: async (t, tenant) => {
      const setup = await aWaSetup(t, tenant);
      return { params: setup, body: campaignBody(setup) };
    },
    snapshot: waSnapshot,
  },
  { method: 'GET', url: '/v1/wa/campaigns', factory: null },
  { method: 'GET', url: '/v1/wa/campaigns/:id', factory: aCampaign, snapshot: waSnapshot },
  // Reports (Stage 19).
  { method: 'GET', url: '/v1/reports/program', factory: null },
  { method: 'GET', url: '/v1/reports/ages', factory: null },
];
