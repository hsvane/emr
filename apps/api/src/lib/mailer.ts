/**
 * Outbound email (spec §11.6). `sendEmail()` renders a template from `@mjolnir/email-templates`,
 * picks the transport for the tenant and records the outcome in the tenant's `email_log`.
 *
 * Transport selection: the tenant's own SMTP when it is configured and verified (a test email
 * succeeded and stored `email.smtp.verified_at`); otherwise the platform SMTP when both the
 * tenant (`email.fallback_to_platform`) and the operator (`SMTP_TENANT_FALLBACK_TO_PLATFORM`)
 * allow it; otherwise `email_not_configured`. Platform (system tenant) emails always use the
 * platform SMTP.
 */
import nodemailer, { type Transporter } from 'nodemailer';

import type { MjolnirConfig } from '@mjolnir/config';
import { newId } from '@mjolnir/db';
import { emailLog } from '@mjolnir/db/schema/tenant';
import { renderEmail, type EmailParams, type EmailTemplate } from '@mjolnir/email-templates';

import type { RequestContext } from './context.js';
import { AppError } from './problem.js';

export interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  user?: string | undefined;
  password?: string | undefined;
  fromEmail: string;
  fromName?: string | undefined;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string | undefined;
  /** Template name recorded in `email_log`, e.g. `invitation`. */
  template: string;
  locale: string;
}

export interface Mailer {
  /** Resolves with the provider message id; rejects when delivery fails. */
  send(message: OutgoingEmail): Promise<{ messageId: string | null }>;
  close(): Promise<void>;
}

/** The transports the process can use; `create()` builds one over a tenant's SMTP settings. */
export interface MailerFactory {
  /** Platform SMTP from `SMTP_*`, or `null` when `SMTP_HOST` is empty. */
  readonly platform: Mailer | null;
  create(options: SmtpOptions): Mailer;
  close(): Promise<void>;
}

export function formatFrom(options: Pick<SmtpOptions, 'fromEmail' | 'fromName'>): string {
  return options.fromName
    ? `"${options.fromName.replace(/"/g, '')}" <${options.fromEmail}>`
    : options.fromEmail;
}

export function createSmtpMailer(options: SmtpOptions): Mailer {
  const transporter: Transporter = nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: options.user ? { user: options.user, pass: options.password ?? '' } : undefined,
  });
  const from = formatFrom(options);
  return {
    async send(message) {
      const info = (await transporter.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      })) as { messageId?: string };
      return { messageId: info.messageId ?? null };
    },
    async close() {
      transporter.close();
    },
  };
}

export function platformSmtpOptions(config: MjolnirConfig): SmtpOptions | null {
  if (!config.SMTP_HOST) return null;
  return {
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    user: config.SMTP_USER || undefined,
    password: config.SMTP_PASSWORD || undefined,
    fromEmail: config.SMTP_FROM_EMAIL,
    fromName: config.SMTP_FROM_NAME || undefined,
  };
}

/**
 * The platform SMTP is a platform setting (spec §5.3): the shared transport is rebuilt when its
 * options change, so an edit in the panel applies to the next email without a restart.
 */
export function createSmtpMailerFactory(config: MjolnirConfig): MailerFactory {
  let signature = '';
  let platform: Mailer | null = null;
  const current = (): Mailer | null => {
    const options = platformSmtpOptions(config);
    const next = JSON.stringify(options);
    if (next !== signature) {
      const previous = platform;
      signature = next;
      platform = options ? createSmtpMailer(options) : null;
      void previous?.close();
    }
    return platform;
  };
  return {
    get platform() {
      return current();
    },
    create: createSmtpMailer,
    async close() {
      await platform?.close();
    },
  };
}

export interface CapturedEmail extends OutgoingEmail {
  messageId: string;
}

export interface CapturingMailer extends Mailer {
  readonly sent: CapturedEmail[];
  /** Makes the next send fail, to exercise the `failed` path of `email_log`. */
  failNext(error: Error | null): void;
}

/** Test double: keeps every message in memory. */
export function createCapturingMailer(): CapturingMailer {
  const sent: CapturedEmail[] = [];
  let failure: Error | null = null;
  return {
    sent,
    failNext(error) {
      failure = error;
    },
    async send(message) {
      if (failure) {
        const error = failure;
        failure = null;
        throw error;
      }
      const messageId = `<${newId()}@test>`;
      sent.push({ ...message, messageId });
      return { messageId };
    },
    async close() {},
  };
}

export interface CapturingMailerFactory extends MailerFactory {
  /** Mutable so a test can set it to `null` and simulate an empty `SMTP_HOST`. */
  platform: CapturingMailer | null;
  /** The platform mailer whatever `platform` currently is. */
  readonly platformMailer: CapturingMailer;
  /** Receives every message sent over a tenant's own SMTP settings. */
  readonly tenant: CapturingMailer;
  /** The SMTP options each tenant mailer was created with, in order. */
  readonly created: SmtpOptions[];
}

export function createCapturingMailerFactory(): CapturingMailerFactory {
  const platformMailer = createCapturingMailer();
  const tenant = createCapturingMailer();
  const created: SmtpOptions[] = [];
  return {
    platform: platformMailer,
    platformMailer,
    tenant,
    created,
    create(options) {
      created.push(options);
      return { send: tenant.send, close: async () => {} };
    },
    async close() {},
  };
}

