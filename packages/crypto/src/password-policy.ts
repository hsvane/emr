/**
 * Password policy (spec §14.3): minimum length 12, not in the offline breached-password bloom
 * filter, not equal to the user's email. No composition rules. The check returns a code the
 * API maps to a `password_policy` problem and the panel translates.
 */
import { BloomFilter } from './bloom.js';
import breached from './breached-passwords.json' with { type: 'json' };
import { hashPassword } from './password.js';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

export type PasswordPolicyViolation = 'too_short' | 'too_long' | 'breached' | 'equals_email';

let filter: BloomFilter | undefined;

function breachedFilter(): BloomFilter {
  filter ??= BloomFilter.deserialize(breached);
  return filter;
}

/** Whether the password appears in the shipped breached list (case-insensitive). */
export function isBreachedPassword(password: string): boolean {
  return breachedFilter().has(password.toLowerCase());
}

export function checkPasswordPolicy(
  password: string,
  context: { email?: string } = {},
): PasswordPolicyViolation | null {
  if (password.length < PASSWORD_MIN_LENGTH) return 'too_short';
  if (password.length > PASSWORD_MAX_LENGTH) return 'too_long';
  if (context.email && password.toLowerCase() === context.email.trim().toLowerCase()) {
    return 'equals_email';
  }
  if (isBreachedPassword(password)) return 'breached';
  return null;
}

let dummy: Promise<string> | undefined;

/**
 * A real Argon2id hash of a random password, computed once per process. Login verifies unknown
 * users against it so that the response time does not reveal whether the email exists.
 */
export function dummyPasswordHash(): Promise<string> {
  dummy ??= hashPassword(`dummy-${Math.random().toString(36)}-${Date.now()}`);
  return dummy;
}
