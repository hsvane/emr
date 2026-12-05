/**
 * Screening section (plan/16 "Screening section"): QR cards linked per round (exact, reusable
 * across rounds), lookup by card, covering a station moves the patient to the next uncovered
 * one, the `screening` role writes chart sections only while the patient's visit is in
 * progress, "Other specialties" notes, the Supervisor-only card relink, and the station's
 * chart section in the round setup. All patients are invented (product SPEC §23).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, inviteAndAccept, login, type Agent } from './support/auth.js';

interface Station {
  code: string;
  active: boolean;
  chartSection: string;
  chartSectionSet: boolean;
  labels: Record<string, string>;
  kind: 'required' | 'optional';
}
interface RoundDto {
  id: string;
  stations: Station[];
}
interface Entry {
  card: {
    visitId: string | null;
    patient: { id: string };
    stationCode: string | null;
    coveredStations: string[];
    cardCode: string | null;
    result: string | null;
  };
}

describe('EMR screening section', () => {
  let t: TestApp;
  let owner: Agent;
  let volunteer: Agent;
  let orgId: string;
  let round: RoundDto;
  let ana: string;
  let beto: string;
  let visitId: string;

  async function patient(givenNames: string): Promise<string> {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/patients',
      payload: {
        organizationId: orgId,
        givenNames,
        fatherFamily: 'Quispe',
        birthDate: '2001-05-10',
        sex: 'female',
        country: 'BO',
        contacts: [],
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return (res.json() as { patient: { id: string } }).patient.id;
  }

  async function newRound(name: string): Promise<RoundDto> {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/rounds',
      payload: {
        organizationId: orgId,
        type: 'local',
        name,
        hospital: 'Hospital de Niños',
        screeningDate: '2027-01-10',
        surgeryStartDate: '2027-01-11',
        surgeryEndDate: '2027-01-12',
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as RoundDto;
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
        mrnPrefix: 'SCR',
      },
    });
    expect(org.statusCode, org.body).toBe(201);
    orgId = (org.json() as { id: string }).id;
    const user = await inviteAndAccept(t, owner, {
      email: 'voluntario@example.test',
      roleKey: 'screening',
    });
    const member = await call(t, owner, {
      method: 'PUT',
      url: `/v1/organizations/${orgId}/members/${user.id}`,
    });
    expect(member.statusCode, member.body).toBe(204);
    volunteer = await login(t, user);
    ana = await patient('Ana');
    beto = await patient('Beto');
    round = await newRound('Screening enero');
  }, 300_000);

  afterAll(async () => {
    await t.close();
  });

  it('derives the chart section of each station and lets the setup override it', async () => {
    const section = (code: string) => round.stations.find((s) => s.code === code)?.chartSection;
    expect(section('registration')).toBe('general');
    expect(section('triage')).toBe('vitals');
    expect(section('htc_review')).toBe('media');
    expect(section('pediatrics')).toBe('pediatrics');

    const stations = [
      ...round.stations.map(({ code, labels, kind, active }) => ({ code, labels, kind, active })),
      {
        code: 'custom_dentistry',
        labels: { en: 'Dentistry', es: 'Odontología' },
        kind: 'optional' as const,
        active: true,
      },
    ];
    const bad = await call(t, owner, {
      method: 'PUT',
      url: `/v1/rounds/${round.id}/stations`,
      payload: { stations: [{ ...stations[0], chartSection: 'nope' }, ...stations.slice(1)] },
    });
    expect(bad.statusCode, bad.body).toBe(422);

    const res = await call(t, owner, {
      method: 'PUT',
      url: `/v1/rounds/${round.id}/stations`,
      payload: { stations },
    });
    expect(res.statusCode, res.body).toBe(200);
    round = res.json() as RoundDto;
    const dentistry = round.stations.find((s) => s.code === 'custom_dentistry');
    expect(dentistry?.chartSection).toBe('other');
    expect(dentistry?.chartSectionSet).toBe(false);
  });

  it('links a QR card on arrival and finds the patient by it, case included', async () => {
    const arrive = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/rounds/${round.id}/screening/arrive`,
      payload: { patientId: ana, cardCode: 'Ab3dE6gH9jK2' },
    });
    expect(arrive.statusCode, arrive.body).toBe(200);

    const found = await call(t, volunteer, {
      url: `/v1/rounds/${round.id}/screening/cards/Ab3dE6gH9jK2`,
    });
    expect(found.statusCode, found.body).toBe(200);
    const entry = found.json() as Entry;
    expect(entry.card.patient.id).toBe(ana);
    expect(entry.card.stationCode).toBe('registration');
    visitId = entry.card.visitId as string;

    const otherCase = await call(t, volunteer, {
      url: `/v1/rounds/${round.id}/screening/cards/ab3de6gh9jk2`,
    });
    expect(otherCase.statusCode).toBe(404);
    expect((otherCase.json() as { code: string }).code).toBe('card_not_found');

    const taken = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/rounds/${round.id}/screening/arrive`,
      payload: { patientId: beto, cardCode: 'Ab3dE6gH9jK2' },
    });
    expect(taken.statusCode).toBe(409);
    expect((taken.json() as { code: string }).code).toBe('card_in_use');
  });

  it('reuses the same card in another round', async () => {
    const next = await newRound('Screening julio');
    const res = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/rounds/${next.id}/screening/arrive`,
      payload: { patientId: beto, cardCode: 'Ab3dE6gH9jK2' },
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  it('covers a station and moves the patient to the next uncovered one', async () => {
    // Out of order first: pediatrics is covered while the patient waits at registration.
    const early = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/screening-visits/${visitId}/cover`,
      payload: { stationCode: 'pediatrics' },
    });
    expect(early.statusCode, early.body).toBe(200);
    expect((early.json() as Entry).card.stationCode).toBe('registration');

    const reg = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/screening-visits/${visitId}/cover`,
      payload: { stationCode: 'registration' },
    });
    expect(reg.statusCode, reg.body).toBe(200);
    const card = (reg.json() as Entry).card;
    expect(card.coveredStations).toEqual(expect.arrayContaining(['registration', 'pediatrics']));
    expect(card.stationCode).toBe('triage');

    const tri = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/screening-visits/${visitId}/cover`,
      payload: { stationCode: 'triage' },
    });
    // htc_review is off on a local round and pediatrics is covered: anesthesia is next.
    expect((tri.json() as Entry).card.stationCode).toBe('anesthesia');
  });

  it('lets the screening role write any specialty only while the visit is in progress', async () => {
    const note = (patientId: string, specialtyCode: string) =>
      call(t, volunteer, {
        method: 'POST',
        url: `/v1/patients/${patientId}/notes`,
        payload: { specialtyCode, body: 'Paladar fisurado completo, buen estado general.' },
      });
    expect((await note(ana, 'anesthesia')).statusCode).toBe(201);
    // Beto's visit is in progress in the other round: the grant follows any open round.
    const notInRound = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/patients/${beto}/observations`,
      payload: { code: 'weight', value: '31', unit: 'kg', specialtyCode: 'general_nutrition' },
    });
    expect(notInRound.statusCode, notInRound.body).toBe(201);

    const chart = await call(t, volunteer, { url: `/v1/patients/${ana}` });
    const editable = (chart.json() as { editableSpecialties: string[] }).editableSpecialties;
    expect(editable).toEqual(expect.arrayContaining(['surgery', 'other']));

    const prescription = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/patients/${ana}/prescriptions`,
      payload: { specialtyCode: 'surgery', medication: 'Paracetamol', dose: '5 ml' },
    });
    expect(prescription.statusCode).toBe(403);
  });

  it('records an Other specialties consult with the specialist and the specialty', async () => {
    const missing = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/patients/${ana}/notes`,
      payload: { specialtyCode: 'other', body: 'Caries en incisivos.' },
    });
    expect(missing.statusCode).toBe(422);

    const res = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/patients/${ana}/notes`,
      payload: {
        specialtyCode: 'other',
        specialistName: 'Dra. Paula Vaca',
        specialtyLabel: 'Odontología',
        body: 'Caries en incisivos; control en 3 meses.',
        roundId: round.id,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    const timeline = await call(t, volunteer, { url: `/v1/patients/${ana}/timeline` });
    const entries = timeline.json() as { title: string; actorName: string | null }[];
    expect(
      entries.some((e) => e.title === 'Odontología' && e.actorName === 'Dra. Paula Vaca'),
    ).toBe(true);
  });

  it('keeps the card relink for the Supervisor permission', async () => {
    const refused = await call(t, volunteer, {
      method: 'PUT',
      url: `/v1/screening-visits/${visitId}/card`,
      payload: { cardCode: 'Zz9yX8wV7uT6' },
    });
    expect(refused.statusCode).toBe(403);
    const res = await call(t, owner, {
      method: 'PUT',
      url: `/v1/screening-visits/${visitId}/card`,
      payload: { cardCode: 'Zz9yX8wV7uT6' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as Entry).card.cardCode).toBe('Zz9yX8wV7uT6');
  });

  it('keeps the write window open after the Supervisor decides, while the round is open', async () => {
    const approved = await call(t, owner, {
      method: 'POST',
      url: `/v1/screening-visits/${visitId}/advance`,
      payload: { result: 'approved' },
    });
    expect(approved.statusCode, approved.body).toBe(200);
    const late = await call(t, volunteer, {
      method: 'POST',
      url: `/v1/patients/${ana}/notes`,
      payload: { specialtyCode: 'surgery', body: 'Nota tardía.' },
    });
    expect(late.statusCode, late.body).toBe(201);
  });
});
