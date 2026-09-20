/**
 * Password hashing (spec §14.3): Argon2id with 64 MiB memory, 3 iterations, parallelism 1.
 * Hashes carry their parameters, so changing them here only affects new hashes; `needsRehash`
 * lets the login flow upgrade old ones transparently.
 */
import { hash, verify } from '@node-rs/argon2';

export const PASSWORD_HASH_PARAMS = {
  // `Algorithm.Argon2id` is an ambient const enum (unusable with `verbatimModuleSyntax`); its value is 2.
  algorithm: 2,
  memoryCost: 64 * 1024,
  timeCost: 3,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, PASSWORD_HASH_PARAMS);
}

/** `false` for a malformed hash as well as for a wrong password; never throws on user input. */
export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password, PASSWORD_HASH_PARAMS);
  } catch {
    return false;
  }
}

/** Whether a stored hash was produced with parameters weaker than `PASSWORD_HASH_PARAMS`. */
export function needsRehash(hashed: string): boolean {
  const match = /^\$argon2id\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(hashed);
  if (!match) return true;
  return (
    Number(match[1]) < PASSWORD_HASH_PARAMS.memoryCost ||
    Number(match[2]) < PASSWORD_HASH_PARAMS.timeCost ||
    Number(match[3]) < PASSWORD_HASH_PARAMS.parallelism
  );
}
