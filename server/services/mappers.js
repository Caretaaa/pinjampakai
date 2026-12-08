/** Bentuk data publik pengguna — alamat, email, dan nomor telepon tidak pernah ikut. */
export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    avatar_url: row.avatar_url || null,
    rating: Number(row.rating ?? 5),
    review_count: Number(row.review_count ?? 0),
    block_id: row.block_id || null,
    block_name: row.block_name || null,
  };
}

export function parsePhotos(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function mapItem(row, extra = {}) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    condition: row.condition,
    availability: row.availability,
    max_days: Number(row.max_days),
    rules: row.rules || '',
    deposit: Number(row.deposit || 0),
    fee: Number(row.fee || 0),
    photos: parsePhotos(row.photos),
    is_verified: Boolean(row.is_verified),
    moderation_status: row.moderation_status,
    borrow_count: Number(row.borrow_count || 0),
    view_count: Number(row.view_count || 0),
    created_at: row.created_at,
    category: {
      id: row.category_id,
      name: row.category_name || null,
      slug: row.category_slug || null,
    },
    block: {
      id: row.block_id,
      name: row.block_name || null,
    },
    owner: publicUser({
      id: row.owner_id,
      name: row.owner_name,
      avatar_url: row.owner_avatar,
      rating: row.owner_rating,
      review_count: row.owner_reviews,
      block_id: row.block_id,
      block_name: row.block_name,
    }),
    ...extra,
  };
}
