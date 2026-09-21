/**
 * Integrations API schemas (spec §13.3)
 */

import { Type } from '@sinclair/typebox';

export const Channel = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    type: Type.Enum({ whatsapp: 'whatsapp', facebook: 'facebook', instagram: 'instagram' }),
    name: Type.String(),
    picture: Type.Optional(Type.String({ format: 'uri' })),
    status: Type.Enum({ active: 'active', needs_reauth: 'needs_reauth', disabled: 'disabled' }),
    mfaSender: Type.Boolean(),
    externalId: Type.String(),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
  },
  { $id: 'Channel' },
);

export const AuthorizeQuery = Type.Object(
  {
    type: Type.Enum({ whatsapp: 'whatsapp', facebook: 'facebook', instagram: 'instagram' }),
  },
  { $id: 'AuthorizeQuery' },
);

export const CallbackQuery = Type.Object(
  {
    code: Type.Optional(Type.String()),
    state: Type.Optional(Type.String()),
    error: Type.Optional(Type.String()),
    error_description: Type.Optional(Type.String()),
  },
  { $id: 'CallbackQuery' },
);

export const SelectAssetsBody = Type.Object(
  {
    sessionToken: Type.String(),
    selectedAssets: Type.Array(
      Type.Object({
        externalId: Type.String(),
        type: Type.Enum({ whatsapp: 'whatsapp', facebook: 'facebook', instagram: 'instagram' }),
      }),
    ),
  },
  { $id: 'SelectAssetsBody' },
);

export const UpdateChannelBody = Type.Object(
  {
    mfaSender: Type.Optional(Type.Boolean()),
    name: Type.Optional(Type.String()),
  },
  { $id: 'UpdateChannelBody' },
);

export const WATemplate = Type.Object(
  {
    id: Type.String({ format: 'uuid' }),
    name: Type.String(),
    languageCode: Type.String(),
    status: Type.Enum({
      approved: 'approved',
      rejected: 'rejected',
      pending: 'pending',
      disabled: 'disabled',
      paused: 'paused',
    }),
    category: Type.Optional(Type.String()),
    parameterCount: Type.Number(),
  },
  { $id: 'WATemplate' },
);

export const Asset = Type.Object(
  {
    externalId: Type.String(),
    name: Type.String(),
    type: Type.Enum({ whatsapp: 'whatsapp', facebook: 'facebook', instagram: 'instagram' }),
    picture: Type.Optional(Type.String({ format: 'uri' })),
  },
  { $id: 'Asset' },
);

export const AssetListResponse = Type.Object(
  {
    assets: Type.Array(Type.Ref(Asset)),
  },
  { $id: 'AssetListResponse' },
);
