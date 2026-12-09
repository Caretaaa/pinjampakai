/** Token disimpan di sessionStorage agar sesi tiap tab Chrome terpisah. */
const BASE = '/api';
const TOKEN_KEY = 'pp_session_token';
let temporaryToken = null;

function getAuthToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || temporaryToken; } catch { return temporaryToken; }
}

function setAuthToken(token) {
  temporaryToken = token || null;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* token sementara hanya bertahan sampai tab ditutup */ }
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'error', details = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

async function request(path, { method = 'GET', body, form, signal } = {}) {
  const init = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  };
  const token = getAuthToken();
  if (token) init.headers.Authorization = `Bearer ${token}`;
  if (form) {
    init.body = form;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${BASE}${path}`, init);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Tidak dapat menghubungi server. Periksa koneksimu.', {
      code: 'network',
    });
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!response.ok) {
    const info = data?.error;
    throw new ApiError(
      (typeof info === 'string' ? info : info?.message) ||
        `Permintaan gagal (${response.status}).`,
      {
        status: response.status,
        code: info?.code || 'error',
        details: info?.details || null,
      },
    );
  }
  return data;
}

export const api = {
  get: (path, query) => request(`${path}${buildQuery(query)}`),
  post: (path, body) => request(path, { method: 'POST', body: body ?? {} }),
  patch: (path, body) => request(path, { method: 'PATCH', body: body ?? {} }),
  delete: (path) => request(path, { method: 'DELETE' }),
  upload: (path, form) => request(path, { method: 'POST', form }),
};

export const authApi = {
  me: () => api.get('/auth/me'),
  login: async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    setAuthToken(data.token);
    return data;
  },
  register: async (payload) => {
    const data = await api.post('/auth/register', payload);
    setAuthToken(data.token);
    return data;
  },
  logout: async () => {
    setAuthToken(null);
    return api.post('/auth/logout');
  },
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (token, password) => api.post('/auth/reset-password', { token, password }),
  updateProfile: (payload) => api.patch('/auth/me', payload),
  demoAccounts: () => api.get('/auth/demo-accounts'),
};

export const catalogApi = {
  items: (params) => api.get('/items', params),
  item: (id) => api.get(`/items/${id}`),
  myItems: () => api.get('/items/mine'),
  createItem: (payload) => api.post('/items', payload),
  updateItem: (id, payload) => api.patch(`/items/${id}`, payload),
  deleteItem: (id) => api.delete(`/items/${id}`),
  itemQueue: (id) => api.get(`/items/${id}/queue`),
  requestContact: (id, message) => api.post(`/items/${id}/contact`, { message }),
  categories: () => api.get('/categories'),
  categoriesFor: (id) => api.get(`/categories/${id}/items`),
  blocks: () => api.get('/blocks'),
  community: () => api.get('/community'),
  nearby: (params) => api.get('/nearby', params),
  structures: () => api.get('/structures'),
};

export const requestApi = {
  create: (itemId, payload) => api.post(`/items/${itemId}/requests`, payload),
  mine: () => api.get('/requests/mine'),
  incoming: () => api.get('/requests/incoming'),
  approve: (id) => api.post(`/requests/${id}/approve`),
  reject: (id, reason) => api.post(`/requests/${id}/reject`, { reason }),
  cancel: (id) => api.post(`/requests/${id}/cancel`),
  confirm: (id) => api.post(`/requests/${id}/confirm`),
  createPayment: (id) => api.post(`/requests/${id}/payment`),
  payment: (id) => api.get(`/requests/${id}/payment`),
  refreshPayment: (orderId) => api.get(`/payments/order/${encodeURIComponent(orderId)}`),
  myQueue: () => api.get('/queue/mine'),
  returnLoan: (id) => api.post(`/loans/${id}/return`),
};

export const meApi = {
  summary: () => api.get('/dashboard/summary'),
  owner: () => api.get('/dashboard/owner'),
  borrower: () => api.get('/dashboard/borrower'),
  deadlines: () => api.get('/dashboard/deadlines'),
  history: (filter) => api.get('/history', { filter }),
  notifications: (limit) => api.get('/notifications', { limit }),
  unreadCount: () => api.get('/notifications/unread-count'),
  markRead: (id) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post('/notifications/read-all'),
  contacts: () => api.get('/contacts'),
  respondContact: (id, status) => api.post(`/contacts/${id}/respond`, { status }),
  inbox: () => api.get('/inbox'),
  conversation: (requestId) => api.get(`/inbox/${encodeURIComponent(requestId)}`),
  sendMessage: (requestId, body) => api.post(`/inbox/${encodeURIComponent(requestId)}`, { body }),
  report: (payload) => api.post('/reports', payload),
  undoState: () => api.get('/undo'),
  undo: () => api.post('/undo'),
};

export const adminApi = {
  overview: () => api.get('/admin/overview'),
  users: (params) => api.get('/admin/users', params),
  updateUser: (id, payload) => api.patch(`/admin/users/${id}`, payload),
  items: (params) => api.get('/admin/items', params),
  moderate: (id, action) => api.post(`/admin/items/${id}/moderate`, { action }),
  removeItem: (id) => api.delete(`/admin/items/${id}`),
  categories: () => api.get('/admin/categories'),
  createCategory: (payload) => api.post('/admin/categories', payload),
  updateCategory: (id, payload) => api.patch(`/admin/categories/${id}`, payload),
  deleteCategory: (id) => api.delete(`/admin/categories/${id}`),
  blocks: () => api.get('/admin/blocks'),
  createBlock: (payload) => api.post('/admin/blocks', payload),
  updateBlock: (id, payload) => api.patch(`/admin/blocks/${id}`, payload),
  deleteBlock: (id) => api.delete(`/admin/blocks/${id}`),
  edges: () => api.get('/admin/edges'),
  createEdge: (payload) => api.post('/admin/edges', payload),
  deleteEdge: (id) => api.delete(`/admin/edges/${id}`),
  reports: (status) => api.get('/admin/reports', { status }),
  resolveReport: (id, status) => api.patch(`/admin/reports/${id}`, { status }),
  logs: (params) => api.get('/admin/logs', params),
  settings: () => api.get('/admin/settings'),
  updateSettings: (payload) => api.patch('/admin/settings', payload),
  late: () => api.get('/admin/late'),
  undo: () => api.post('/admin/undo'),
};
