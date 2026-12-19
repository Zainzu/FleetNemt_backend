import { randomInt } from 'crypto';

// No look-alike characters (0/O, 1/l/I), so it's easy to type from the email.
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** A random temporary password (12 characters by default). */
export function generateTempPassword(length = 12): string {
  return Array.from({ length }, () => CHARS[randomInt(CHARS.length)]).join('');
}
