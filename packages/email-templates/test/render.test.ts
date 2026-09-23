import { describe, expect, it } from 'vitest';

import { EMAIL_TEMPLATES, escapeHtml, isEmailTemplate, renderEmail } from '../src/index.js';

const branding = { appName: 'Acme' };

describe('renderEmail', () => {
  it('renders subject, html and text for every template in both locales', () => {
    for (const template of EMAIL_TEMPLATES) {
      for (const locale of ['en', 'es']) {
        const out = renderEmail(template, {
          locale,
          branding,
          params: { link: 'https://example.com/x', code: '123456', minutes: 10, days: 7 },
        });
        expect(out.subject).not.toContain(`${template}.`);
        expect(out.subject).toContain('Acme');
        expect(out.html).toContain(`<html lang="${locale}">`);
        expect(out.text.length).toBeGreaterThan(20);
        expect(out.text).not.toMatch(/\{app\}/);
      }
    }
  });

  it('interpolates parameters and injects the app name', () => {
    const out = renderEmail('otp', {
      locale: 'en',
      branding,
      params: { code: '424242', minutes: 5 },
    });
    expect(out.text).toContain('424242');
    expect(out.text).toContain('5');
    expect(out.text).toContain('Acme');
    expect(out.html).toContain('424242');
  });

  it('escapes user-controlled values in the html but not in the text', () => {
    const out = renderEmail('test', {
      locale: 'en',
      branding: { appName: 'A<b>&"c"' },
      params: { sender: '<script>alert(1)</script>' },
    });
    expect(out.html).not.toContain('<script>');
    expect(out.html).toContain('&lt;script&gt;');
    expect(out.html).toContain('A&lt;b&gt;&amp;&quot;c&quot;');
    expect(out.text).toContain('<script>alert(1)</script>');
  });

  it('falls back to the base language and then to en', () => {
    const es = renderEmail('password_reset', {
      locale: 'es-MX',
      branding,
      params: { minutes: 30, link: 'https://x.y' },
    });
    const en = renderEmail('password_reset', {
      locale: 'en',
      branding,
      params: { minutes: 30, link: 'https://x.y' },
    });
    const zz = renderEmail('password_reset', {
      locale: 'zz',
      branding,
      params: { minutes: 30, link: 'https://x.y' },
    });
    expect(es.subject).not.toEqual(en.subject);
    expect(zz.subject).toEqual(en.subject);
  });

  it('renders a call-to-action only for http(s) links', () => {
    const ok = renderEmail('invitation', {
      locale: 'en',
      branding,
      params: { days: 7, link: 'https://app.test/i/abc' },
    });
    expect(ok.html).toContain('href="https://app.test/i/abc"');
    expect(ok.text).toContain('https://app.test/i/abc');
    const bad = renderEmail('invitation', {
      locale: 'en',
      branding,
      params: { days: 7, link: 'javascript:alert(1)' },
    });
    expect(bad.html).not.toContain('javascript:');
    expect(bad.html).not.toContain('href=');
    const none = renderEmail('otp', { locale: 'en', branding, params: { code: '1', minutes: 1 } });
    expect(none.html).not.toContain('href=');
  });

  it('applies branding: logo, accent color and footer', () => {
    const out = renderEmail('invitation', {
      locale: 'en',
      branding: {
        appName: 'Acme',
        logoUrl: 'https://cdn.test/logo.png',
        accentColor: '#ff0000',
        footer: '1 Main St',
      },
      params: { days: 7, link: 'https://app.test/i/abc' },
    });
    expect(out.html).toContain('src="https://cdn.test/logo.png"');
    expect(out.html).toContain('#ff0000');
    expect(out.html).toContain('1 Main St');
    expect(out.text).toContain('1 Main St');
    const unsafe = renderEmail('test', {
      locale: 'en',
      branding: { appName: 'Acme', logoUrl: 'data:image/png;base64,AAAA', accentColor: 'red;x' },
      params: { sender: 'x' },
    });
    expect(unsafe.html).not.toContain('data:image');
    expect(unsafe.html).not.toContain('red;x');
  });

  it('exposes helpers', () => {
    expect(isEmailTemplate('otp')).toBe(true);
    expect(isEmailTemplate('nope')).toBe(false);
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });
});
