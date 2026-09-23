/**
 * MFA mechanics (spec §9.4, §9.5): TOTP with `otpauth` (secret encrypted at rest, one-step
 * replay protection), one-time codes delivered by email or through the `MfaSender`, and
 * recovery codes. Routes and the login flow compose these; nothing here sets cookies.
 */
import { randomInt } from 'node:crypto';

import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';

import {
  aad,
  decrypt,
  encrypt,
  isCurrent,
  randomToken,
  sha256,
  timingSafeEqual,
  type KeyProvider,
} from '@mjolnir/crypto';
import type { Db } from '@mjolnir/db';
import type { MfaPolicy, MfaState } from '@mjolnir/schemas';

import {
  countUnusedRecoveryCodes,
  findActiveChallenge,
  listMfaMethods,
  maskDestination,
  replaceChallenge,
  replaceRecoveryCodes,
  updateChallenge,
  updateMfaMethod,
  type MfaMethodRow,
  type MfaPurpose,
} from './repository.js';
import { isAdminGrant } from '../../lib/permissions.js';

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accepted drift, in steps, on each side of the current one. */
export const TOTP_WINDOW = 1;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const RECOVERY_CODE_COUNT = 10;

const SECRET_TABLE = 'mfa_methods';
const SECRET_COLUMN = 'secret_enc';

// --- TOTP -----------------------------------------------------------------------------------

export function newTotpSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

export function encryptTotpSecret(keys: KeyProvider, methodId: string, base32: string): string {
  return encrypt(keys, base32, aad(SECRET_TABLE, SECRET_COLUMN, methodId));
}

function decryptTotpSecret(keys: KeyProvider, method: MfaMethodRow): string {
  if (!method.secretEnc) throw new Error(`mfa method ${method.id} has no secret`);
  return decrypt(keys, method.secretEnc, aad(SECRET_TABLE, SECRET_COLUMN, method.id));
}

/**
 * Re-encrypts a method's TOTP secret if it's still on a retired key (spec §14.4). Returns `null`
 * when the method has no secret or it's already current — the caller writes back the result via
 * `updateMfaMethod`.
 */
export function rotateTotpSecret(keys: KeyProvider, method: MfaMethodRow): string | null {
  if (!method.secretEnc || isCurrent(keys, method.secretEnc)) return null;
  const base32 = decryptTotpSecret(keys, method);
  return encryptTotpSecret(keys, method.id, base32);
}

function totpFor(base32: string, issuer: string, label: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer,
    label,
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(base32),
  });
}

export interface TotpEnrolment {
  uri: string;
  qrDataUrl: string;
  manualKey: string;
}

export async function totpEnrolment(
  base32: string,
  issuer: string,
  label: string,
): Promise<TotpEnrolment> {
  const uri = totpFor(base32, issuer, label).toString();
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 240 });
  return { uri, qrDataUrl, manualKey: base32.replace(/(.{4})/g, '$1 ').trim() };
}

/**
 * Validates a TOTP code within ±`TOTP_WINDOW` steps and records the accepted step so that the
 * same code (or an older one) cannot be replayed. Returns whether the code was accepted.
 */
export async function verifyTotp(
  db: Db,
  keys: KeyProvider,
  method: MfaMethodRow,
  code: string,
  now: Date,
): Promise<boolean> {
  const totp = totpFor(decryptTotpSecret(keys, method), 'mjolnir', method.userId);
  const timestamp = now.getTime();
  const delta = totp.validate({ token: code.replace(/\s+/g, ''), timestamp, window: TOTP_WINDOW });
  if (delta === null) return false;
  const step = Math.floor(timestamp / 1000 / TOTP_PERIOD_SECONDS) + delta;
  if (method.lastUsedStep !== null && step <= method.lastUsedStep) return false;
  await updateMfaMethod(db, method.id, { lastUsedStep: step });
  return true;
}

// --- one-time codes (email, whatsapp) -------------------------------------------------------

export function newOtpCode(): string {
  return randomInt(0, 10 ** TOTP_DIGITS)
    .toString()
    .padStart(TOTP_DIGITS, '0');
}

export interface IssuedChallenge {
  id: string;
  code: string;
  expiresAt: Date;
}

/** Creates the single active challenge of `purpose` for the user; the caller delivers the code. */
export async function issueChallenge(
  db: Db,
  method: MfaMethodRow,
  purpose: MfaPurpose,
  now: Date,
): Promise<IssuedChallenge> {
  const code = newOtpCode();
  const row = await replaceChallenge(db, {
    userId: method.userId,
    methodId: method.id,
    codeHash: sha256(code),
    purpose,
    expiresAt: new Date(now.getTime() + OTP_TTL_MINUTES * 60_000),
  });
  return { id: row.id, code, expiresAt: row.expiresAt };
}

export type OtpOutcome = 'ok' | 'invalid' | 'no_challenge';

/** Checks a delivered code against the active challenge; five failures consume it (spec §9.4). */
export async function verifyOtp(
  db: Db,
  method: MfaMethodRow,
  purpose: MfaPurpose,
  code: string,
  now: Date,
): Promise<OtpOutcome> {
  const challenge = await findActiveChallenge(db, method.userId, method.id, purpose, now);
  if (!challenge) return 'no_challenge';
  if (timingSafeEqual(sha256(code.replace(/\s+/g, '')), challenge.codeHash)) {
    await updateChallenge(db, challenge.id, { consumedAt: now });
    return 'ok';
  }
  const attempts = challenge.attempts + 1;
  await updateChallenge(db, challenge.id, {
    attempts,
    consumedAt: attempts >= OTP_MAX_ATTEMPTS ? now : null,
  });
  return 'invalid';
}

// --- recovery codes -------------------------------------------------------------------------

/** `xxxxx-xxxxx` from a base64url token, lowercased for easier typing. */
function formatRecoveryCode(): string {
  const raw = randomToken(8)
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
    .padEnd(10, '0')
    .slice(0, 10);
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

export const normalizeRecoveryCode = (code: string) =>
  code.trim().toLowerCase().replace(/[\s-]/g, '');

export async function generateRecoveryCodes(db: Db, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, formatRecoveryCode);
  await replaceRecoveryCodes(
    db,
    userId,
    codes.map((code) => sha256(normalizeRecoveryCode(code))),
  );
  return codes;
}

// --- state ----------------------------------------------------------------------------------

export function enrolmentRequired(policy: MfaPolicy, permissions: ReadonlySet<string>): boolean {
  return policy === 'required_all' || (policy === 'required_admins' && isAdminGrant(permissions));
}

export async function mfaState(
  db: Db,
  userId: string,
  policy: MfaPolicy,
  permissions: ReadonlySet<string>,
): Promise<MfaState> {
  const methods = (await listMfaMethods(db, userId)).filter((method) => method.verifiedAt !== null);
  const recovery = await countUnusedRecoveryCodes(db, userId);
  return {
    methods: methods.map((method) => ({
      id: method.id,
      type: method.type,
      destination: maskDestination(method.type, method.destination),
      isPrimary: method.isPrimary,
    })),
    enrollmentRequired: methods.length === 0 && enrolmentRequired(policy, permissions),
    policy,
    hasRecoveryCodes: recovery > 0,
  };
}