export type MailerSource = 'tenant' | 'platform';

export interface SelectedMailer {
  mailer: Mailer;
  source: MailerSource;
  /** Closes a per-send tenant transport; a no-op for the shared platform mailer. */
  release(): Promise<void>;
}

/** The tenant's SMTP settings as stored, or `null` when host or sender are missing. */
export async function tenantSmtpOptions(ctx: RequestContext): Promise<SmtpOptions | null> {
  const s = ctx.settings;
  const [host, port, secure, user, password, fromEmail, fromName] = await Promise.all([
    s.get<string>('email.smtp.host'),
    s.get<number>('email.smtp.port'),
    s.get<boolean>('email.smtp.secure'),
    s.get<string>('email.smtp.user'),
    s.get<string | null>('email.smtp.password'),
    s.get<string>('email.smtp.from_email'),
    s.get<string>('email.smtp.from_name'),
  ]);
  if (!host || !fromEmail) return null;
  return {
    host,
    port,
    secure,
    user: user || undefined,
    password: password ?? undefined,
    fromEmail,
    fromName: fromName || undefined,
  };
}

export interface SelectOptions {
  /**
   * `tenant` uses the tenant SMTP even when unverified (the test email); no fallback.
   * `platform` uses the platform SMTP regardless of the tenant settings (the owner invitation of
   * a tenant being provisioned, spec §6.5 step 6).
   */
  force?: 'tenant' | 'platform';
}

/** Picks the transport per spec §11.6; throws 409 `email_not_configured` when there is none. */
export async function selectMailer(
  deps: { mailers: MailerFactory; config: MjolnirConfig },
  ctx: RequestContext,
  options: SelectOptions = {},
): Promise<SelectedMailer> {
  const notConfigured = () => new AppError({ status: 409, code: 'email_not_configured' });
  const platform = (): SelectedMailer => {
    const mailer = deps.mailers.platform;
    if (!mailer) throw notConfigured();
    return { mailer, source: 'platform', release: async () => {} };
  };
  if (options.force === 'platform') return platform();
  if (ctx.tenant.isSystem && options.force !== 'tenant') return platform();

  const smtp = await tenantSmtpOptions(ctx);
  const verifiedAt = await ctx.settings.get<string | null>('email.smtp.verified_at');
  if (smtp && (options.force === 'tenant' || verifiedAt !== null)) {
    const mailer = deps.mailers.create(smtp);
    return { mailer, source: 'tenant', release: () => mailer.close() };
  }
  if (options.force === 'tenant') throw notConfigured();
  const fallback = await ctx.settings.get<boolean>('email.fallback_to_platform');
  if (fallback && deps.config.SMTP_TENANT_FALLBACK_TO_PLATFORM) return platform();
  throw notConfigured();
}

export interface TemplatedEmail {
  to: string;
  template: EmailTemplate;
  locale: string;
  params?: EmailParams;
  force?: 'tenant' | 'platform';
}

export interface EmailOutcome {
  /** The `email_log` row id. */
  id: string;
  status: 'sent' | 'failed';
  source: MailerSource | null;
  providerMessageId: string | null;
  /** Provider error message (never a message body), also stored in `email_log.error`. */
  error: string | null;
}

/**
 * Renders, sends and records `email` in the tenant's `email_log` (spec §11.6). Delivery errors
 * are logged and recorded, never thrown: the auth flows that send email must not reveal whether
 * an address exists, and a broken SMTP must not break a request.
 */
export async function sendEmail(
  deps: { mailers: MailerFactory; config: MjolnirConfig },
  ctx: RequestContext,
  email: TemplatedEmail,
): Promise<EmailOutcome> {
  const appName = (await ctx.settings.get<string>('general.name')) || deps.config.APP_NAME;
  const rendered = renderEmail(email.template, {
    locale: email.locale,
    params: email.params ?? {},
    branding: { appName },
  });
  const id = newId();
  const message: OutgoingEmail = {
    to: email.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    template: email.template,
    locale: email.locale,
  };
  let source: MailerSource | null = null;
  try {
    const selected = await selectMailer(deps, ctx, email.force ? { force: email.force } : {});
    source = selected.source;
    let messageId: string | null;
    try {
      ({ messageId } = await selected.mailer.send(message));
    } finally {
      await selected.release();
    }
    await ctx.db.write.insert(emailLog).values({
      id,
      to: email.to,
      subject: rendered.subject,
      template: email.template,
      locale: email.locale,
      status: 'sent',
      providerMessageId: messageId,
      error: null,
      sentAt: new Date(),
    });
    return { id, status: 'sent', source, providerMessageId: messageId, error: null };
  } catch (err) {
    const reason = (err instanceof AppError ? err.code : null) ?? errorMessage(err);
    ctx.log.error({ err, template: email.template, source }, 'email delivery failed');
    await ctx.db.write.insert(emailLog).values({
      id,
      to: email.to,
      subject: rendered.subject,
      template: email.template,
      locale: email.locale,
      status: 'failed',
      providerMessageId: null,
      error: reason.slice(0, 2000),
      sentAt: null,
    });
    return { id, status: 'failed', source, providerMessageId: null, error: reason.slice(0, 2000) };
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
