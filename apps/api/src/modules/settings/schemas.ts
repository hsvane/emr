import { Type, type Static } from '@sinclair/typebox';

import { NullableId, NullableTimestamp } from '@mjolnir/schemas';

/** One setting as the API exposes it (spec §11.4): the registry entry plus the masked value. */
export const SettingView = Type.Object(
  {
    key: Type.String(),
    scope: Type.Union([Type.Literal('platform'), Type.Literal('tenant')]),
    group: Type.String(),
    permission: Type.String(),
    secret: Type.Boolean(),
    readonly: Type.Boolean(),
    restartRequired: Type.Boolean(),
    /** Whether `value` is the registry default (no row stored). */
    isDefault: Type.Boolean(),
    /** Whether the principal may change this setting. */
    canWrite: Type.Boolean(),
    /** JSON value as declared by the registry; secrets appear masked (`********`) or `null`. */
    value: Type.Unknown(),
    /** Registry default, for the panel's "reset" affordance; masked for secrets. */
    defaultValue: Type.Unknown(),
    /** JSON Schema of the value so the panel can render the right control. */
    schema: Type.Unknown(),
    updatedAt: NullableTimestamp,
    updatedBy: NullableId,
  },
  { $id: 'SettingView' },
);
export type SettingView = Static<typeof SettingView>;

export const SettingKeyParams = Type.Object({
  key: Type.String({ minLength: 1, maxLength: 120, pattern: '^[a-z0-9_.]+$' }),
});

export const UpdateSettingBody = Type.Object({ value: Type.Unknown() });
export type UpdateSettingBody = Static<typeof UpdateSettingBody>;
