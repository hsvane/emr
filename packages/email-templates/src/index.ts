/**
 * Transactional email templates (spec §11.6, §15.3). Every template is a set of messages in the
 * `emails` catalog (`subject`, `heading`, `body`, optional `cta`) rendered into one shared HTML
 * layout and a plain-text alternative. Parameters are `{name}` placeholders; in HTML they are
 * escaped, so user-controlled values (names, links) can never inject markup.
 *
 * The catalogs are bundled statically like the API does: the package runs in the API and the
 * worker only, never in the browser.
 */
import { DEFAULT_LOCALE, flattenCatalog, type Catalog } from '@mjolnir/i18n';
import en from '@mjolnir/i18n/messages/en/emails.json' with { type: 'json' };
import es from '@mjolnir/i18n/messages/es/emails.json' with { type: 'json' };

export const EMAIL_TEMPLATES = [
  'invitation',
  'password_reset',
  'otp',
  'test',
  'tenant_owner_invitation',
  'channel_reauth',
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export type EmailParams = Record<string, string | number>;

/** Tenant branding applied to the layout (`general.name` today; brand settings later). */
export interface EmailBranding {
  appName: string;
  /** Absolute URL of a logo shown above the heading; omitted when the tenant has none. */
  logoUrl?: string | undefined;
  /** Hex color of the call-to-action button and the app name. */
  accentColor?: string | undefined;
  /** Extra footer line, e.g. a postal address; the layout adds the app name itself. */
  footer?: string | undefined;
}

export interface RenderOptions {
  locale: string;
  params?: EmailParams;
  branding: EmailBranding;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const catalogs: Record<string, Record<string, string>> = {
  en: flattenCatalog(en as Catalog),
  es: flattenCatalog(es as Catalog),
};

function lookup(locale: string, key: string): string | undefined {
  const exact = catalogs[locale]?.[key];
  if (exact !== undefined) return exact;
  const language = locale.split('-')[0] ?? locale;
  return catalogs[language]?.[key] ?? catalogs[DEFAULT_LOCALE]?.[key];
}

/**
 * A single message of the `emails` catalog (e.g. `channel_reauth.reason_expired`), for callers
 * that need to build a param (such as `{reason}`) out of localized text before calling
 * `renderEmail`. Falls back to `en`, then to the key itself, like `renderEmail` does.
 */
export function emailMessage(locale: string, key: string): string {
  return lookup(locale, key) ?? key;
}

export function isEmailTemplate(value: string): value is EmailTemplate {
  return (EMAIL_TEMPLATES as readonly string[]).includes(value);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


function interpolate(message: string, params: EmailParams): string {
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Only `http(s)` links reach an `href` or `src`; anything else would be a phishing vector. */
function safeUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function safeColor(value: string | undefined): string {
  return value && /^#[0-9a-f]{3,8}$/i.test(value) ? value : '#111827';
}

const P = 'margin:0 0 16px;font-size:16px;line-height:24px;color:#111827';
const MUTED = 'margin:0 0 16px;font-size:13px;line-height:20px;color:#6b7280';

/** Renders `template` in `locale`; missing messages fall back to `en`, then to the key itself. */
export function renderEmail(template: EmailTemplate, options: RenderOptions): RenderedEmail {
  const { locale, branding } = options;
  const params: EmailParams = { app: branding.appName, ...options.params };
  const message = (key: string) => lookup(locale, `${template}.${key}`);
  const layout = (key: string) => interpolate(lookup(locale, `layout.${key}`) ?? key, params);

  const subject = interpolate(message('subject') ?? `${template}.subject`, params);
  const heading = interpolate(message('heading') ?? subject, params);
  const paragraphs = interpolate(message('body') ?? '', params)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== '');
  const ctaMessage = message('cta');
  const cta = ctaMessage ? interpolate(ctaMessage, params) : undefined;
  const link = typeof params.link === 'string' ? params.link : undefined;
  const href = safeUrl(link);
  const footer = [branding.footer, layout('footer')].filter(Boolean).join(' · ');

  const text = [
    heading,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(cta && link ? [`${cta}: ${link}`, ''] : []),
    footer,
  ]
    .join('\n')
    .trim();

  const accent = safeColor(branding.accentColor);
  const htmlParagraphs = paragraphs
    .map((p) => `<p style="${P}">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
  const htmlCta =
    cta && href
      ? `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 20px;background:${accent};color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600">${escapeHtml(cta)}</a></p>\n` +
        `<p style="${MUTED}">${escapeHtml(layout('link_fallback'))}<br><a href="${escapeHtml(href)}" style="color:${accent};word-break:break-all">${escapeHtml(href)}</a></p>`
      : '';
  const logo = safeUrl(branding.logoUrl);
  const htmlLogo = logo
    ? `<p style="margin:0 0 24px"><img src="${escapeHtml(logo)}" alt="${escapeHtml(branding.appName)}" style="max-height:48px"></p>`
    : `<p style="margin:0 0 24px;font-size:18px;font-weight:700;color:${accent}">${escapeHtml(branding.appName)}</p>`;

  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 16px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:32px">
<tr><td>
${htmlLogo}
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px;color:#111827">${escapeHtml(heading)}</h1>
${htmlParagraphs}
${htmlCta}
</td></tr>
</table>
<p style="margin:24px 0 0;font-size:12px;line-height:18px;color:#6b7280">${escapeHtml(footer)}</p>
</td></tr>
</table>
</body>
</html>
`;

  return { subject, html, text };
}
