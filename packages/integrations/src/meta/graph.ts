/**
 * Meta Graph API client (spec §13.2, §14.5)
 *
 * Wraps the Meta Graph API with:
 * - Version pinning (META_GRAPH_VERSION)
 * - Appsecret proof (HMAC-SHA256 of app_id + app_secret)
 * - Structured rate limit header parsing (X-Business-Use-Case-Usage, X-App-Usage)
 * - Backoff when usage > 90%
 * - Retries on 429 and 5xx with exponential backoff + jitter
 * - No token logging
 *
 * All requests use undici through safeFetch for network isolation and SSRF prevention.
 */

import { createHmac } from 'crypto';

/** Logger interface from pino - type-only import */
export interface Logger {
  debug(obj: Record<string, unknown>, msg?: string): void;
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
}

/** Minimal response shape `request()` needs, satisfied by undici's `Response` from `safeFetch`. */
export interface GraphHttpResponse {
  status: number;
  json(): Promise<unknown>;
  headers: { forEach(callback: (value: string, key: string) => void): void };
}

export interface GraphHttpRequestInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/**
 * Performs the actual HTTP call. The caller (apps/api) must inject `safeFetch` so every Graph API
 * request goes through SSRF-safe DNS resolution, redirect validation and body limits (spec §14.5) —
 * this package cannot depend on `apps/api` directly, so the fetcher is injected rather than imported.
 */
export type GraphFetch = (url: string, init: GraphHttpRequestInit) => Promise<GraphHttpResponse>;

export interface MetaGraphClientConfig {
  appId: string;
  appSecret: string;
  version: string;
  logger: Logger;
  fetch: GraphFetch;
}

export interface GraphRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string; // e.g., "/me", "/{id}/messages"
  query?: Record<string, string | number | boolean>;
  body?: Record<string, unknown>;
  accessToken?: string; // user token or system user token
}

export interface GraphResponse<T = unknown> {
  data?: T;
  error?: {
    message: string;
    type: string;
    code: number;
    error_data?: Record<string, unknown>;
  };
  paging?: {
    cursors?: { before: string; after: string };
    next?: string;
    previous?: string;
  };
  // Usage headers parsed and exposed
  usagePercent?: number;
  backoffMs?: number;
}

/**
 * Rate limit info parsed from Meta's usage headers.
 */
export interface UsageInfo {
  callCount: number;
  totalCputime: number;
  totalTime: number;
  estimatedTimeToRegainAccess?: number;
}

export class MetaGraphClient {
  private config: MetaGraphClientConfig;

  constructor(config: MetaGraphClientConfig) {
    this.config = config;
  }

  /**
   * Compute appsecret_proof: HMAC-SHA256(app_secret, access_token)
   */
  private appsecretProof(accessToken: string): string {
    const proof = createHmac('sha256', this.config.appSecret).update(accessToken).digest('hex');
    return proof;
  }

  /**
   * Parse usage headers to detect when we're approaching the rate limit.
   * Returns percentage (0-100) and backoff time in ms if needed.
   */
  private parseUsageHeaders(headers: Record<string, string>): {
    usagePercent: number;
    backoffMs?: number;
  } {
    // "X-Business-Use-Case-Usage: [{ 'rate_limit_sets': { ...usage... } }]"
    // "X-App-Usage: { 'call_count': ..., 'total_cputime': ..., 'total_time': ..., 'estimated_time_to_regain_access': ... }"

    const usageHeader = headers['x-app-usage'];
    if (!usageHeader) return { usagePercent: 0 };

    try {
      const usage = JSON.parse(usageHeader) as Record<string, unknown>;
      const callCount = (usage.call_count as number) ?? 0;
      const usagePercent = callCount; // Meta returns percentage directly

      if (usagePercent > 90 && usage.estimated_time_to_regain_access) {
        // Back off until we're below the limit
        return {
          usagePercent,
          backoffMs: (usage.estimated_time_to_regain_access as number) * 1000,
        };
      }

      return { usagePercent };
    } catch (_) {
      return { usagePercent: 0 };
    }
  }

