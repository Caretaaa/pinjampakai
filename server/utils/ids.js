import crypto from 'node:crypto';

/** ID singkat yang mudah dibaca di log, mis. itm_9f3a1c2b7d4e5f60 */
export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function newToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}
