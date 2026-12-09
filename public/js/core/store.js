import { authApi, meApi } from './api.js';

const BLOCK_KEY = 'pp_block_id';

function storedBlock() {
  try { return sessionStorage.getItem(BLOCK_KEY); } catch { return null; }
}

function saveBlock(id) {
  try { sessionStorage.setItem(BLOCK_KEY, id); } catch { /* pilihan hanya untuk tab ini */ }
}

const state = {
  ready: false,
  loading: false,
  user: null,
  blocks: [],
  categories: [],
  community: null,
  unread: 0,
  selectedBlockId: storedBlock(),
};

const listeners = new Set();
let sessionPromise = null;

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(reason) {
  for (const listener of listeners) {
    try {
      listener(state, reason);
    } catch (error) {
      console.error('store listener', error);
    }
  }
}

export async function loadSession({ force = false } = {}) {
  if (sessionPromise && !force) return sessionPromise;
  state.loading = true;
  sessionPromise = authApi
    .me()
    .then((data) => {
      state.user = data?.user || null;
      state.blocks = Array.isArray(data?.blocks) ? data.blocks : [];
      state.community = data?.community || null;
      state.unread = Number(data?.unread_notifications || 0);
      state.ready = true;
      state.loading = false;
      syncSelectedBlock();
      emit('session');
      return state;
    })
    .catch((error) => {
      state.loading = false;
      state.ready = true;
      emit('session');
      throw error;
    })
    .finally(() => {
      sessionPromise = null;
    });
  return sessionPromise;
}

export function clearSession() {
  state.user = null;
  state.unread = 0;
  emit('session');
}

export function setUnread(count) {
  state.unread = Math.max(0, Number(count || 0));
  emit('unread');
}

export async function refreshUnread() {
  if (!state.user) return;
  try {
    const data = await meApi.unreadCount();
    setUnread(data?.unread || 0);
  } catch {
    /* diamkan — badge notifikasi tidak kritis */
  }
}

export function setCategories(categories) {
  state.categories = Array.isArray(categories) ? categories : [];
  emit('categories');
}

export function isAuthed() {
  return Boolean(state.user);
}

export function isAdmin() {
  return state.user?.role === 'admin';
}

export function blockById(id) {
  return state.blocks.find((block) => block.id === id) || null;
}

export function blockName(id) {
  return blockById(id)?.name || 'Lokasi belum diatur';
}

function syncSelectedBlock() {
  const exists = state.blocks.some((block) => block.id === state.selectedBlockId);
  if (!exists) {
    state.selectedBlockId = state.user?.block_id || state.blocks[0]?.id || null;
    if (state.selectedBlockId) saveBlock(state.selectedBlockId);
  }
}

export function selectedBlockId() {
  return (
    state.selectedBlockId ||
    state.user?.block_id ||
    null
  );
}

export function setSelectedBlock(id) {
  if (!id) return;
  state.selectedBlockId = id;
  saveBlock(id);
  emit('block');
}

export function selectedBlockLabel() {
  const id = selectedBlockId();
  const block = blockById(id);
  if (!block) return 'Pilih lokasi';
  const short = block.name.split('—').pop().trim();
  return short || block.name;
}

export function communityName() {
  return state.community?.name || 'Perumahan Sukamaju';
}

export function authNextPath() {
  const path = location.hash.replace(/^#/, '') || '/';
  return path.startsWith('/masuk') || path.startsWith('/daftar')
    ? '/dashboard'
    : path;
}
