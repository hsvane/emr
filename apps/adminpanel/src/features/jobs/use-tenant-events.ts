/**
 * Subscribes to `GET /v1/events` (spec §12.8) and invalidates the affected queries when the
 * tenant's crons, tasks or settings change. `EventSource` cannot send the tenant hint header, so
 * the stream is read with `fetch`; `Last-Event-ID` is sent back on reconnect so that the API
 * replays what the tab missed. While the stream is down the caller falls back to polling.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { REQUESTED_WITH_HEADER, REQUESTED_WITH_VALUE, TENANT_HEADER } from '@mjolnir/api-client';

import { currentAcceptLanguage, tenantLocation } from '@/lib/api';
import { env } from '@/lib/env';

import { jobsKeys } from './api.js';

export type TenantEventKind = 'crons' | 'tasks' | 'settings' | 'inbox';

const RETRY_MIN_MS = 3_000;
const RETRY_MAX_MS = 30_000;

/** Query keys refreshed by each event kind. */
export function keysFor(kind: string): readonly (readonly string[])[] {
  switch (kind) {
    case 'crons':
      return [jobsKeys.crons, jobsKeys.overview];
    case 'tasks':
      return [['jobs', 'tasks'], ['jobs', 'task'], jobsKeys.routines, jobsKeys.overview];
    case 'settings':
      return [['settings']];
    case 'inbox':
      return [
        ['inbox', 'conversations'],
        ['inbox', 'conversation'],
      ];
    default:
      return [];
  }
}

export function invalidateFor(queryClient: QueryClient, kind: string): void {
  for (const queryKey of keysFor(kind)) void queryClient.invalidateQueries({ queryKey });
}

interface ParsedEvent {
  event: string;
  id: string | undefined;
  data: string;
}

/** Splits an SSE block (the text between two blank lines) into its fields. */
export function parseBlock(block: string): ParsedEvent | null {
  let event = 'message';
  let id: string | undefined;
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'id') id = value;
    else if (field === 'data') data.push(value);
  }
  if (data.length === 0 && !id) return null;
  return { event, id, data: data.join('\n') };
}

export function useTenantEvents(kinds: readonly TenantEventKind[]): { live: boolean } {
  const queryClient = useQueryClient();
  const [live, setLive] = useState(false);
  const topics = kinds.join(',');

  useEffect(() => {
    const controller = new AbortController();
    let lastId: string | undefined;
    let retryMs = RETRY_MIN_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      // `VITE_API_URL` may be a bare prefix such as `/api`, so the URL is built by hand.
      const query = topics ? `?topics=${encodeURIComponent(topics)}` : '';
      const base = env.apiUrl.endsWith('/') ? env.apiUrl.slice(0, -1) : env.apiUrl;
      const url = `${base}/v1/events${query}`;
      const headers: Record<string, string> = {
        accept: 'text/event-stream',
        'accept-language': currentAcceptLanguage(),
        [REQUESTED_WITH_HEADER]: REQUESTED_WITH_VALUE,
        ...(tenantLocation.slug ? { [TENANT_HEADER]: tenantLocation.slug } : {}),
        ...(lastId ? { 'last-event-id': lastId } : {}),
      };
      const response = await fetch(url, {
        headers,
        credentials: 'include',
        signal: controller.signal,
      });
      if (!response.ok || !response.body) throw new Error(`events ${response.status}`);
      setLive(true);
      retryMs = RETRY_MIN_MS;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let separator = buffer.indexOf('\n\n');
        while (separator !== -1) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          const parsed = parseBlock(block.replace(/\r/g, ''));
          if (parsed) {
            if (parsed.id) lastId = parsed.id;
            invalidateFor(queryClient, parsed.event);
          }
          separator = buffer.indexOf('\n\n');
        }
      }
    };

    const loop = () => {
      connect()
        .catch(() => undefined)
        .finally(() => {
          setLive(false);
          if (controller.signal.aborted) return;
          timer = setTimeout(loop, retryMs);
          retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
        });
    };
    loop();

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [queryClient, topics]);

  return { live };
}
