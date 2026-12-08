import { documentTitle } from './dom.js';

function splitHash(hash) {
  const raw = String(hash || '').replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = pathPart.replace(/\/+$/, '') || '/';
  const query = {};
  for (const [key, value] of new URLSearchParams(queryPart)) query[key] = value;
  return { path, query, raw };
}

function matchPath(pattern, path) {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params = {};
  for (let i = 0; i < patternParts.length; i += 1) {
    const expect = patternParts[i];
    const actual = pathParts[i];
    if (expect.startsWith(':')) params[expect.slice(1)] = decodeURIComponent(actual);
    else if (expect !== actual) return null;
  }
  return params;
}

export function createRouter({ routes, outlet, fallback, guard, onBusy, scrollTop = true }) {
  let cleanup = null;
  let renderToken = 0;
  let started = false;

  function findRoute(path) {
    for (const route of routes) {
      const params = matchPath(route.path, path);
      if (params) return { route, params };
    }
    return null;
  }

  function navigate(path, { replace = false } = {}) {
    const target = path.startsWith('#') ? path : `#${path}`;
    if (replace) history.replaceState(null, '', target);
    else location.hash = target;
    if (replace) render();
  }

  async function render() {
    const token = ++renderToken;
    const { path, query } = splitHash(location.hash);
    const found = findRoute(path);
    const ctx = { path, query, params: found?.params || {}, navigate };

    try {
      cleanup?.();
      cleanup = null;
    } catch (error) {
      console.error('route cleanup', error);
    }

    if (typeof onBusy === 'function') onBusy(true);
    try {
      if (!found) {
        const node = await fallback(ctx);
        if (token !== renderToken) return;
        mountNode(node, 'Halaman tidak ditemukan');
        return;
      }

      if (found.route.guard && typeof guard === 'function') {
        const blocked = await guard(found.route.guard, { ...ctx, route: found.route });
        if (token !== renderToken) return;
        if (blocked) {
          mountNode(blocked, found.route.title);
          return;
        }
      }

      const module = await found.route.page();
      if (token !== renderToken) return;
      const renderer = module.render || module.default;
      const result = await renderer(ctx);
      if (token !== renderToken) return;

      if (result && typeof result === 'object' && !(result instanceof Node)) {
        mountNode(result.node, result.title || found.route.title);
        cleanup = typeof result.cleanup === 'function' ? result.cleanup : null;
      } else {
        mountNode(result, found.route.title);
      }
    } catch (error) {
      if (token !== renderToken) return;
      console.error('route render', error);
      const node = errorPage(error);
      mountNode(node, 'Terjadi kesalahan');
    } finally {
      if (token === renderToken && typeof onBusy === 'function') onBusy(false);
    }
  }

  function mountNode(node, title) {
    outlet.replaceChildren(node || document.createTextNode(''));
    const heading = title ? `${title} · PinjamPakai` : null;
    documentTitle(heading || 'Jelajah');
    if (scrollTop) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    window.dispatchEvent(new CustomEvent('pp:route', { detail: splitHash(location.hash) }));
  }

  function start() {
    if (started) return;
    started = true;
    window.addEventListener('hashchange', render);
    if (!location.hash) history.replaceState(null, '', '#/');
    render();
  }

  return { start, render, navigate, current: () => splitHash(location.hash) };
}

function errorPage(error) {
  const wrap = document.createElement('div');
  wrap.className = 'container page';
  const box = document.createElement('div');
  box.className = 'pp-empty';

  const code = document.createElement('div');
  code.className = 'pp-error-page__code';
  code.textContent = '!';

  const title = document.createElement('h2');
  title.textContent = 'Halaman gagal dimuat';

  const message = document.createElement('p');
  message.textContent =
    error?.message || 'Terjadi kesalahan tak terduga. Coba muat ulang halaman.';

  const actions = document.createElement('div');
  actions.className = 'pp-empty__actions';
  const retry = document.createElement('button');
  retry.className = 'pp-btn pp-btn--primary';
  retry.textContent = 'Muat ulang';
  retry.addEventListener('click', () => location.reload());
  const home = document.createElement('a');
  home.className = 'pp-btn pp-btn--secondary';
  home.href = '#/';
  home.textContent = 'Ke jelajah';
  actions.append(retry, home);

  box.append(code, title, message, actions);
  wrap.appendChild(box);
  return wrap;
}
