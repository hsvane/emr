/**
 * WhatsApp group messages (plan/18, product SPEC §17–18): senders with their rate limit,
 * templates with rotating variants, and campaigns built from the same filters as the patient
 * smart lists. Each message is its own job (`whatsapp.send`), paced per sender; opted-out
 * contacts are skipped and every message ends with the opt-out line in the template's locale.
 */
import { and, asc, count, desc, eq, inArray, isNull, like } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';

import { newId, type Db } from '@mjolnir/db';
import {
  emrWaCampaigns,
  emrWaInbound,
  emrWaMessages,
  emrWaSenders,
  emrWaTemplateVariants,
  emrWaTemplates,
  patientContacts,
  patients,
} from '@mjolnir/db/schema/tenant';
import {
  AGE_GROUPS,
  CANDIDACY_STATUSES,
  pickVariant,
  renderTemplate,
  sendDelayMs,
  unknownTemplateVariables,
  type AgeGroup,
  type Campaign,
  type CampaignBody,
  type CampaignPreview,
  type CandidacyStatus,
  type UpdateWaSenderBody,
  type WaSender,
  type WaSenderBody,
  type WaTemplate,
  type WaTemplateBody,
} from '@mjolnir/schemas';

import type { RequestContext } from '../../lib/context.js';
import { t } from '../../lib/i18n.js';
import { assertOrgInScope, narrowScope, orgScope, scopeFilter } from '../../lib/org-scope.js';
import { AppError } from '../../lib/problem.js';
import { iso } from '../../lib/schemas.js';
import { actorId, today } from '../patients/access.js';
import { displayName, listPatientRows, type ListFilter } from '../patients/repository.js';
import { fieldError } from '../patients/service.js';

/** Defaults until the client confirms its numbers (product SPEC §18). */
const SENDER_DEFAULTS = { rateMessages: 1, rateSeconds: 20, jitterMinS: 5, jitterMaxS: 25 };
/** Hard cap of recipients per campaign: a smart list, not a mailing list. */
const MAX_RECIPIENTS = 2000;

export const digitsOf = (phone: string): string => phone.replace(/\D/g, '');

type SenderRow = typeof emrWaSenders.$inferSelect;
type TemplateRow = typeof emrWaTemplates.$inferSelect;
type CampaignRow = typeof emrWaCampaigns.$inferSelect;

function toSender(row: SenderRow): WaSender {
  return {
    id: row.id,
    organizationId: row.organizationId,
    phone: row.phone,
    label: row.label,
    status: row.status,
    rateMessages: row.rateMessages,
    rateSeconds: row.rateSeconds,
    jitterMinS: row.jitterMinS,
    jitterMaxS: row.jitterMaxS,
    lastSeenAt: row.lastSeenAt ? iso(row.lastSeenAt) : null,
  };
}

async function senderInScope(
  ctx: RequestContext,
  id: string,
  db: Db = ctx.db.read,
): Promise<SenderRow> {
  const [row] = await db.select().from(emrWaSenders).where(eq(emrWaSenders.id, id)).limit(1);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  await assertOrgInScope(ctx, row.organizationId);
  return row;
}

// --- senders --------------------------------------------------------------------------------

export async function listSenders(
  request: FastifyRequest,
  organizationId?: string,
): Promise<WaSender[]> {
  const ctx = request.ctx;
  const scope = narrowScope(await orgScope(ctx), organizationId);
  const rows = await ctx.db.read
    .select()
    .from(emrWaSenders)
    .where(scopeFilter(emrWaSenders.organizationId, scope))
    .orderBy(asc(emrWaSenders.label));
  return rows.map(toSender);
}

function checkJitter(
  body: { jitterMinS?: number | undefined; jitterMaxS?: number | undefined },
  before?: SenderRow,
) {
  const low = body.jitterMinS ?? before?.jitterMinS ?? SENDER_DEFAULTS.jitterMinS;
  const high = body.jitterMaxS ?? before?.jitterMaxS ?? SENDER_DEFAULTS.jitterMaxS;
  if (high < low) throw fieldError('/body/jitterMaxS', 'invalid');
}

