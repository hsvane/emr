/**
 * Stage 18 (plan/18): group messages from a smart list through a fake transport. The per-number
 * rate limit is mandatory (product SPEC §18): with 2 messages per minute, the third message of a
 * campaign is not sent in the same window. Inbound "BAJA" opts the number out, and opted-out
 * contacts are skipped. Every message ends with the opt-out line in the template's locale.
 * All data is invented (product SPEC §23).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, type Agent } from './support/auth.js';
import { setWaDriver, type WaOutgoing } from '../src/modules/whatsapp/driver.js';

describe('EMR WhatsApp group messages', () => {
  let t: TestApp;
  let owner: Agent;
  let orgId: string;
  let senderId: string;
  let templateId: string;
  const sent: WaOutgoing[] = [];

  const guardians = [
    { name: 'Rosa Mamani', phone: '+59170000011' },
    { name: 'Juana Quispe', phone: '+59170000012' },
    { name: 'Elena Choque', phone: '+59170000013' },
  ];

  beforeAll(async () => {
    setWaDriver({ name: 'test', send: async (message) => void sent.push(message) });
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
    orgId = (org.json() as { id: string }).id;
    for (const [index, guardian] of guardians.entries()) {
      const res = await call(t, owner, {
        method: 'POST',
        url: '/v1/patients',
        payload: {
          organizationId: orgId,
          givenNames: ['Mateo', 'Lucía', 'Sofía'][index],
          fatherFamily: 'Flores',
          birthDate: '2025-06-01',
          sex: 'male',
          country: 'BO',
          contacts: [
            {
              relationshipCode: 'MTH',
              name: guardian.name,
              phone: guardian.phone,
              whatsapp: true,
              isLegalGuardian: true,
            },
          ],
          nextStep: { what: 'Screening', specialtyCode: 'surgery' },
        },
      });
      expect(res.statusCode, res.body).toBe(201);
    }
    // A fourth patient whose guardian has no WhatsApp: skipped, never blocked.
    await call(t, owner, {
      method: 'POST',
      url: '/v1/patients',
      payload: {
        organizationId: orgId,
        givenNames: 'Pedro',
        fatherFamily: 'Flores',
        birthDate: '2025-06-01',
        sex: 'male',
        country: 'BO',
        contacts: [
          {
            relationshipCode: 'FTH',
            name: 'Luis Flores',
            phone: '+59170000014',
            whatsapp: false,
            isLegalGuardian: true,
          },
        ],
        nextStep: { what: 'Screening', specialtyCode: 'surgery' },
      },
    });

    const sender = await call(t, owner, {
      method: 'POST',
      url: '/v1/wa/senders',
      payload: {
        organizationId: orgId,
        phone: '+59170099999',
        label: 'Rotary',
        rateMessages: 2,
        rateSeconds: 60,
        jitterMinS: 0,
        jitterMaxS: 0,
      },
    });
    expect(sender.statusCode, sender.body).toBe(201);
    senderId = (sender.json() as { id: string }).id;
    const template = await call(t, owner, {
      method: 'POST',
      url: '/v1/wa/templates',
      payload: {
        organizationId: orgId,
        name: 'Screening reminder',
        locale: 'es',
        variants: [
          'Hola {guardian}, {patient} tiene evaluación el {date}.',
          'Estimada {guardian}: recordamos la evaluación de {patient} el {date}.',
        ],
      },
    });
    expect(template.statusCode, template.body).toBe(201);
    templateId = (template.json() as { id: string }).id;
  }, 300_000);

  afterAll(async () => {
    setWaDriver(null);
    await t.close();
  });

  const campaign = { filter: { list: 'active' }, values: { date: '11 de enero' } };

  /**
   * Runs every pending send once, now (the paced `runAt` is skipped, the rate limit is not): a
   * job the bucket refuses re-schedules itself and stays pending.
   */
  async function runPendingSendsOnce(): Promise<void> {
    for (const job of t.queue.pending().filter((j) => j.name === 'whatsapp.send')) {
      await t.queue.cancel(job.id);
      await t.queue.enqueue(job.queue, {
        name: job.name,
        tenantId: job.tenantId,
        payload: job.payload,
      });
    }
  }

  it('refuses unknown template variables', async () => {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/wa/templates',
      payload: { organizationId: orgId, name: 'Bad', locale: 'es', variants: ['Hola {nombre}'] },
    });
    expect(res.statusCode).toBe(422);
  });

  it('previews recipients, skips and the opt-out line', async () => {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/wa/campaigns/preview',
      payload: { organizationId: orgId, senderId, templateId, ...campaign },
    });
    expect(res.statusCode, res.body).toBe(200);
    const preview = res.json() as {
      recipients: number;
      skipped: Record<string, number>;
      samples: { body: string }[];
    };
    expect(preview.recipients).toBe(3);
    expect(preview.skipped).toEqual({ no_whatsapp: 1 });
    expect(preview.samples[0]?.body).toMatch(/tiene evaluación el 11 de enero\.\n\nResponda BAJA/);
    expect(preview.samples[1]?.body).toMatch(/^Estimada/);
  });

  it('paces sends per number and honours BAJA', async () => {
    const res = await call(t, owner, {
      method: 'POST',
      url: '/v1/wa/campaigns',
      payload: { organizationId: orgId, senderId, templateId, ...campaign },
    });
    expect(res.statusCode, res.body).toBe(201);
    const campaignId = (res.json() as { id: string }).id;
    await runPendingSendsOnce();
    // 2 messages per 60 s: the third waits for the next window.
    expect(sent).toHaveLength(2);
    expect(
      sent.every((m) => m.body.endsWith('Responda BAJA para no recibir más estos mensajes.')),
    ).toBe(true);
    const pending = t.queue.pending().filter((job) => job.name === 'whatsapp.send');
    expect(pending).toHaveLength(1);

    const waiting = guardians.find((g) => !sent.some((m) => m.phone === g.phone)) as {
      phone: string;
    };
    await t.queue.enqueue('messaging', {
      name: 'whatsapp.inbound',
      tenantId: t.tenantIds.admin as string,
      payload: {
        senderId,
        phone: waiting.phone.replace('+', ''),
        body: '  baja ',
        receivedAt: new Date().toISOString(),
      },
    });
    await runPendingSendsOnce();
    expect(sent).toHaveLength(2);
    const counts = (await call(t, owner, { url: `/v1/wa/campaigns/${campaignId}` })).json() as {
      status: string;
      counts: Record<string, number>;
    };
    expect(counts.counts).toEqual({ sent: 2, skipped: 1 });
    expect(counts.status).toBe('done');

    // The opted-out guardian is skipped by the next campaign's preview too.
    const preview = (
      await call(t, owner, {
        method: 'POST',
        url: '/v1/wa/campaigns/preview',
        payload: { organizationId: orgId, senderId, templateId, ...campaign },
      })
    ).json() as { recipients: number; skipped: Record<string, number> };
    expect(preview.recipients).toBe(2);
    expect(preview.skipped.opted_out).toBe(1);
  });
});
