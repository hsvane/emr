/**
 * Cleft Care EMR business rules (plan/14–15, product CLAUDE.md): organization visibility
 * (member, partner link, unlinked), guardian rule for minors, generated MRN, hold with a coded
 * reason and a next step, the "never lose track" invariant, and specialty edit permissions.
 * All patient data here is invented (product SPEC §23).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, inviteAndAccept, login, type Agent } from './support/auth.js';

interface Org {
  id: string;
}

async function createOrg(t: TestApp, owner: Agent, body: Record<string, unknown>): Promise<Org> {
  const res = await call(t, owner, { method: 'POST', url: '/v1/organizations', payload: body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as Org;
}

const step = { what: 'Pediatric evaluation', specialtyCode: 'pediatrics', dueDate: '2027-01-10' };

function babyBody(organizationId: string, contacts: unknown[]) {
  return {
    organizationId,
    givenNames: 'Mateo Alejandro',
    fatherFamily: 'Choque',
    motherFamily: 'Mamani',
    birthDate: '2026-05-30',
    sex: 'male',
    country: 'BO',
    regionCode: 'BO-S',
    municipalityCode: 'BO-S-santa-cruz-de-la-sierra',
    needsTransport: true,
    contacts,
    cleftDiagnosis: { icd10Code: 'Q37.5', side: 'left' },
    nextStep: step,
  };
}

const mother = {
  relationshipCode: 'MTH',
  name: 'Rosa Mamani',
  phone: '+59170000001',
  whatsapp: true,
  isLegalGuardian: true,
};

describe('EMR patients', () => {
  let t: TestApp;
  let owner: Agent;
  let rotary: Org;
  let htc: Org;
  let other: Org;
  let pediatrician: Agent;
  let partner: Agent;
  let outsider: Agent;
  let patientId: string;

  beforeAll(async () => {
    t = await startTestApp();
    owner = await asOwner(t);
    rotary = await createOrg(t, owner, {
      name: 'Rotary Club Sirari',
      kind: 'local',
      country: 'BO',
      cityMunicipalityCode: 'BO-S-santa-cruz-de-la-sierra',
      timezone: 'America/La_Paz',
      defaultLocale: 'es',
      mrnPrefix: 'SIR',
    });
    htc = await createOrg(t, owner, {
      name: 'HTC Southeast',
      kind: 'partner',
      country: 'US',
      timezone: 'America/New_York',
      defaultLocale: 'en',
      mrnPrefix: 'HTC',
    });
    other = await createOrg(t, owner, {
      name: 'Other club',
      kind: 'local',
      country: 'CO',
      timezone: 'America/Bogota',
      defaultLocale: 'es',
      mrnPrefix: 'OTH',
    });
    const linked = await call(t, owner, {
      method: 'PUT',
      url: `/v1/organizations/${htc.id}/links`,
      payload: { organizationIds: [rotary.id] },
    });
    expect(linked.statusCode, linked.body).toBe(200);

    const ped = await inviteAndAccept(t, owner, {
      email: 'ped@example.test',
      roleKey: 'specialist',
    });
    const htcUser = await inviteAndAccept(t, owner, {
      email: 'htc@example.test',
      roleKey: 'partner_team',
    });
    const out = await inviteAndAccept(t, owner, {
      email: 'out@example.test',
      roleKey: 'specialist',
    });
    for (const [org, user] of [
      [rotary, ped],
      [htc, htcUser],
      [other, out],
    ] as const) {
      const res = await call(t, owner, {
        method: 'PUT',
        url: `/v1/organizations/${org.id}/members/${user.id}`,
      });
      expect(res.statusCode, res.body).toBe(204);
    }
    const spec = await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${ped.id}/specialties`,
      payload: { specialties: ['pediatrics'] },
    });
    expect(spec.statusCode, spec.body).toBe(200);
    pediatrician = await login(t, ped);
    partner = await login(t, htcUser);
    outsider = await login(t, out);
  }, 300_000);

  afterAll(async () => {
    await t.close();
  });

  it('refuses a minor without a legal guardian', async () => {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/patients',
      payload: babyBody(rotary.id, [{ ...mother, isLegalGuardian: false }]),
    });
    expect(res.statusCode).toBe(422);
    expect((res.json() as { code: string }).code).toBe('guardian_required');
  });

  it('registers a minor with a guardian and generates the MRN', async () => {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/patients',
      payload: babyBody(rotary.id, [mother]),
    });
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json() as {
      patient: { id: string; mrn: string; candidacyStatus: string; outOfTown: boolean };
      warnings: string[];
    };
    expect(body.patient.mrn).toMatch(/^SIR-\d{4}-0001$/);
    expect(body.patient.candidacyStatus).toBe('candidate');
    expect(body.patient.outOfTown).toBe(false);
    expect(body.warnings).toContain('no_photo');
    patientId = body.patient.id;
  });

  it('registers without diagnosis or next step and opens the default screening step', async () => {
    // Registration staff are not clinicians: no diagnosis, no next step. Another family (phone,
    // no support needs) so the list and search counts below stay as they are.
    const { cleftDiagnosis: _dx, nextStep: _step, ...registration } = babyBody(rotary.id, [
      { ...mother, name: 'Lucía Vaca', phone: '+59170000009' },
    ]);
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/patients',
      payload: { ...registration, givenNames: 'Valentina', needsTransport: false },
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = (res.json() as { patient: { id: string } }).patient.id;
    const steps = (
      await call(t, owner, { url: `/v1/patients/${id}/next-steps` })
    ).json() as { what: string; specialtyCode: string; status: string; createdFrom: string }[];
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      specialtyCode: 'surgery',
      status: 'open',
      createdFrom: 'protocol',
    });
    expect(steps[0]?.what.length).toBeGreaterThan(0);
  });

  it('shows the patient to the linked partner and hides it from an unlinked organization', async () => {
    const forPartner = await call(t, partner, { url: '/v1/patients' });
    expect(forPartner.statusCode).toBe(200);
    expect((forPartner.json() as { items: { id: string }[] }).items.map((p) => p.id)).toContain(
      patientId,
    );

    const forOutsider = await call(t, outsider, { url: '/v1/patients' });
    expect((forOutsider.json() as { items: unknown[] }).items).toHaveLength(0);
    expect((await call(t, outsider, { url: `/v1/patients/${patientId}` })).statusCode).toBe(404);
    expect((await call(t, outsider, { url: `/v1/patients/${patientId}/notes` })).statusCode).toBe(
      404,
    );

    const orgs = (await call(t, partner, { url: '/v1/organizations' })).json() as { id: string }[];
    expect(orgs.map((o) => o.id).sort()).toEqual([htc.id, rotary.id].sort());
  });

  it('requires a coded reason and a next step to put a patient on hold', async () => {
    const noReason = await call(t, owner, {
      method: 'POST',
      url: `/v1/patients/${patientId}/candidacy`,
      payload: { status: 'on_hold', nextStep: step },
    });
    expect(noReason.statusCode).toBe(422);
    const noStep = await call(t, owner, {
      method: 'POST',
      url: `/v1/patients/${patientId}/candidacy`,
      payload: { status: 'on_hold', holdReasonCode: 'E44.0' },
    });
    expect((noStep.json() as { code: string }).code).toBe('next_step_required');
    const ok = await call(t, owner, {
      method: 'POST',
      url: `/v1/patients/${patientId}/candidacy`,
      payload: {
        status: 'on_hold',
        holdReasonCode: 'E44.0',
        nextStep: {
          what: 'Nutritional recovery check',
          specialtyCode: 'general_nutrition',
          dueDate: '2026-12-15',
        },
      },
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((ok.json() as { candidacyStatus: string }).candidacyStatus).toBe('on_hold');
    const skip = await call(t, owner, {
      method: 'POST',
      url: `/v1/patients/${patientId}/candidacy`,
      payload: { status: 'operated' },
    });
    expect((skip.json() as { code: string }).code).toBe('invalid_transition');
    const audit = await call(t, owner, { url: '/v1/audit?action=patients.candidacy' });
    expect(
      (audit.json() as { items: { entityId: string }[] }).items.some(
        (i) => i.entityId === patientId,
      ),
    ).toBe(true);
  });

  it('never closes the last open next step without a replacement', async () => {
    const steps = (
      await call(t, owner, { url: `/v1/patients/${patientId}/next-steps` })
    ).json() as {
      id: string;
      status: string;
    }[];
    const open = steps.filter((s) => s.status === 'open');
    expect(open.length).toBe(2);
    const first = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/next-steps/${open[0]?.id}`,
      payload: { status: 'done' },
    });
    expect(first.statusCode, first.body).toBe(200);
    const last = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/next-steps/${open[1]?.id}`,
      payload: { status: 'done' },
    });
    expect(last.statusCode).toBe(409);
    expect((last.json() as { code: string }).code).toBe('next_step_required');
    const replaced = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/next-steps/${open[1]?.id}`,
      payload: {
        status: 'done',
        replacement: { what: 'Weight control', specialtyCode: 'general_nutrition' },
      },
    });
    expect(replaced.statusCode, replaced.body).toBe(200);
  });

  it('lets a specialist write only their own specialty', async () => {
    const own = await call(t, pediatrician, {
      method: 'POST',
      url: `/v1/patients/${patientId}/notes`,
      payload: { specialtyCode: 'pediatrics', body: 'Buen estado general, peso en recuperación.' },
    });
    expect(own.statusCode, own.body).toBe(201);
    const foreign = await call(t, pediatrician, {
      method: 'POST',
      url: `/v1/patients/${patientId}/notes`,
      payload: { specialtyCode: 'surgery', body: 'Plan quirúrgico.' },
    });
    expect(foreign.statusCode).toBe(403);
    expect((foreign.json() as { code: string }).code).toBe('specialty_forbidden');
    const notes = await call(t, partner, { url: `/v1/patients/${patientId}/notes` });
    expect((notes.json() as unknown[]).length).toBe(1);
  });

  it('lists smart lists and searches by guardian phone', async () => {
    const onHoldRes = await call(t, owner, { url: '/v1/patients?list=on_hold' });
    expect(onHoldRes.statusCode, onHoldRes.body).toBe(200);
    const onHold = onHoldRes.json() as { items: { id: string }[] };
    expect(onHold.items.map((p) => p.id)).toContain(patientId);
    const support = (await call(t, owner, { url: '/v1/patients?list=needs_support' })).json() as {
      items: unknown[];
    };
    expect(support.items).toHaveLength(1);
    const byPhoneRes = await call(t, owner, { url: '/v1/patients?q=70000001' });
    expect(byPhoneRes.statusCode, byPhoneRes.body).toBe(200);
    const byPhone = byPhoneRes.json() as { items: unknown[] };
    expect(byPhone.items).toHaveLength(1);
    const icd = (await call(t, owner, { url: '/v1/icd10?q=Q37' })).json() as {
      code: string;
      programSubset: boolean;
    }[];
    expect(icd[0]?.programSubset).toBe(true);

    // Every word, any order, either language, accents and case ignored.
    const search = async (q: string) =>
      (
        (await call(t, owner, { url: `/v1/icd10?q=${encodeURIComponent(q)}&limit=50` })).json() as {
          code: string;
          descriptionEs: string | null;
        }[]
      ).map((row) => row.code);
    expect(await search('leporino BILATERAL')).toContain('Q36.0');
    expect(await search('bilateral labio')).toContain('Q36.0');
    expect(await search('paladar hendido')).toContain('Q35.9');
    expect(await search('anemia hierro')).toContain('D50');
    expect(await search('ferropenica')).toContain('D50.9');
    expect(await search('úvula')).toContain('Q35.7');
    expect(await search('uvula')).toContain('Q35.7');
    expect(await search('cleft palate unspecified')).toContain('Q35.9');
    expect(await search('hendido zzzz')).toEqual([]);
    const es = (await call(t, owner, { url: '/v1/icd10?q=Q36.0' })).json() as {
      descriptionEs: string | null;
    }[];
    expect(es[0]?.descriptionEs).toBe('Labio leporino bilateral');
  });
});
