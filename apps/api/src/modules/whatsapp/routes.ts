/**
 * WhatsApp senders, templates and group messages (plan/18). Configuration needs
 * `whatsapp.manage`; reading senders/templates and sending campaigns needs `whatsapp.send`.
 * Linking a phone (Baileys QR) arrives with the driver.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import {
  Campaign,
  CampaignBody,
  CampaignPreview,
  Id,
  OrgConfigQuery,
  UpdateWaSenderBody,
  WaSender,
  WaSenderBody,
  WaTemplate,
  WaTemplateBody,
} from '@mjolnir/schemas';

import * as service from './service.js';
import { errorResponses } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });
const UpdateWaTemplateBody = Type.Partial(Type.Omit(WaTemplateBody, ['organizationId']), {
  additionalProperties: false,
});
const tags = ['whatsapp'];

const whatsappRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const manage = { permission: 'whatsapp.manage' };
  const send = { permission: 'whatsapp.send' };

  app.get(
    '/v1/wa/senders',
    {
      config: send,
      schema: {
        tags,
        summary: 'WhatsApp numbers',
        querystring: OrgConfigQuery,
        response: { 200: Type.Array(WaSender), ...errorResponses },
      },
    },
    async (request) => service.listSenders(request, request.query.organizationId),
  );

  app.post(
    '/v1/wa/senders',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Register a WhatsApp number',
        body: WaSenderBody,
        response: { 201: WaSender, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createSender(request, request.body)),
  );

  app.patch(
    '/v1/wa/senders/:id',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Update a number (label, rate limit)',
        params: IdParams,
        body: UpdateWaSenderBody,
        response: { 200: WaSender, ...errorResponses },
      },
    },
    async (request) => service.updateSender(request, request.params.id, request.body),
  );

  app.get(
    '/v1/wa/templates',
    {
      config: send,
      schema: {
        tags,
        summary: 'Message templates',
        querystring: OrgConfigQuery,
        response: { 200: Type.Array(WaTemplate), ...errorResponses },
      },
    },
    async (request) => service.listTemplates(request, request.query.organizationId),
  );

  app.post(
    '/v1/wa/templates',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Create a template with its variants',
        body: WaTemplateBody,
        response: { 201: WaTemplate, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createTemplate(request, request.body)),
  );

  app.patch(
    '/v1/wa/templates/:id',
    {
      config: manage,
      schema: {
        tags,
        summary: 'Update a template',
        params: IdParams,
        body: UpdateWaTemplateBody,
        response: { 200: WaTemplate, ...errorResponses },
      },
    },
    async (request) => service.updateTemplate(request, request.params.id, request.body),
  );

  app.post(
    '/v1/wa/campaigns/preview',
    {
      config: send,
      schema: {
        tags,
        summary: 'Recipients, skips and sample messages',
        body: CampaignBody,
        response: { 200: CampaignPreview, ...errorResponses },
      },
    },
    async (request) => service.preview(request, request.body),
  );

  app.post(
    '/v1/wa/campaigns',
    {
      config: send,
      schema: {
        tags,
        summary: 'Send a group message (paced per number)',
        body: CampaignBody,
        response: { 201: Campaign, ...errorResponses },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.createCampaign(request, request.body)),
  );

  app.get(
    '/v1/wa/campaigns',
    {
      config: send,
      schema: {
        tags,
        summary: 'Recent group messages',
        querystring: OrgConfigQuery,
        response: { 200: Type.Array(Campaign), ...errorResponses },
      },
    },
    async (request) => service.listCampaigns(request, request.query.organizationId),
  );

  app.get(
    '/v1/wa/campaigns/:id',
    {
      config: send,
      schema: {
        tags,
        summary: 'A group message with its counts',
        params: IdParams,
        response: { 200: Campaign, ...errorResponses },
      },
    },
    async (request) => service.getCampaign(request, request.params.id),
  );
};

export default whatsappRoutes;