export async function createSender(request: FastifyRequest, body: WaSenderBody): Promise<WaSender> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  checkJitter(body);
  const [dup] = await ctx.db.write
    .select({ id: emrWaSenders.id })
    .from(emrWaSenders)
    .where(eq(emrWaSenders.phone, body.phone));
  if (dup)
    throw new AppError({ status: 409, code: 'conflict', detail: 'phone already registered' });
  const now = new Date();
  const row: SenderRow = {
    id: newId(),
    organizationId: body.organizationId,
    phone: body.phone,
    label: body.label,
    status: 'unlinked',
    authState: null,
    rateMessages: body.rateMessages ?? SENDER_DEFAULTS.rateMessages,
    rateSeconds: body.rateSeconds ?? SENDER_DEFAULTS.rateSeconds,
    jitterMinS: body.jitterMinS ?? SENDER_DEFAULTS.jitterMinS,
    jitterMaxS: body.jitterMaxS ?? SENDER_DEFAULTS.jitterMaxS,
    lastSeenAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(emrWaSenders).values(row);
    await ctx.audit({
      action: 'whatsapp.sender_create',
      entityType: 'wa_sender',
      entityId: row.id,
      after: toSender(row),
    });
  });
  return toSender(row);
}

export async function updateSender(
  request: FastifyRequest,
  id: string,
  body: UpdateWaSenderBody,
): Promise<WaSender> {
  const ctx = request.ctx;
  const before = await senderInScope(ctx, id, ctx.db.write);
  checkJitter(body, before);
  const patch = Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined),
  ) as Partial<SenderRow>;
  const after: SenderRow = { ...before, ...patch, updatedAt: new Date() };
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(emrWaSenders)
      .set({ ...patch, updatedAt: after.updatedAt })
      .where(eq(emrWaSenders.id, id));
    await ctx.audit({
      action: 'whatsapp.sender_update',
      entityType: 'wa_sender',
      entityId: id,
      before: toSender(before),
      after: toSender(after),
    });
  });
  return toSender(after);
}

// --- templates ------------------------------------------------------------------------------

async function templateDtos(db: Db, rows: TemplateRow[]): Promise<WaTemplate[]> {
  const ids = rows.map((row) => row.id);
  const variants = ids.length
    ? await db
        .select()
        .from(emrWaTemplateVariants)
        .where(inArray(emrWaTemplateVariants.templateId, ids))
        .orderBy(asc(emrWaTemplateVariants.sort))
    : [];
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    locale: row.locale,
    variants: variants
      .filter((v) => v.templateId === row.id)
      .map((v) => ({ id: v.id, body: v.body })),
  }));
}

async function templateInScope(
  ctx: RequestContext,
  id: string,
  db: Db = ctx.db.read,
): Promise<TemplateRow> {
  const [row] = await db.select().from(emrWaTemplates).where(eq(emrWaTemplates.id, id)).limit(1);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  await assertOrgInScope(ctx, row.organizationId);
  return row;
}

function checkVariants(variants: string[]): void {
  for (const [index, body] of variants.entries()) {
    const unknown = unknownTemplateVariables(body);
    if (unknown.length > 0)
      throw fieldError(`/body/variants/${index}`, 'unknown_variable', unknown.join(', '));
  }
}

export async function listTemplates(
  request: FastifyRequest,
  organizationId?: string,
): Promise<WaTemplate[]> {
  const ctx = request.ctx;
  const scope = narrowScope(await orgScope(ctx), organizationId);
  const rows = await ctx.db.read
    .select()
    .from(emrWaTemplates)
    .where(scopeFilter(emrWaTemplates.organizationId, scope))
    .orderBy(asc(emrWaTemplates.name));
  return templateDtos(ctx.db.read, rows);
}

async function writeVariants(tx: Db, templateId: string, variants: string[]): Promise<void> {
  await tx.delete(emrWaTemplateVariants).where(eq(emrWaTemplateVariants.templateId, templateId));
  await tx
    .insert(emrWaTemplateVariants)
    .values(variants.map((body, sort) => ({ id: newId(), templateId, body, sort })));
}

