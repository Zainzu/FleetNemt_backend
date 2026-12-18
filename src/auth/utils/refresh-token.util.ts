import { isUUID } from 'class-validator';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ParsedRefreshToken } from '../types/parsed-refresh-token';

/*
 * A refresh token is "<sessionId>.<secret>".
 * The session id says which row to look up; only SHA-256(secret) is stored,
 * so a leaked database doesn't leak usable tokens.
 */

export function generateSecret(): string {
  return randomBytes(48).toString('base64url');
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** Constant-time comparison, so the check doesn't leak how many bytes matched. */
export function secretMatches(storedHash: string, secret: string): boolean {
  const stored = Buffer.from(storedHash, 'hex');
  const given = Buffer.from(hashSecret(secret), 'hex');
  return stored.length === given.length && timingSafeEqual(stored, given);
}

export function formatRefreshToken(sessionId: string, secret: string): string {
  return `${sessionId}.${secret}`;
}

export function parseRefreshToken(
  raw: string | undefined,
): ParsedRefreshToken | null {
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot === -1) return null;

  const sessionId = raw.slice(0, dot);
  const secret = raw.slice(dot + 1);
  if (!isUUID(sessionId) || !secret) return null;

  return { sessionId, secret };
}
