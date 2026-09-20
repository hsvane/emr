/**
 * Build-time configuration of the panel (spec §5.5, §16.1). Every value comes from the generated
 * `.env`, which `script/reconfigure.sh` derives from `mjolnir.config`; nothing is read from
 * anywhere else. Defaults mirror `mjolnir.config.example` so tests and previews work without it.
 */
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, isLocale, type Locale } from '@mjolnir/i18n';

export type TenancyMode = 'single' | 'multi';
export type TenancyResolution = 'subdomain' | 'path' | 'both';

export interface PanelEnv {
  appName: string;
  /** Origin (and prefix) of the API, e.g. `http://localhost:5173/api`. */
  apiUrl: string;
  tenancy: {
    mode: TenancyMode;
    resolution: TenancyResolution;
    pathPrefix: string;
    adminSubdomain: string;
    baseDomain: string;
  };
  locales: { default: Locale; supported: Locale[] };
  maxUploadMb: number;
  clientErrorsEnabled: boolean;
  release: string;
}

type RawEnv = Record<string, string | undefined>;

const TENANCY_MODES: readonly TenancyMode[] = ['single', 'multi'];
const TENANCY_RESOLUTIONS: readonly TenancyResolution[] = ['subdomain', 'path', 'both'];

function oneOf<T extends string>(
  key: string,
  value: string | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  if (value === undefined || value === '') return fallback;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new Error(`${key} must be one of ${allowed.join(', ')}, got "${value}"`);
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
}

function trimSlash(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed === '' ? '' : trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function parseEnv(raw: RawEnv, release = '0.0.0'): PanelEnv {
  const apiUrl = raw.VITE_API_URL;
  if (!apiUrl) {
    throw new Error(
      'VITE_API_URL is not set; run ./script/reconfigure.sh to generate the panel .env',
    );
  }
  const defaultLocale = raw.VITE_DEFAULT_LOCALE || DEFAULT_LOCALE;
  if (!isLocale(defaultLocale))
    throw new Error(`VITE_DEFAULT_LOCALE "${defaultLocale}" has no catalog`);
  const supported = (raw.VITE_SUPPORTED_LOCALES || SUPPORTED_LOCALES.join(','))
    .split(',')
    .map((locale) => locale.trim())
    .filter((locale) => locale !== '');
  const unknown = supported.filter((locale) => !isLocale(locale));
  if (unknown.length)
    throw new Error(`VITE_SUPPORTED_LOCALES has no catalog for ${unknown.join(', ')}`);
  const supportedLocales = supported.filter(isLocale);
  if (!supportedLocales.includes(defaultLocale)) supportedLocales.unshift(defaultLocale);

  return {
    appName: raw.VITE_APP_NAME || 'Mjolnir',
    apiUrl: apiUrl.replace(/\/+$/, ''),
    tenancy: {
      mode: oneOf('VITE_TENANCY_MODE', raw.VITE_TENANCY_MODE, TENANCY_MODES, 'single'),
      resolution: oneOf(
        'VITE_TENANCY_RESOLUTION',
        raw.VITE_TENANCY_RESOLUTION,
        TENANCY_RESOLUTIONS,
        'path',
      ),
      pathPrefix: trimSlash(raw.VITE_TENANCY_PATH_PREFIX || '/site'),
      adminSubdomain: raw.VITE_TENANCY_ADMIN_SUBDOMAIN || 'admin',
      baseDomain: raw.VITE_APP_BASE_DOMAIN || 'localhost',
    },
    locales: { default: defaultLocale, supported: supportedLocales },
    maxUploadMb: Number(raw.VITE_MAX_UPLOAD_MB) || 25,
    clientErrorsEnabled: bool(raw.VITE_CLIENT_ERRORS_ENABLED, true),
    release,
  };
}

export const env: PanelEnv = parseEnv(import.meta.env as RawEnv, __MJOLNIR_RELEASE__);