export async function createTemplate(
  request: FastifyRequest,
  body: WaTemplateBody,
): Promise<WaTemplate> {
  const ctx = request.ctx;
  await assertOrgInScope(ctx, body.organizationId);
  checkVariants(body.variants);
  const now = new Date();
  const row: TemplateRow = {
    id: newId(),
    organizationId: body.organizationId,
    name: body.name,
    locale: body.locale,
    createdAt: now,
    updatedAt: now,
  };
  await ctx.db.transaction(async (tx) => {
    await tx.insert(emrWaTemplates).values(row);
    await writeVariants(tx, row.id, body.variants);
    await ctx.audit({
      action: 'whatsapp.template_create',
      entityType: 'wa_template',
      entityId: row.id,
      after: { ...row, variants: body.variants },
    });
  });
  const [dto] = await templateDtos(ctx.db.write, [row]);
  return dto as WaTemplate;
}

export async function updateTemplate(
  request: FastifyRequest,
  id: string,
  body: Partial<Omit<WaTemplateBody, 'organizationId'>>,
): Promise<WaTemplate> {
  const ctx = request.ctx;
  const before = await templateInScope(ctx, id, ctx.db.write);
  if (body.variants) checkVariants(body.variants);
  const after: TemplateRow = {
    ...before,
    ...(body.name ? { name: body.name } : {}),
    ...(body.locale ? { locale: body.locale } : {}),
    updatedAt: new Date(),
  };
  const [beforeDto] = await templateDtos(ctx.db.write, [before]);
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(emrWaTemplates)
      .set({ name: after.name, locale: after.locale, updatedAt: after.updatedAt })
      .where(eq(emrWaTemplates.id, id));
    if (body.variants) await writeVariants(tx, id, body.variants);
    await ctx.audit({
      action: 'whatsapp.template_update',
      entityType: 'wa_template',
      entityId: id,
      before: beforeDto,
      after: { ...after, variants: body.variants },
    });
  });
  const [dto] = await templateDtos(ctx.db.write, [after]);
  return dto as WaTemplate;
}

// --- campaigns ------------------------------------------------------------------------------

interface Recipient {
  patientId: string;
  contactId: string;
  phone: string;
  patientName: string;
  guardianName: string;
}

interface Resolved {
  recipients: Recipient[];
  skipped: Record<string, number>;
}

/** The campaign filter, restricted to the keys of `GET /v1/patients`. */
function listFilter(filter: Record<string, unknown>): Omit<ListFilter, 'scope'> {
  const text = (key: string) =>
    typeof filter[key] === 'string' ? (filter[key] as string) : undefined;
  const out: Omit<ListFilter, 'scope'> = { on: today() };
  const list = text('list');
  const q = text('q');
  const specialty = text('specialty');
  const ageGroup = text('ageGroup');
  const status = text('status');
  const roundId = text('roundId');
  if (list) out.list = list;
  if (q) out.q = q;
  if (specialty) out.specialty = specialty;
  if (ageGroup && (AGE_GROUPS as readonly string[]).includes(ageGroup))
    out.ageGroup = ageGroup as AgeGroup;
  if (status && (CANDIDACY_STATUSES as readonly string[]).includes(status))
    out.status = status as CandidacyStatus;
  if (roundId) out.roundId = roundId;
  return out;
}

async function resolveRecipients(
  ctx: RequestContext,
  body: CampaignBody,
  sender: SenderRow,
): Promise<Resolved> {
  const db = ctx.db.read;
  const scope = narrowScope(await orgScope(ctx), body.organizationId);
  const page = await listPatientRows(
    db,
    { scope: scopeFilter(patients.organizationId, scope), ...listFilter(body.filter) },
    { offset: 0, limit: MAX_RECIPIENTS },
  );
  const patientIds = page.rows.map((row) => row.id);
  const contacts = patientIds.length
    ? await db
        .select()
        .from(patientContacts)
        .where(inArray(patientContacts.patientId, patientIds))
        .orderBy(desc(patientContacts.isLegalGuardian), asc(patientContacts.name))
    : [];
  let replied: Set<string> | null = null;
  if (body.onlyRepliedBefore) {
    const rows = await db
      .select({ phone: emrWaInbound.phone })
      .from(emrWaInbound)
      .where(eq(emrWaInbound.senderId, sender.id));
    replied = new Set(rows.map((row) => digitsOf(row.phone)));
  }
  const audience = body.audience ?? 'guardians';
  const skipped: Record<string, number> = {};
  const skip = (reason: string) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
  };
  const seen = new Set<string>();
  const recipients: Recipient[] = [];
  for (const patient of page.rows) {
    const eligible = contacts.filter(
      (c) =>
        c.patientId === patient.id &&
        c.whatsapp &&
        Boolean(c.phone) &&
        (audience === 'all_contacts' || c.isLegalGuardian),
    );
    if (eligible.length === 0) {
      skip('no_whatsapp');
      continue;
    }
    for (const contact of audience === 'guardians' ? eligible.slice(0, 1) : eligible) {
      const phone = contact.phone as string;
      const digits = digitsOf(phone);
      if (contact.whatsappOptedOutAt) skip('opted_out');
      else if (seen.has(digits)) skip('duplicate');
      else if (replied && !replied.has(digits)) skip('not_replied');
      else {
        seen.add(digits);
        recipients.push({
          patientId: patient.id,
          contactId: contact.id,
          phone,
          patientName: displayName(patient),
          guardianName: contact.name,
        });
      }
    }
  }
  return { recipients, skipped };
}

