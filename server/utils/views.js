import { publicUser } from '../services/mappers.js';

export function publicView(row) {
  return publicUser(row);
}

export function privateView(row) {
  if (!row) return null;
  return {
    ...publicUser(row),
    email: row.email,
    phone: row.phone,
    role: row.role,
    status: row.status,
    bio: row.bio || '',
    created_at: row.created_at,
  };
}
