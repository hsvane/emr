/** Typed calls of `/v1/inbox` and `/v1/contacts` (spec §13.5-13.6). */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import type { components } from '@mjolnir/api-client';

import { api } from '@/lib/api';
import { request } from '@/lib/request';

export type Conversation = components['schemas']['Conversation'];
export type ConversationDetail = components['schemas']['ConversationDetail'];
export type Contact = components['schemas']['Contact'];
export type Message = components['schemas']['Message'];

export interface ConversationFilters {
  channel?: string;
  status?: 'open' | 'closed';
  assignee?: string;
  search?: string;
  limit?: number;
  cursor?: string;
}

export const inboxKeys = {
  conversations: ['inbox', 'conversations'] as const,
  conversation: (id: string) => ['inbox', 'conversation', id] as const,
  contact: (id: string) => ['inbox', 'contact', id] as const,
};

export function conversationsQuery(filters: ConversationFilters = {}) {
  return infiniteQueryOptions({
    queryKey: [...inboxKeys.conversations, filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      request(
        api.GET('/v1/inbox', {
          params: {
            query: {
              limit: filters.limit ?? 25,
              ...(filters.channel ? { channel: filters.channel } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.assignee ? { assignee: filters.assignee } : {}),
              ...(filters.search ? { search: filters.search } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function conversationQuery(id: string) {
  return queryOptions({
    queryKey: inboxKeys.conversation(id),
    queryFn: () => request(api.GET('/v1/inbox/{id}', { params: { path: { id } } })),
  });
}

export function contactQuery(id: string) {
  return queryOptions({
    queryKey: inboxKeys.contact(id),
    queryFn: () => request(api.GET('/v1/contacts/{id}', { params: { path: { id } } })),
  });
}

export const inboxApi = {
  updateConversation: (id: string, body: { status?: 'open' | 'closed'; assignedToId?: string | null }) =>
    request(api.PATCH('/v1/inbox/{id}', { params: { path: { id } }, body })),
  sendMessage: (
    id: string,
    body: {
      type: 'text' | 'template';
      text?: string;
      template?: { name: string; languageCode: string; parameters: string[] };
      attachments?: Array<{ url: string; type: string }>;
    },
  ) =>
    request(api.POST('/v1/inbox/{id}/messages', { params: { path: { id } }, body })),
  updateContact: (
    id: string,
    body: { name?: string; sourceLocale?: string; timezone?: string; notes?: string },
  ) =>
    request(api.PATCH('/v1/contacts/{id}', { params: { path: { id } }, body })),
  mergeContact: (id: string, sourceContactId: string) =>
    request(api.POST('/v1/contacts/{id}/merge', { params: { path: { id } }, body: { sourceContactId } })),
};