function render(
  template: { locale: string },
  variant: string,
  recipient: Recipient,
  values: CampaignBody['values'],
): string {
  const text = renderTemplate(variant, {
    patient: recipient.patientName,
    guardian: recipient.guardianName,
    ...(values.date ? { date: values.date } : {}),
    ...(values.time ? { time: values.time } : {}),
    ...(values.hospital ? { hospital: values.hospital } : {}),
  });
  return `${text}\n\n${t(template.locale, 'whatsapp', 'opt_out_footer')}`;
}

async function campaignInputs(ctx: RequestContext, body: CampaignBody) {
  await assertOrgInScope(ctx, body.organizationId);
  const sender = await senderInScope(ctx, body.senderId);
  const template = await templateInScope(ctx, body.templateId);
  if (sender.organizationId !== body.organizationId) throw fieldError('/body/senderId', 'invalid');
  if (template.organizationId !== body.organizationId)
    throw fieldError('/body/templateId', 'invalid');
  const [dto] = await templateDtos(ctx.db.read, [template]);
  const variants = dto?.variants ?? [];
  if (variants.length === 0) throw fieldError('/body/templateId', 'invalid');
  return { sender, template, variants, resolved: await resolveRecipients(ctx, body, sender) };
}

/** Average spacing per message: the rate limit plus mean jitter. */
function estimatedMinutes(sender: SenderRow, recipients: number): number {
  const perMessage = sendDelayMs(sender, () => 0.5);
  return Math.ceil((perMessage * recipients) / 60_000);
}

export async function preview(
  request: FastifyRequest,
  body: CampaignBody,
): Promise<CampaignPreview> {
  const ctx = request.ctx;
  const { sender, template, variants, resolved } = await campaignInputs(ctx, body);
  return {
    recipients: resolved.recipients.length,
    skipped: resolved.skipped,
    samples: resolved.recipients.slice(0, 3).map((recipient, index) => ({
      phone: recipient.phone,
      body: render(template, pickVariant(variants, index).body, recipient, body.values),
    })),
    estimatedMinutes: estimatedMinutes(sender, resolved.recipients.length),
  };
}

async function campaignDto(db: Db, row: CampaignRow): Promise<Campaign> {
  const counts = await db
    .select({ status: emrWaMessages.status, n: count() })
    .from(emrWaMessages)
    .where(eq(emrWaMessages.campaignId, row.id))
    .groupBy(emrWaMessages.status);
  return {
    id: row.id,
    organizationId: row.organizationId,
    senderId: row.senderId,
    templateId: row.templateId,
    status: row.status,
    counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
    createdAt: iso(row.createdAt),
  };
}

/**
 * Creates the campaign and one message row per recipient (skips included, with their reason),
 * then enqueues one paced `whatsapp.send` job per queued message: message n runs no earlier than
 * the sum of the first n sender delays. The job re-checks the rate limit before sending.
 */
