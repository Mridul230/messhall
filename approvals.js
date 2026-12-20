import { createHash, randomBytes } from 'node:crypto';

export function approvalId(name, email, key) {
  const normalized = [name.trim(), email.toLowerCase(), key.trim()];
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

export function issue(name, email) {
  const key = randomBytes(24).toString('base64url');
  return { key, id: approvalId(name, email, key) };
}

export function approvedId(name, email, key) {
  if (typeof key !== 'string' || !key.trim()) return null;
  const id = approvalId(name, email, key);
  return (process.env.ORG_APPROVALS || '').split(',').some(item => item.trim() === id) ? id : null;
}
