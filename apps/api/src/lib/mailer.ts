/**
 * Minimal outbound email (spec §11.6, Stage 3 scope): plain-text messages over the platform
 * `SMTP_*` settings, logged to the tenant's `email_log`. Tenant SMTP, HTML templates and the
 * `email.send` job arrive in Stage 4 behind the same `Mailer` interface.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import type { Logger } from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';
import { newId, type Db } from '@mjolnir/db';
import { emailLog } from '@mjolnir/db/schema/tenant';

import { t } from './i18n.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  /** Template name recorded in `email_log`, e.g. `invitation`. */
  template: string;
  locale: string;
}

export interface Mailer {
  /** Resolves with the provider message id; rejects when delivery fails. */
  send(message: OutgoingEmail): Promise<{ messageId: string | null }>;
  close(): Promise<void>;
}

export function createSmtpMailer(config: MjolnirConfig): Mailer {
  const transporter: Transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
  });
  const from = config.SMTP_FROM_NAME
    ? `"${config.SMTP_FROM_NAME.replace(/"/g, '')}" <${config.SMTP_FROM_EMAIL}>`
    : config.SMTP_FROM_EMAIL;
  return {
    async send(message) {
      const info = (await transporter.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      })) as { messageId?: string };
      return { messageId: info.messageId ?? null };
    },
    async close() {
      transporter.close();
    },
  };
}

export interface CapturedEmail extends OutgoingEmail {
  messageId: string;
}

export interface CapturingMailer extends Mailer {
  readonly sent: CapturedEmail[];
  /** Makes the next sends fail, to exercise the `failed` path of `email_log`. */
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

export interface TemplatedEmail {
  to: string;
  /** Key under `auth.email.<template>` in the `auth` namespace. */
  template: 'invitation' | 'password_reset' | 'otp';
  locale: string;
  params: Record<string, string | number>;
}

/**
 * Renders a plain-text template from the `auth` catalog, sends it and records the outcome in
 * `email_log` (spec §11.6). Delivery errors are logged and recorded, never thrown: the auth
 * flows that send email must not reveal whether an address exists.
 */
export async function sendTemplatedEmail(
  deps: { mailer: Mailer; db: Db; log: Logger },
  email: TemplatedEmail,
): Promise<'sent' | 'failed'> {
  const subject = t(email.locale, 'auth', `email.${email.template}.subject`, email.params);
  const text = t(email.locale, 'auth', `email.${email.template}.text`, email.params);
  const id = newId();
  const message: OutgoingEmail = {
    to: email.to,
    subject,
    text,
    template: email.template,
    locale: email.locale,
  };
  try {
    const { messageId } = await deps.mailer.send(message);
    await deps.db.insert(emailLog).values({
      id,
      to: email.to,
      subject,
      template: email.template,
      locale: email.locale,
      status: 'sent',
      providerMessageId: messageId,
      error: null,
      sentAt: new Date(),
    });
    return 'sent';
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    deps.log.error({ err, template: email.template }, 'email delivery failed');
    await deps.db.insert(emailLog).values({
      id,
      to: email.to,
      subject,
      template: email.template,
      locale: email.locale,
      status: 'failed',
      providerMessageId: null,
      error: reason.slice(0, 2000),
      sentAt: null,
    });
    return 'failed';
  }
}