export async function createCampaign(
  request: FastifyRequest,
  body: CampaignBody,
): Promise<Campaign> {
  const ctx = request.ctx;
  const { sender, template, variants, resolved } = await campaignInputs(ctx, body);
  if (resolved.recipients.length === 0) throw new AppError({ status: 422, code: 'no_recipients' });
  const now = new Date();
  const campaign: CampaignRow = {
    id: newId(),
    organizationId: body.organizationId,
    senderId: sender.id,
    templateId: template.id,
    createdBy: actorId(ctx),
    source: {
      filter: body.filter,
      values: body.values,
      audience: body.audience ?? 'guardians',
      skipped: resolved.skipped,
    },
    onlyRepliedBefore: body.onlyRepliedBefore ?? false,
    status: 'queued',
    createdAt: now,
    updatedAt: now,
  };
  const messages = resolved.recipients.map((recipient, index) => {
    const variant = pickVariant(variants, index);
    return {
      id: newId(),
      campaignId: campaign.id,
      patientId: recipient.patientId,
      contactId: recipient.contactId,
      phone: recipient.phone,
      variantId: variant.id,
      renderedBody: render(template, variant.body, recipient, body.values),
      status: 'queued' as const,
      skipReason: null,
      sentAt: null,
      error: null,
      createdAt: now,
    };
  });
  await ctx.db.transaction(async (tx) => {
    await tx.insert(emrWaCampaigns).values(campaign);
    for (let i = 0; i < messages.length; i += 200)
      await tx.insert(emrWaMessages).values(messages.slice(i, i + 200));
    await ctx.audit({
      action: 'whatsapp.campaign_create',
      entityType: 'wa_campaign',
      entityId: campaign.id,
      after: {
        senderId: sender.id,
        templateId: template.id,
        filter: body.filter,
        recipients: messages.length,
        skipped: resolved.skipped,
      },
    });
  });
  let offset = 0;
  for (const [index, message] of messages.entries()) {
    if (index > 0) offset += sendDelayMs(sender);
    await ctx.jobs.enqueue(
      'whatsapp.send',
      { messageId: message.id },
      { runAt: new Date(now.getTime() + offset), singletonKey: `wa:${message.id}` },
    );
  }
  const [fresh] = await ctx.db.write
    .select()
    .from(emrWaCampaigns)
    .where(eq(emrWaCampaigns.id, campaign.id));
  return campaignDto(ctx.db.write, fresh ?? campaign);
}

export async function listCampaigns(
  request: FastifyRequest,
  organizationId?: string,
): Promise<Campaign[]> {
  const ctx = request.ctx;
  const scope = narrowScope(await orgScope(ctx), organizationId);
  const rows = await ctx.db.read
    .select()
    .from(emrWaCampaigns)
    .where(scopeFilter(emrWaCampaigns.organizationId, scope))
    .orderBy(desc(emrWaCampaigns.createdAt))
    .limit(100);
  return Promise.all(rows.map((row) => campaignDto(ctx.db.read, row)));
}

export async function getCampaign(request: FastifyRequest, id: string): Promise<Campaign> {
  const ctx = request.ctx;
  const [row] = await ctx.db.read
    .select()
    .from(emrWaCampaigns)
    .where(eq(emrWaCampaigns.id, id))
    .limit(1);
  if (!row) throw new AppError({ status: 404, code: 'not_found' });
  await assertOrgInScope(ctx, row.organizationId);
  return campaignDto(ctx.db.read, row);
}

// --- opt-out --------------------------------------------------------------------------------

/**
 * Marks every contact of the sender's organization with this number as opted out (product rule
 * "BAJA"). Matching is on digits so `+591 700-00001` and `59170000001` are the same number.
 * Returns how many contacts changed.
 */
export async function optOut(
  ctx: RequestContext,
  sender: SenderRow,
  phone: string,
  at: Date,
): Promise<number> {
  const digits = digitsOf(phone);
  if (digits.length < 6) return 0;
  const candidates = await ctx.db.write
    .select({ id: patientContacts.id, phone: patientContacts.phone })
    .from(patientContacts)
    .innerJoin(patients, eq(patients.id, patientContacts.patientId))
    .where(
      and(
        eq(patients.organizationId, sender.organizationId),
        isNull(patientContacts.whatsappOptedOutAt),
        // Narrow on the subscriber digits; the exact match on all digits is done below.
        like(patientContacts.phone, `%${digits.slice(-4)}%`),
      ),
    );
  const ids = candidates.filter((c) => c.phone && digitsOf(c.phone) === digits).map((c) => c.id);
  if (ids.length === 0) return 0;
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(patientContacts)
      .set({ whatsappOptedOutAt: at })
      .where(inArray(patientContacts.id, ids));
    await ctx.audit({
      action: 'whatsapp.opt_out',
      entityType: 'wa_sender',
      entityId: sender.id,
      after: { contacts: ids },
    });
  });
  return ids.length;
}
