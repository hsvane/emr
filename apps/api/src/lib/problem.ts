/**
 * Problem Details (RFC 9457, spec §10.3). `AppError` is the only error type route code throws
 * on purpose; the error handler plugin turns everything else into `internal_error`.
 *
 * Titles are English here; the panel renders its own localized text from `code` (spec §15.2),
 * and the API localizes `title` once the i18n catalogs reach the server in Stage 3.
 */
import { Type, type Static } from '@sinclair/typebox';

import type { TenantUnavailableError } from '@mjolnir/db';

export const PROBLEM_TYPE_BASE = 'https://mjolnir.dev/problems/';
export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

export const ProblemFieldError = Type.Object(
  {
    path: Type.String({ description: 'JSON pointer of the offending field' }),
    code: Type.String(),
    message: Type.String(),
  },
  { $id: 'ProblemFieldError' },
);

export const Problem = Type.Object(
  {
    type: Type.String({ format: 'uri' }),
    title: Type.String(),
    status: Type.Integer(),
    code: Type.String(),
    detail: Type.Optional(Type.String()),
    instance: Type.Optional(Type.String()),
    requestId: Type.String(),
    errors: Type.Optional(Type.Array(ProblemFieldError)),
  },
  { $id: 'Problem', description: 'RFC 9457 Problem Details' },
);
export type Problem = Static<typeof Problem>;
export type ProblemFieldErrorType = Static<typeof ProblemFieldError>;

/** Placeholder values of a localized message, e.g. `{ limit: 3 }` for `minLength`. */
export type MessageParams = Record<string, string | number>;

/**
 * A field error as modules raise it: `code` is the validation keyword and `params` its
 * placeholders, so the error handler can render `message` from the `validation` catalog in the
 * request locale (spec §10.3, §15.2). `message` is the English fallback.
 */
export interface FieldError extends ProblemFieldErrorType {
  params?: MessageParams;
}

export const PROBLEM_TITLES: Record<string, string> = {
  bad_request: 'Bad request',
  validation_failed: 'Validation failed',
  unauthorized: 'Authentication required',
  forbidden: 'Forbidden',
  step_up_required: 'Recent authentication required',
  tenant_mismatch: 'Tenant mismatch',
  csrf_rejected: 'Request rejected',
  not_found: 'Not found',
  tenant_not_found: 'Tenant not found',
  tenant_suspended: 'Tenant suspended',
  tenant_unavailable: 'Tenant unavailable',
  method_not_allowed: 'Method not allowed',
  payload_too_large: 'Payload too large',
  unsupported_media_type: 'Unsupported media type',
  rate_limited: 'Too many requests',
  internal_error: 'Internal error',
  service_unavailable: 'Service unavailable',
  invalid_credentials: 'Invalid email or password',
  invalid_code: 'Invalid or expired code',
  invalid_token: 'Invalid or expired link',
  mfa_required: 'Multi-factor authentication required',
  mfa_enrollment_required: 'Multi-factor enrolment required',
  mfa_sender_unavailable: 'This verification method is not available',
  password_policy: 'Password not allowed',
  conflict: 'Conflict',
  last_owner: 'The last owner cannot be removed',
  role_protected: 'This role cannot be changed',
  role_in_use: 'This role is still assigned to users',
  invalid_permission: 'Unknown or not grantable permission',
  email_not_configured: 'Outgoing email is not configured',
  cron_not_adjustable: 'This cron cannot be adjusted by the tenant',
  invalid_cron_expression: 'Invalid cron expression',
  cron_interval_too_short: 'The schedule runs too often',
  scheduled_tasks_limit_reached: 'Scheduled tasks limit reached',
  unknown_task_type: 'Unknown task type',
  task_not_schedulable: 'This task type cannot be scheduled',
  task_not_cancellable: 'This task can no longer be cancelled',
  invalid_task_params: 'Invalid task parameters',
  task_result_missing: 'This task has no result file',
  cron_not_found: 'Unknown cron',
  invalid_timezone: 'Invalid time zone',
  events_limit_reached: 'Too many event streams open for this session',
  tenant_status_conflict: 'The tenant is not in a state that allows this',
  dsn_rejected: 'Database connection rejected',
  db_admin_unconfigured: 'Managed databases are not configured',
  impersonation_disabled: 'Impersonation is not allowed for this tenant',
  impersonation_role_missing: 'The support access role does not exist',
  ai_disabled: 'AI is not enabled for this tenant',
  ai_feature_disabled: 'This AI capability is not enabled for this tenant',
  ai_provider_not_configured: 'No AI provider is configured for this capability',
  ai_capability_unsupported: 'The configured AI provider does not support this capability',
  ai_budget_exceeded: 'The monthly AI token budget has been reached',
  ai_timeout: 'The AI provider did not respond in time',
  translation_disabled: 'Content translation is not enabled for this tenant',
  translation_entity_not_allowed: 'This content may not be sent to the translation provider',
  translation_failed: 'The translation provider could not translate this text',
  translation_not_needed: 'There is nothing to translate',
  guardian_required: 'A patient under 18 needs at least one legal guardian contact',
  next_step_required: 'Every active patient needs an open next step',
  invalid_transition: 'This status change is not allowed',
  specialty_forbidden: 'You can only edit the tabs of your own specialties',
  not_author: 'Only the author can edit this note',
  invalid_link: 'Invalid link',
  no_recipients: 'No contact of the selected patients can receive this message',
};

export interface AppErrorOptions {
  status: number;
  code: string;
  title?: string;
  detail?: string;
  /** Key under `errors:details.*`; rendered as `detail` in the request locale. */
  detailKey?: string;
  detailParams?: MessageParams;
  errors?: FieldError[];
  /** Extra response headers, e.g. `Retry-After`. */
  headers?: Record<string, string>;
  cause?: unknown;
}

export class AppError extends Error {
  override readonly name = 'AppError';
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string | undefined;
  readonly detailKey: string | undefined;
  readonly detailParams: MessageParams | undefined;
  readonly errors: FieldError[] | undefined;
  readonly headers: Record<string, string> | undefined;

  constructor(options: AppErrorOptions) {
    const title = options.title ?? PROBLEM_TITLES[options.code] ?? options.code;
    super(options.detail ?? title, { cause: options.cause });
    this.status = options.status;
    this.code = options.code;
    this.title = title;
    this.detail = options.detail;
    this.detailKey = options.detailKey;
    this.detailParams = options.detailParams;
    this.errors = options.errors;
    this.headers = options.headers;
  }

  toProblem(requestId: string, instance: string): Problem {
    const problem: Problem = {
      type: `${PROBLEM_TYPE_BASE}${this.code}`,
      title: this.title,
      status: this.status,
      code: this.code,
      requestId,
      instance,
    };
    if (this.detail !== undefined) problem.detail = this.detail;
    if (this.errors !== undefined) {
      problem.errors = this.errors.map(({ path, code, message }) => ({ path, code, message }));
    }
    return problem;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

/** Maps a `TenantDbManager` gate failure to the Problem of spec §6.3. */
export function tenantUnavailable(err: TenantUnavailableError): AppError {
  switch (err.reason) {
    case 'not_found':
      return new AppError({ status: 404, code: 'tenant_not_found', cause: err });
    case 'suspended':
      return new AppError({ status: 423, code: 'tenant_suspended', cause: err });
    case 'provisioning':
    case 'deleting':
    case 'schema_behind':
    case 'no_database':
      return new AppError({
        status: 503,
        code: 'tenant_unavailable',
        detail: err.reason.replace('_', ' '),
        headers: { 'retry-after': '30' },
        cause: err,
      });
  }
}
