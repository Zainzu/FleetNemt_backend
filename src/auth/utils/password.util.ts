import * as argon2 from 'argon2';

/** Hash of a throwaway password, created on first use. See verifyPassword. */
let timingHash: Promise<string> | undefined;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain);
}

/**
 * Checks a password against a stored hash.
 *
 * When there is no user (hash is null/undefined) it still runs a full argon2
 * verify against a throwaway hash and returns false. Otherwise "unknown email"
 * would answer in ~1 ms and "wrong password" in ~50 ms, and an attacker could
 * use that timing gap to find out which emails are registered.
 */
export async function verifyPassword(
  hash: string | null | undefined,
  plain: string,
): Promise<boolean> {
  if (!hash) {
    timingHash ??= argon2.hash('timing-equalizer');
    await argon2.verify(await timingHash, plain);
    return false;
  }
  return argon2.verify(hash, plain);
}
