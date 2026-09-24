/**
 * Client error reporting (spec §16.4): uncaught errors, unhandled rejections and errors caught by
 * the boundary are posted to `POST /v1/client-errors`. Reporting is best effort: it never throws,
 * never retries, deduplicates repeats and stops after a per-page budget so a render loop cannot
 * flood the API (which rate limits per IP anyway).
 */
import type { ApiClient } from '@mjolnir/api-client';

export interface ClientErrorReport {
  message: string;
  stack?: string;
  url?: string;
  userAgent?: string;
  locale?: string;
  release?: string;
}

export interface ClientErrorReporterOptions {
  enabled: boolean;
  release: string;
  /** Active locale at the time of the report. */
  locale: () => string;
  send: (report: ClientErrorReport) => Promise<void>;
  /** Reports accepted per page load. */
  budget?: number;
}

export interface ClientErrorReporter {
  report: (error: unknown, context?: { url?: string }) => void;
  /** Applies `clientErrors.enabled` from `/public/config` (a platform setting, spec §5.3). */
  setEnabled: (enabled: boolean) => void;
  /** Installs `error` and `unhandledrejection` listeners; returns the uninstaller. */
  install: (target?: Window) => () => void;
}

const DEFAULT_BUDGET = 20;
const MAX_MESSAGE = 2000;
const MAX_STACK = 20_000;

export function describeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    const message = error.message || error.name || 'Error';
    return error.stack ? { message, stack: error.stack } : { message };
  }
  if (typeof error === 'string') return { message: error };
  try {
    return { message: JSON.stringify(error) ?? String(error) };
  } catch {
    return { message: String(error) };
  }
}

export function createClientErrorReporter(
  options: ClientErrorReporterOptions,
): ClientErrorReporter {
  const budget = options.budget ?? DEFAULT_BUDGET;
  const seen = new Set<string>();
  let sent = 0;
  let enabled = options.enabled;

  const report: ClientErrorReporter['report'] = (error, context = {}) => {
    if (!enabled || sent >= budget) return;
    const { message, stack } = describeError(error);
    const key = `${message}\n${stack ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent += 1;
    const url = context.url ?? (typeof window === 'undefined' ? undefined : window.location.href);
    const userAgent = typeof navigator === 'undefined' ? undefined : navigator.userAgent;
    const payload: ClientErrorReport = {
      message: message.slice(0, MAX_MESSAGE),
      ...(stack ? { stack: stack.slice(0, MAX_STACK) } : {}),
      ...(url ? { url } : {}),
      ...(userAgent ? { userAgent } : {}),
      locale: options.locale(),
      release: options.release,
    };
    void options.send(payload).catch(() => undefined);
  };

  const install: ClientErrorReporter['install'] = (target = window) => {
    const onError = (event: ErrorEvent): void => {
      report(event.error ?? event.message);
    };
    const onRejection = (event: PromiseRejectionEvent): void => {
      report(event.reason);
    };
    target.addEventListener('error', onError);
    target.addEventListener('unhandledrejection', onRejection);
    return () => {
      target.removeEventListener('error', onError);
      target.removeEventListener('unhandledrejection', onRejection);
    };
  };

  const setEnabled = (next: boolean) => {
    enabled = next;
  };
  return { report, install, setEnabled };
}

/** `send` implementation over the typed client. */
export function sendClientError(api: ApiClient): ClientErrorReporterOptions['send'] {
  return async (report) => {
    await api.POST('/v1/client-errors', { body: report, keepalive: true });
  };
}
