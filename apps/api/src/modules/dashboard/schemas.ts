import { Type, type Static } from '@sinclair/typebox';

import { ref } from '../../lib/schemas.js';
import { AuditEntry } from '../audit/schemas.js';

/** One card per section; `null` when the principal lacks the permission that guards it. */
export const Dashboard = Type.Object(
  {
    users: Type.Union([
      Type.Object({ total: Type.Integer(), active: Type.Integer() }),
      Type.Null(),
    ]),
    files: Type.Union([Type.Object({ total: Type.Integer() }), Type.Null()]),
    audit: Type.Union([Type.Array(ref(AuditEntry)), Type.Null()]),
  },
  { $id: 'Dashboard' },
);
export type Dashboard = Static<typeof Dashboard>;
