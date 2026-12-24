import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/*
 * AES-256-GCM, stored as "<iv>.<tag>.<text>" in base64url. The user id is authenticated with it, so a
 * secret copied to another user's row doesn't open.
 */

export function encryptSecret(
  text: string,
  keyHex: string,
  userId: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  cipher.setAAD(Buffer.from(userId));
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data]
    .map((part) => part.toString('base64url'))
    .join('.');
}

/** Throws if the key, the user or the stored value isn't the original one. */
export function decryptSecret(
  stored: string,
  keyHex: string,
  userId: string,
): string {
  const [iv, tag, data] = stored
    .split('.')
    .map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(keyHex, 'hex'),
    iv,
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    'utf8',
  );
}
