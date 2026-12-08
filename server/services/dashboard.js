import { query } from '../db/index.js';
import { addDaysISO, lastMonths, monthLabel, todayISO } from '../utils/dates.js';
import { loadCategoryData } from './categories.js';
import { listMyItems } from './items.js';
import { listIncomingRequests, listMyRequests, getMyQueue } from './requests.js';
import { getUndoState } from './undo.js';
import { unreadCount } from './notifications.js';

const USER_LOAN_SCOPE = '(l.borrower_id = $1 OR l.owner_id = $1)';

async function activeLoans(userId, role) {
  const column = role === 'owner' ? 'l.owner_id' : 'l.borrower_id';
  return query(
    `SELECT l.*, i.name AS item_name, i.photos AS item_photos,
            ou.name AS owner_name, bu.name AS borrower_name,
            ob.name AS owner_block, bb.name AS borrower_block
     FROM loans l
     JOIN items i ON i.id = l.item_id
     JOIN users ou ON ou.id = l.owner_id
     JOIN users bu ON bu.id = l.borrower_id
     LEFT JOIN blocks ob ON ob.id = ou.block_id
     LEFT JOIN blocks bb ON bb.id = bu.block_id
     WHERE l.status = 'active' AND ${column} = $1
     ORDER BY l.end_date ASC`,
    [userId],
  );
}

