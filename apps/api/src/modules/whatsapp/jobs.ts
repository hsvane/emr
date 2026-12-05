/**
 * WhatsApp jobs (plan/18). `whatsapp.send` delivers one campaign message: idempotent on the
 * message row (only `queued` rows are sent), re-checks the opt-out, and takes a token from the
 * sender's rate-limit bucket (N messages every X s, product rule) — when the bucket is empty the
 * job re-schedules itself after the window plus jitter instead of sending. `whatsapp.inbound`
 * records a reply and applies "BAJA". Neither logs phone numbers or message bodies.
 */
import { and, eq } from 'drizzle-orm';

import { newId } from '@mjolnir/db';
import {
  emrWaCampaigns,
  emrWaInbound,
  emrWaMessages,
  emrWaSenders,
  patientContacts,
} from '@mjolnir/db/schema/tenant';
import { isOptOut, sendDelayMs } from '@mjolnir/schemas';

import { waDriver, WaDriverUnavailable } from './driver.js';
import { optOut } from './service.js';
import { defineJob } from '../../lib/jobs-registry.js';

export interface WaSendPayload extends Record<string, unknown> {
  messageId: string;
}

export interface WaInboundPayload extends Record<string, unknown> {
  senderId: string;
  phone: string;
  body: string;
  receivedAt: string;
}

export const whatsappSend = defineJob<WaSendPayload>({
  name: 'whatsapp.send',
  queue: 'messaging',
  maxAttempts: 3,
  async handler(ctx, payload, job) {
    const db = ctx.db.write;
    const [message] = await db
      .select()
      .from(emrWaMessages)
      .where(eq(emrWaMessages.id, payload.messageId));
    if (!message || message.status !== 'queued') return;
    const [campaign] = await db
      .select()
      .from(emrWaCampaigns)
      .where(eq(emrWaCampaigns.id, message.campaignId));
    if (!campaign) return;
    const [sender] = await db
      .select()
      .from(emrWaSenders)
      .where(eq(emrWaSenders.id, campaign.senderId));
    if (!sender) return;

    const finish = async (values: Partial<typeof emrWaMessages.$inferInsert>) => {
      await db
        .update(emrWaMessages)
        .set(values)
        .where(and(eq(emrWaMessages.id, message.id), eq(emrWaMessages.status, 'queued')));
      const [left] = await db
        .select({ id: emrWaMessages.id })
        .from(emrWaMessages)
        .where(and(eq(emrWaMessages.campaignId, campaign.id), eq(emrWaMessages.status, 'queued')))
        .limit(1);
      await db
        .update(emrWaCampaigns)
        .set({ status: left ? 'sending' : 'done', updatedAt: new Date() })
        .where(eq(emrWaCampaigns.id, campaign.id));
    };

    if (campaign.status === 'cancelled')
      return finish({ status: 'skipped', skipReason: 'cancelled' });
    if (message.contactId) {
      const [contact] = await db
        .select({ optedOut: patientContacts.whatsappOptedOutAt })
        .from(patientContacts)
        .where(eq(patientContacts.id, message.contactId));
      if (contact?.optedOut) return finish({ status: 'skipped', skipReason: 'opted_out' });
    }

    const bucket = await job.services.stores.rateLimit.hit(
      `wa:${ctx.tenant.id}:${sender.id}`,
      sender.rateSeconds * 1000,
      sender.rateMessages,
    );
    if (!bucket.allowed) {
      const jitter = sendDelayMs({ ...sender, rateMessages: Number.MAX_SAFE_INTEGER });
      await ctx.jobs.enqueue('whatsapp.send', payload, {
        runAt: new Date(bucket.resetAt.getTime() + jitter),
      });
      return;
    }

    try {
      await waDriver().send({
        tenantId: ctx.tenant.id,
        senderId: sender.id,
        phone: message.phone,
        body: message.renderedBody,
      });
    } catch (error) {
      if (error instanceof WaDriverUnavailable)
        return finish({ status: 'failed', error: error.code });
      if (job.attempt >= job.maxAttempts) {
        await finish({
          status: 'failed',
          error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        });
      }
      throw error;
    }
    ctx.log.info({ messageId: message.id, campaignId: campaign.id }, 'whatsapp message sent');
    return finish({ status: 'sent', sentAt: new Date() });
  },
});

export const whatsappInbound = defineJob<WaInboundPayload>({
  name: 'whatsapp.inbound',
  queue: 'messaging',
  maxAttempts: 3,
  async handler(ctx, payload) {
    const [sender] = await ctx.db.write
      .select()
      .from(emrWaSenders)
      .where(eq(emrWaSenders.id, payload.senderId));
    if (!sender) return;
    const receivedAt = new Date(payload.receivedAt);
    await ctx.db.write.insert(emrWaInbound).values({
      id: newId(),
      senderId: sender.id,
      phone: payload.phone,
      body: payload.body.slice(0, 4000),
      receivedAt,
    });
    if (isOptOut(payload.body)) {
      const changed = await optOut(ctx, sender, payload.phone, receivedAt);
      ctx.log.info({ senderId: sender.id, contacts: changed }, 'whatsapp opt-out applied');
    }
  },
});

export default { jobs: [whatsappSend, whatsappInbound], crons: [] };
