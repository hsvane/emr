/**
 * Report tasks (plan/19): `patients.contacts_export` writes the contact list of a smart list as
 * CSV for the requester (product SPEC §19 "contact lists"). The task runs with the requester's
 * context, so the organization scope applies exactly as in `GET /v1/patients`.
 */
import { Type } from '@sinclair/typebox';
import { asc, inArray } from 'drizzle-orm';

import { patientContacts, patients } from '@mjolnir/db/schema/tenant';
import { Id } from '@mjolnir/schemas';

import { defineTask } from '../../lib/jobs-registry.js';
import { narrowScope, orgScope, scopeFilter } from '../../lib/org-scope.js';
import { today } from '../patients/access.js';
import { displayName, listPatientRows } from '../patients/repository.js';

const ExportParams = Type.Object({
  list: Type.Optional(Type.String({ maxLength: 80 })),
  q: Type.Optional(Type.String({ maxLength: 120 })),
  organizationId: Type.Optional(Id),
});

/** Quoted CSV cell; a leading formula character is neutralised (CSV injection). */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const contactsExport = defineTask<{ list?: string; q?: string; organizationId?: string }>({
  key: 'patients.contacts_export',
  queue: 'tasks',
  paramsSchema: ExportParams,
  permission: 'reports.read',
  schedulable: false,
  sideEffects: false,
  description: 'Exports the contacts of the patients of a list as a CSV file.',
  async run(ctx, params, task) {
    const scope = narrowScope(await orgScope(ctx), params.organizationId);
    const lines = ['mrn,patient,relationship,contact,phone,whatsapp,legal_guardian,opted_out'];
    let offset = 0;
    let count = 0;
    for (;;) {
      if (task.signal.aborted) throw new Error('cancelled');
      const page = await listPatientRows(
        ctx.db.read,
        {
          scope: scopeFilter(patients.organizationId, scope),
          ...(params.list ? { list: params.list } : {}),
          ...(params.q ? { q: params.q } : {}),
          on: today(),
        },
        { offset, limit: 500 },
      );
      const ids = page.rows.map((row) => row.id);
      const contacts = ids.length
        ? await ctx.db.read
            .select()
            .from(patientContacts)
            .where(inArray(patientContacts.patientId, ids))
            .orderBy(asc(patientContacts.name))
        : [];
      for (const row of page.rows) {
        for (const contact of contacts.filter((c) => c.patientId === row.id)) {
          lines.push(
            [
              row.mrn,
              displayName(row),
              contact.relationshipCode,
              contact.name,
              contact.phone,
              contact.whatsapp ? 'yes' : 'no',
              contact.isLegalGuardian ? 'yes' : 'no',
              contact.whatsappOptedOutAt ? 'yes' : 'no',
            ]
              .map(csvCell)
              .join(','),
          );
        }
      }
      count += page.rows.length;
      await task.progress(Math.min(99, count / 20), `${count} patients`);
      if (!page.more) break;
      offset += 500;
    }
    const fileId = await task.storeResult(Buffer.from(lines.join('\n') + '\n', 'utf8'), {
      filename: `contacts-${today()}.csv`,
      mimeType: 'text/csv',
    });
    return { patients: count, fileId };
  },
});

export default { tasks: [contactsExport] };
