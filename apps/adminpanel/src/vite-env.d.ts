/// <reference types="vite/client" />

/** Build-time env from the generated `apps/adminpanel/.env` (spec §5.5). */
interface ImportMetaEnv {
  readonly VITE_APP_NAME?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_TENANCY_MODE?: string;
  readonly VITE_TENANCY_RESOLUTION?: string;
  readonly VITE_TENANCY_PATH_PREFIX?: string;
  readonly VITE_TENANCY_ADMIN_SUBDOMAIN?: string;
  readonly VITE_APP_BASE_DOMAIN?: string;
  readonly VITE_DEFAULT_LOCALE?: string;
  readonly VITE_SUPPORTED_LOCALES?: string;
  readonly VITE_MAX_UPLOAD_MB?: string;
  readonly VITE_CLIENT_ERRORS_ENABLED?: string;
  readonly VITE_DEV_API_PROXY_TARGET?: string;
  readonly VITE_DEV_PORT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Release identifier injected by `vite.config.ts` (`MJOLNIR_RELEASE` or the package version). */
declare const __MJOLNIR_RELEASE__: string;