function mapLoan(row, today) {
  return {
    id: row.id,
    item: {
      id: row.item_id,
      name: row.item_name,
      photos: typeof row.item_photos === 'string' ? JSON.parse(row.item_photos) : row.item_photos,
    },
    owner: { id: row.owner_id, name: row.owner_name, block_name: row.owner_block },
    borrower: { id: row.borrower_id, name: row.borrower_name, block_name: row.borrower_block },
    start_date: row.start_date,
    end_date: row.end_date,
    returned_at: row.returned_at,
    status: row.status,
    late_days: Number(row.late_days || 0),
    is_overdue: row.status === 'active' && row.end_date < today,
    days_left: Math.round(
      (new Date(`${row.end_date}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000,
    ),
  };
}

export async function getSummary(user) {
  const today = todayISO();
  const soon = addDaysISO(today, 3);

  const [
    owned,
    borrowedOut,
    incoming,
    incomingReady,
    myPending,
    myQueue,
    borrowingActive,
    overdue,
    dueSoon,
    monthly,
    categoryRows,
    activity,
    undo,
    unread,
  ] = await Promise.all([
    query(`SELECT COUNT(*)::int AS c FROM items WHERE owner_id = $1 AND moderation_status = 'active'`, [user.id]),
    query(`SELECT COUNT(*)::int AS c FROM loans WHERE owner_id = $1 AND status = 'active'`, [user.id]),
    query(`SELECT COUNT(*)::int AS c FROM borrow_requests WHERE owner_id = $1 AND status = 'pending'`, [user.id]),
    query(`SELECT COUNT(*)::int AS c FROM borrow_requests WHERE owner_id = $1 AND status = 'ready'`, [user.id]),
    query(
      `SELECT COUNT(*)::int AS c FROM borrow_requests WHERE borrower_id = $1
       AND status IN ('pending','queued','ready')`,
      [user.id],
    ),
    query(
      `SELECT COUNT(*)::int AS c FROM queue_entries WHERE user_id = $1
       AND status IN ('waiting','next','ready')`,
      [user.id],
    ),
    query(`SELECT COUNT(*)::int AS c FROM loans WHERE borrower_id = $1 AND status = 'active'`, [user.id]),
    query(
      `SELECT COUNT(*)::int AS c FROM loans l WHERE ${USER_LOAN_SCOPE}
       AND l.status = 'active' AND l.end_date < $2`,
      [user.id, today],
    ),
    query(
      `SELECT COUNT(*)::int AS c FROM loans l WHERE ${USER_LOAN_SCOPE}
       AND l.status = 'active' AND l.end_date BETWEEN $2 AND $3`,
      [user.id, today, soon],
    ),
    query(
      `SELECT substr(l.created_at, 1, 7) AS month, COUNT(*)::int AS total
       FROM loans l WHERE ${USER_LOAN_SCOPE} GROUP BY 1`,
      [user.id],
    ),
    query(
      `SELECT c.id, c.name, c.parent_id, COUNT(l.id)::int AS total
       FROM loans l
       JOIN items i ON i.id = l.item_id
       JOIN categories c ON c.id = i.category_id
       GROUP BY c.id, c.name, c.parent_id`,
    ),
    query(
      `SELECT a.*, u.name AS actor_name FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.actor_id = $1 ORDER BY a.created_at DESC LIMIT 6`,
      [user.id],
    ),
    getUndoState(),
    unreadCount(user.id),
  ]);

  const { tree } = await loadCategoryData();
  const monthlyMap = new Map(monthly.map((row) => [row.month, Number(row.total)]));
  const months = lastMonths(6).map((month) => ({
    month,
    label: monthLabel(month),
    total: monthlyMap.get(month) || 0,
  }));

  // Agregasi ke kategori akar (rekursif) agar grafik mudah dibaca.
  const categoryMap = new Map();
  for (const row of categoryRows) {
    const path = tree.getPath(row.id);
    const root = path[0] || { id: row.id, name: row.name };
    const current = categoryMap.get(root.id) || { id: root.id, name: root.name, count: 0 };
    current.count += Number(row.total);
    categoryMap.set(root.id, current);
  }
  const categories = [...categoryMap.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  return {
    stats: {
      items_owned: Number(owned[0]?.c || 0),
      borrowed_out: Number(borrowedOut[0]?.c || 0),
      incoming_pending: Number(incoming[0]?.c || 0),
      incoming_ready: Number(incomingReady[0]?.c || 0),
      my_pending: Number(myPending[0]?.c || 0),
      my_queue: Number(myQueue[0]?.c || 0),
      borrowing_active: Number(borrowingActive[0]?.c || 0),
      overdue: Number(overdue[0]?.c || 0),
      due_soon: Number(dueSoon[0]?.c || 0),
    },
    monthly: months,
    categories,
    recent_activity: activity,
    undo,
    unread_notifications: unread,
    today,
    due_window_end: soon,
  };
}

export async function getOwnerPanel(user) {
  const today = todayISO();
  const [items, incoming, loansOut] = await Promise.all([
    listMyItems(user.id),
    listIncomingRequests(user.id),
    activeLoans(user.id, 'owner'),
  ]);
  return {
    items,
    incoming,
    loans_out: loansOut.map((row) => mapLoan(row, today)),
    today,
  };
}

export async function getBorrowerPanel(user) {
  const today = todayISO();
  const [requests, queue, loansIn] = await Promise.all([
    listMyRequests(user.id),
    getMyQueue(user.id),
    activeLoans(user.id, 'borrower'),
  ]);
  return {
    requests,
    queue,
    loans_in: loansIn.map((row) => mapLoan(row, today)),
    today,
  };
}

export async function getDeadlines(user) {
  const today = todayISO();
  const soon = addDaysISO(today, 7);
  const rows = await query(
    `SELECT l.*, i.name AS item_name, ou.name AS owner_name, bu.name AS borrower_name
     FROM loans l JOIN items i ON i.id = l.item_id
     JOIN users ou ON ou.id = l.owner_id JOIN users bu ON bu.id = l.borrower_id
     WHERE ${USER_LOAN_SCOPE} AND l.status = 'active' AND l.end_date <= $2
     ORDER BY l.end_date ASC`,
    [user.id, soon],
  );
  return rows.map((row) => ({
    ...mapLoan(row, today),
    side: row.owner_id === user.id ? 'owner' : 'borrower',
  }));
}
