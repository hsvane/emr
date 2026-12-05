/**
 * Stage 16 acceptance (plan/16): a local round with the default circuit (`htc_review` off),
 * screening that approves (candidacy `ready`) and holds (reason + next step), OR planning whose
 * moves recompute every planned start of the table (30 + 10 + 60 + 10 → third at +1 h 50),
 * Not operated back to `ready` with the reason audited, and the daily OR plan.
 * All patients are invented (product SPEC §23).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, type Agent } from './support/auth.js';

interface RoundDto {
  id: string;
  stations: { code: string; active: boolean }[];
  durations: Record<string, number>;
}
interface Board {
  cases: {
    id: string;
    patient: { id: string };
    tableNo: number;
    plannedStart: string;
    plannedEnd: string;
    sort: number;
  }[];
  ready: { id: string }[];
}

describe('EMR rounds, screening and planning', () => {
  let t: TestApp;
  let owner: Agent;
  let orgId: string;
  let round: RoundDto;
  const patients: string[] = [];

  async function patient(givenNames: string): Promise<string> {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/patients',
      payload: {
        organizationId: orgId,
        givenNames,
        fatherFamily: 'Rojas',
        birthDate: '2000-03-01',
        sex: 'male',
        country: 'BO',
        contacts: [],
        nextStep: { what: 'Screening', specialtyCode: 'surgery' },
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return (res.json() as { patient: { id: string } }).patient.id;
  }

  beforeAll(async () => {
    t = await startTestApp();
    owner = await asOwner(t);
    const org = await call(t, owner, {
      method: 'POST',
      url: '/v1/organizations',
      payload: {
        name: 'Rotary Club Sirari',
        kind: 'local',
        country: 'BO',
        timezone: 'America/La_Paz',
        defaultLocale: 'es',
        mrnPrefix: 'SIR',
      },
    });
    expect(org.statusCode, org.body).toBe(201);
    orgId = (org.json() as { id: string }).id;
    for (const name of ['Ana', 'Beto', 'Carla', 'Dario']) patients.push(await patient(name));
  }, 300_000);

  afterAll(async () => {
    await t.close();
  });

  it('creates a local round with the default circuit and durations', async () => {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/rounds',
      payload: {
        organizationId: orgId,
        type: 'local',
        name: 'Ronda local enero',
        hospital: 'Hospital de Niños',
        surgeryStartDate: '2027-01-11',
        surgeryEndDate: '2027-01-13',
        tablesCount: 2,
        firstCaseTime: '08:00',
        turnoverMinutes: 10,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    round = res.json() as RoundDto;
    expect(round.stations.find((s) => s.code === 'htc_review')?.active).toBe(false);
    expect(round.stations.find((s) => s.code === 'surgery')?.active).toBe(true);
    expect(round.durations.palatoplasty).toBe(90);

    const durations = await call(t, owner, {
      method: 'PUT',
      url: `/v1/rounds/${round.id}/durations`,
      payload: { durations: { fistula_repair: 30, palatoplasty: 60 } },
    });
    expect(durations.statusCode, durations.body).toBe(200);
    expect((durations.json() as RoundDto).durations.fistula_repair).toBe(30);
  });

  it('lets a local round skip surgery days, but never a mission', async () => {
    const base = {
      organizationId: orgId,
      name: 'Revisiones febrero',
      hospital: 'Hospital de Niños',
    };
    const post = (payload: Record<string, unknown>) =>
      call(t, owner, { method: 'POST', url: '/v1/rounds', payload: { ...base, ...payload } });

    const checkups = await post({ type: 'local', screeningDate: '2027-02-06' });
    expect(checkups.statusCode, checkups.body).toBe(201);
    const dto = checkups.json() as RoundDto & {
      surgeryStartDate: string | null;
      surgeryEndDate: string | null;
    };
    expect(dto.surgeryStartDate).toBeNull();
    expect(dto.surgeryEndDate).toBeNull();
    const plan = await call(t, owner, {
      method: 'GET',
      url: `/v1/rounds/${dto.id}/daily-plan`,
    });
    expect(plan.statusCode, plan.body).toBe(200);
    expect(plan.json()).toMatchObject({ date: null, tables: [] });

    // Without surgery days, the screening day is the date of the round.
    expect((await post({ type: 'local' })).statusCode).toBe(422);
    // Surgery dates go in pairs.
    expect(
      (await post({ type: 'local', screeningDate: '2027-02-06', surgeryStartDate: '2027-02-08' }))
        .statusCode,
    ).toBe(422);
    // A mission always operates.
    expect((await post({ type: 'mission', screeningDate: '2027-02-06' })).statusCode).toBe(422);
  });

  it('screens: approves to ready and refuses a hold without a next step', async () => {
    const added = await call(t, owner, {
      method: 'POST',
      url: `/v1/rounds/${round.id}/candidates`,
      payload: { patientIds: patients.slice(0, 3) },
    });
    expect(added.statusCode, added.body).toBe(200);

    let visitIds: Record<string, string> = {};
    for (const patientId of patients) {
      const arrived = await call(t, owner, {
        method: 'POST',
        url: `/v1/rounds/${round.id}/screening/arrive`,
        payload: { patientId },
      });
      expect(arrived.statusCode, arrived.body).toBe(200);
      const board = arrived.json() as {
        columns: { cards: { visitId: string; patient: { id: string } }[] }[];
      };
      visitIds = Object.fromEntries(
        board.columns.flatMap((c) => c.cards.map((card) => [card.patient.id, card.visitId])),
      );
    }
    // The fourth one walked in.
    const candidates = (
      await call(t, owner, { url: `/v1/rounds/${round.id}/candidates` })
    ).json() as { source: string }[];
    expect(candidates.filter((c) => c.source === 'walk_in')).toHaveLength(1);

    const toSurgery = await call(t, owner, {
      method: 'POST',
      url: `/v1/screening-visits/${visitIds[patients[0] as string]}/advance`,
      payload: { toStation: 'surgery' },
    });
    expect(toSurgery.statusCode, toSurgery.body).toBe(200);

    for (const patientId of patients.slice(0, 3)) {
      const approved = await call(t, owner, {
        method: 'POST',
        url: `/v1/screening-visits/${visitIds[patientId]}/advance`,
        payload: { result: 'approved' },
      });
      expect(approved.statusCode, approved.body).toBe(200);
    }
    const hold = await call(t, owner, {
      method: 'POST',
      url: `/v1/screening-visits/${visitIds[patients[3] as string]}/advance`,
      payload: { result: 'on_hold', holdReasonCode: 'E44.0' },
    });
    expect((hold.json() as { code: string }).code).toBe('next_step_required');

    const chart = (await call(t, owner, { url: `/v1/patients/${patients[0]}` })).json() as {
      patient: { candidacyStatus: string };
    };
    expect(chart.patient.candidacyStatus).toBe('ready');
  });

  it('schedules cases and recomputes the planned start of every case of the table', async () => {
    const schedule = async (patientId: string, procedures: string[], index: number) => {
      const res = await call(t, owner, {
        method: 'PUT',
        url: `/v1/rounds/${round.id}/planning`,
        payload: { patientId, caseDate: '2027-01-11', tableNo: 1, index, procedures },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as Board;
    };
    await schedule(patients[0] as string, ['fistula_repair'], 0); // 30 min
    await schedule(patients[1] as string, ['palatoplasty'], 1); // 60 min
    let board = await schedule(patients[2] as string, ['fistula_repair'], 2);
    const table = board.cases.filter((c) => c.tableNo === 1).sort((a, b) => a.sort - b.sort);
    expect(table.map((c) => c.plannedStart)).toEqual(['08:00', '08:40', '09:50']);

    // Moving the third case to the top shifts every other case of the table.
    const third = table[2] as Board['cases'][number];
    const moved = await call(t, owner, {
      method: 'PUT',
      url: `/v1/rounds/${round.id}/planning`,
      payload: { caseId: third.id, caseDate: '2027-01-11', tableNo: 1, index: 0 },
    });
    expect(moved.statusCode, moved.body).toBe(200);
    board = moved.json() as Board;
    const reordered = board.cases.filter((c) => c.tableNo === 1).sort((a, b) => a.sort - b.sort);
    expect(reordered.map((c) => [c.patient.id, c.plannedStart])).toEqual([
      [patients[2], '08:00'],
      [patients[0], '08:40'],
      [patients[1], '09:20'],
    ]);
    const chart = (await call(t, owner, { url: `/v1/patients/${patients[1]}` })).json() as {
      patient: { candidacyStatus: string };
    };
    expect(chart.patient.candidacyStatus).toBe('scheduled');
  });

  it('sends a Not operated case back to ready with the reason audited', async () => {
    const board = (
      await call(t, owner, { url: `/v1/rounds/${round.id}/planning` })
    ).json() as Board;
    const first = board.cases.find((c) => c.patient.id === patients[2]) as Board['cases'][number];
    const missing = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/cases/${first.id}`,
      payload: { status: 'not_operated' },
    });
    expect(missing.statusCode).toBe(422);
    const res = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/cases/${first.id}`,
      payload: { status: 'not_operated', notOperatedReason: 'ate_before_surgery' },
    });
    expect(res.statusCode, res.body).toBe(200);
    const after = (
      await call(t, owner, { url: `/v1/rounds/${round.id}/planning` })
    ).json() as Board;
    expect(after.cases.map((c) => c.patient.id)).not.toContain(patients[2]);
    expect(after.ready.map((p) => p.id)).toContain(patients[2]);
    const table = after.cases.filter((c) => c.tableNo === 1).sort((a, b) => a.sort - b.sort);
    expect(table.map((c) => c.plannedStart)).toEqual(['08:00', '08:40']);
    const audit = (
      await call(t, owner, { url: '/v1/audit?action=planning.not_operated' })
    ).json() as {
      items: { entityId: string; after: { notOperatedReason: string } }[];
    };
    expect(audit.items.find((i) => i.entityId === first.id)?.after.notOperatedReason).toBe(
      'ate_before_surgery',
    );
  });

  it('prints the daily OR plan per table', async () => {
    const res = await call(t, owner, { url: `/v1/rounds/${round.id}/daily-plan?date=2027-01-11` });
    expect(res.statusCode, res.body).toBe(200);
    const plan = res.json() as {
      tables: { tableNo: number; cases: { start: string; end: string; procedures: string[] }[] }[];
    };
    expect(plan.tables).toHaveLength(2);
    expect(plan.tables[0]?.cases.map((c) => [c.start, c.end])).toEqual([
      ['08:00', '08:30'],
      ['08:40', '09:40'],
    ]);
  });

  it('closes the loop: operative note → operated, discharge → follow-up next steps', async () => {
    const users = (await call(t, owner, { url: '/v1/users?limit=100' })).json() as {
      items: { id: string; email: string }[];
    };
    const me = users.items.find((u) => u.email === t.owner.email) as { id: string };
    await call(t, owner, {
      method: 'PUT',
      url: `/v1/users/${me.id}/specialties`,
      payload: { specialties: ['surgery'] },
    });
    const rules = await call(t, owner, {
      method: 'PUT',
      url: '/v1/followup-rules',
      payload: {
        organizationId: orgId,
        rules: [
          {
            procedureCode: 'palatoplasty',
            offsetDays: 7,
            labels: { en: 'Palate wound check', es: 'Control de herida de paladar' },
            specialtyCode: 'surgery',
          },
          {
            offsetDays: 30,
            labels: { en: 'One-month control', es: 'Control al mes' },
            specialtyCode: 'surgery',
          },
          {
            procedureCode: 'orthognathic',
            offsetDays: 3,
            labels: { en: 'Not this one', es: 'No esta' },
            specialtyCode: 'surgery',
          },
        ],
      },
    });
    expect(rules.statusCode, rules.body).toBe(200);

    const board = (
      await call(t, owner, { url: `/v1/rounds/${round.id}/planning` })
    ).json() as Board;
    const palate = board.cases.find((c) => c.patient.id === patients[1]) as Board['cases'][number];
    const early = await call(t, owner, { method: 'POST', url: `/v1/cases/${palate.id}/discharge` });
    expect((early.json() as { code: string }).code).toBe('invalid_transition');

    const note = await call(t, owner, {
      method: 'POST',
      url: `/v1/cases/${palate.id}/operative-note`,
      payload: {
        procedurePerformed: 'Palatoplastia',
        findings: 'Fisura completa, cierre sin tensión.',
      },
    });
    expect(note.statusCode, note.body).toBe(200);
    expect((note.json() as { case: { status: string } }).case.status).toBe('done');
    const pacu = await call(t, owner, {
      method: 'POST',
      url: `/v1/cases/${palate.id}/pacu-notes`,
      payload: { body: 'Despierta sin incidentes.' },
    });
    expect((pacu.json() as { pacuNotes: unknown[] }).pacuNotes).toHaveLength(1);

    const cleared = await call(t, owner, {
      method: 'POST',
      url: `/v1/cases/${palate.id}/discharge`,
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect((cleared.json() as { clearedByName: string | null }).clearedByName).not.toBeNull();
    const steps = (
      await call(t, owner, { url: `/v1/patients/${patients[1]}/next-steps` })
    ).json() as {
      what: string;
      createdFrom: string;
      dueDate: string;
    }[];
    const followups = steps
      .filter((s) => s.createdFrom === 'discharge')
      .map((s) => s.what)
      .sort();
    expect(followups).toEqual(['One-month control', 'Palate wound check']);

    const protocol = (
      await call(t, owner, { url: `/v1/patients/${patients[1]}/protocol` })
    ).json() as {
      steps: { step: { stepCode: string }; state: string }[];
    };
    expect(protocol.steps.find((s) => s.step.stepCode === 'palatoplasty')?.state).toBe('done');
    expect(protocol.steps.find((s) => s.step.stepCode === 'orthodontics')?.state).toBe('overdue');

    const day = await call(t, owner, {
      method: 'POST',
      url: '/v1/review-days',
      payload: {
        organizationId: orgId,
        date: '2027-02-15',
        place: 'Club Rotario',
        patientIds: [patients[1]],
      },
    });
    expect(day.statusCode, day.body).toBe(201);
    expect((day.json() as { patients: unknown[] }).patients).toHaveLength(1);
  });

  it('reports the round: seen, operated, procedures and Not operated reasons', async () => {
    const res = await call(t, owner, { url: `/v1/reports/program?roundId=${round.id}` });
    expect(res.statusCode, res.body).toBe(200);
    const report = res.json() as {
      seen: number;
      operated: number;
      notOperated: number;
      byProcedure: { code: string; count: number }[];
      notOperatedByReason: { code: string; count: number }[];
    };
    expect(report.seen).toBe(4);
    expect(report.operated).toBe(1);
    expect(report.notOperated).toBe(1);
    expect(report.byProcedure).toEqual([{ code: 'palatoplasty', count: 1 }]);
    expect(report.notOperatedByReason).toEqual([{ code: 'ate_before_surgery', count: 1 }]);
  });
});