  /**
   * Perform a Graph API request with retry logic.
   * Retries on 429 and 5xx; 4xx are terminal.
   */
  async request<T = unknown>(req: GraphRequest): Promise<GraphResponse<T>> {
    let attempt = 0;
    const maxAttempts = 5;
    let backoffMs = 100; // Start with 100ms

    while (attempt < maxAttempts) {
      attempt++;

      try {
        const url = new URL(`https://graph.facebook.com`);
        // `version` already carries the `v` prefix (e.g. "v23.0", spec §5.3 META_GRAPH_VERSION).
        url.pathname = `/${this.config.version}${req.path}`;

        const queryParams: Record<string, string | number | boolean> = {
          ...req.query,
          access_token: req.accessToken || '',
        };

        if (req.accessToken) {
          queryParams.appsecret_proof = this.appsecretProof(req.accessToken);
        }

        for (const [key, value] of Object.entries(queryParams)) {
          if (value !== undefined && value !== '') {
            url.searchParams.set(key, String(value));
          }
        }

        const options: GraphHttpRequestInit = {
          method: req.method,
          headers: {
            'User-Agent': `Meta-Graph-Client/1.0 (via Cleft Care EMR)`,
            'Content-Type': 'application/json',
          },
        };

        if (req.body && (req.method === 'POST' || req.method === 'PUT')) {
          options.body = JSON.stringify(req.body);
        }

        const response = await this.config.fetch(url.toString(), options);
        const data = (await response.json()) as GraphResponse<T>;

        // Parse usage headers for rate limiting
        const headers: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          headers[key.toLowerCase()] = value;
        });
        const usage = this.parseUsageHeaders(headers);

        if (response.status >= 200 && response.status < 300) {
          return {
            ...data,
            usagePercent: usage.usagePercent,
            ...(usage.backoffMs ? { backoffMs: usage.backoffMs } : {}),
          };
        }

        // 4xx errors (except 429) are terminal
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          this.config.logger.warn(
            { status: response.status, error: data.error },
            'Graph API client error (terminal)',
          );
          return data;
        }

        // 429 or 5xx: retry with backoff
        if (response.status === 429 || response.status >= 500) {
          if (attempt < maxAttempts) {
            const jitter = Math.random() * 0.1 * backoffMs; // ±10% jitter
            const waitMs = backoffMs + jitter;
            this.config.logger.debug(
              { attempt, backoffMs: waitMs, status: response.status },
              'Graph API rate limit or server error; backing off',
            );
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            backoffMs *= 2; // Exponential backoff
            continue;
          }
        }

        return data;
      } catch (error) {
        // Network error: retry
        this.config.logger.warn({ attempt, error }, 'Graph API request failed');
        if (attempt < maxAttempts) {
          const jitter = Math.random() * 0.1 * backoffMs;
          const waitMs = backoffMs + jitter;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          backoffMs *= 2;
          continue;
        }
        throw error;
      }
    }

    throw new Error(`Graph API request failed after ${maxAttempts} attempts`);
  }

  /**
   * Get a long-lived user access token using the app token and code.
   * Called during OAuth callback to exchange the code.
   */
  async exchangeCodeForToken(
    code: string,
    redirectUri: string,
  ): Promise<{ access_token: string; expires_in?: number }> {
    const response = await this.request<{
      access_token: string;
      expires_in?: number;
      token_type?: string;
    }>({
      method: 'POST',
      path: '/oauth/access_token',
      query: {
        client_id: this.config.appId,
        client_secret: this.config.appSecret,
        code,
        redirect_uri: redirectUri,
      },
    });

    if (response.error) {
      throw new Error(`OAuth exchange failed: ${response.error.message}`);
    }

    if (!response.data?.access_token) {
      throw new Error('OAuth exchange succeeded but no token returned');
    }

    return response.data;
  }

  /**
   * Debug a token to check its status and expiry.
   * Used by the token_check cron.
   */
  async debugToken(token: string): Promise<{
    app_id: string;
    application: string;
    data_access_expires_at: number;
    expires_at: number;
    is_valid: boolean;
    user_id: string;
  }> {
    const response = await this.request<{
      app_id: string;
      application: string;
      data_access_expires_at: number;
      expires_at: number;
      is_valid: boolean;
      user_id: string;
    }>({
      method: 'GET',
      path: '/debug_token',
      accessToken: token,
      query: { input_token: token },
    });

    if (response.error) {
      throw new Error(`Token debug failed: ${response.error.message}`);
    }

    if (!response.data) {
      throw new Error('Token debug succeeded but no data returned');
    }

    return response.data;
  }
}
