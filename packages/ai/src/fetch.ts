/**
 * Minimal HTTP types satisfied by undici's `Response`/`RequestInit`, the same shape `safeFetch`
 * returns and accepts. This package cannot depend on `apps/api` (a package boundary, the same
 * reason `packages/integrations`' `GraphFetch` is injected instead of importing `safeFetch`
 * directly), so the caller — `apps/api` — must inject `safeFetch` when it builds a driver, which
 * keeps every provider call SSRF-safe, timed out and body-capped (spec §14.5).
 */
export interface AiHttpResponse {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
  headers: { get(name: string): string | null };
}

export interface AiHttpRequestInit {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array | FormData;
  signal?: AbortSignal;
}

export type AiFetch = (url: string, init: AiHttpRequestInit) => Promise<AiHttpResponse>;
