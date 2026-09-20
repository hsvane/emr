import { t } from '../../dsl/index.js';

/**
 * Values of the settings registry (spec §11.4), keyed by the registry key. Secret settings are
 * stored encrypted (AAD `settings|value|<key>`). The system database also holds the
 * platform-scoped keys.
 */
export const settings = t.table('settings', {
  key: t.text('key', { length: 120 }).primaryKey(),
  value: t.json('value').notNull(),
  /** Not a foreign key: platform users live in another database in multi mode. */
  updatedBy: t.uuidRef('updated_by'),
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
});
