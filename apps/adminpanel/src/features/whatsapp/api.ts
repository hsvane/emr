/** WhatsApp queries and mutations (plan/18): senders, templates, group messages. */
import { queryOptions } from '@tanstack/react-query';

import type {
  Campaign,
  CampaignBody,
  CampaignPreview,
  SavedList,
  UpdateWaSenderBody,
  WaSender,
  WaSenderBody,
  WaTemplate,
  WaTemplateBody,
} from '@mjolnir/schemas';

import { api } from '@/lib/api';
import { request } from '@/lib/request';


export type {
  Campaign,
  CampaignBody,
  CampaignPreview,
  SavedList,
  UpdateWaSenderBody,
  WaSender,
  WaSenderBody,
  WaTemplate,
  WaTemplateBody,
};

export const waKeys = {
  all: ['wa'] as const,
  senders: (organizationId?: string) => ['wa', 'senders', organizationId ?? null] as const,
  templates: (organizationId?: string) => ['wa', 'templates', organizationId ?? null] as const,
  campaigns: (organizationId?: string) => ['wa', 'campaigns', organizationId ?? null] as const,
  savedLists: ['wa', 'saved-lists'] as const,
};

const orgQuery = (organizationId?: string) => ({ query: organizationId ? { organizationId } : {} });

export function sendersQuery(organizationId?: string) {
  return queryOptions({
    queryKey: waKeys.senders(organizationId),
    queryFn: () => request(api.GET('/v1/wa/senders', { params: orgQuery(organizationId) })),
  });
}

export function templatesQuery(organizationId?: string) {
  return queryOptions({
    queryKey: waKeys.templates(organizationId),
    queryFn: () => request(api.GET('/v1/wa/templates', { params: orgQuery(organizationId) })),
  });
}

export function campaignsQuery(organizationId?: string) {
  return queryOptions({
    queryKey: waKeys.campaigns(organizationId),
    queryFn: () => request(api.GET('/v1/wa/campaigns', { params: orgQuery(organizationId) })),
  });
}

export function savedListsQuery() {
  return queryOptions({
    queryKey: waKeys.savedLists,
    queryFn: () => request(api.GET('/v1/saved-lists')),
    staleTime: 60_000,
  });
}

export const waApi = {
  preview: (body: CampaignBody) =>
    request(api.POST('/v1/wa/campaigns/preview', { body })),
  send: (body: CampaignBody) => request(api.POST('/v1/wa/campaigns', { body })),
  createSender: (body: WaSenderBody) => request(api.POST('/v1/wa/senders', { body })),
  updateSender: (id: string, body: UpdateWaSenderBody) =>
    request(api.PATCH('/v1/wa/senders/{id}', { params: { path: { id } }, body })),
  createTemplate: (body: WaTemplateBody) => request(api.POST('/v1/wa/templates', { body })),
  updateTemplate: (id: string, body: Omit<WaTemplateBody, 'organizationId'>) =>
    request(api.PATCH('/v1/wa/templates/{id}', { params: { path: { id } }, body })),
};
