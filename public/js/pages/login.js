import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { authApi } from '../core/api.js';
import { loadSession, isAuthed } from '../core/store.js';
import { toast, setButtonBusy, alert } from '../components/ui.js';
import { authFrame, passwordField, formError, field } from './authShared.js';
import { textInput } from './formHelpers.js';
import { openForgotPassword } from './forgotPassword.js';

export async function render(ctx) {
  if (isAuthed()) {
    setTimeout(() => { location.hash = '/dashboard'; }, 0);
    return { node: el('div', { class: 'container page' }), title: 'Masuk' };
  }

  const email = textInput('email', {
    type: 'email',
    placeholder: 'nama@warga.id',
    autocomplete: 'email',
    required: true,
  });
  const password = passwordField('Kata sandi', 'password', 'current-password');
  const submit = el(
    'button',
    { class: 'pp-btn pp-btn--primary pp-btn--block pp-btn--lg', type: 'submit' },
    icon('lock', { size: 16 }),
    el('span', { text: 'Masuk' }),
  );

  const form = el(
    'form',
    {
      class: 'pp-stack',
      novalidate: true,
      onsubmit: async (event) => {
        event.preventDefault();
        formError(form.querySelector('[data-error-for="email"]'), '');
        formError(form.querySelector('[data-error-for="password"]'), '');
        setButtonBusy(submit, true);
        try {
          await authApi.login(email.value.trim(), password.input.value);
          await loadSession({ force: true });
          const next = ctx.query.next;
          location.hash = typeof next === 'string' && next.startsWith('/') ? next : '/dashboard';
          toast({ title: 'Selamat datang kembali!', tone: 'success' });
        } catch (error) {
          if (error.code === 'INVALID_CREDENTIALS') {
            formError(form.querySelector('[data-error-for="password"]'), error.message, password.input);
          } else {
            toast({ title: 'Gagal masuk', body: error.message, tone: 'error' });
          }
        } finally {
          setButtonBusy(submit, false);
        }
      },
    },
    field('Email', email, 'email', { required: true }),
    password.wrapper,
    el(
      'div',
      { style: { marginTop: '-6px' } },
      el('button', {
        class: 'pp-auth-forgot',
        type: 'button',
        onclick: () => openForgotPassword(email.value.trim(), (resolvedEmail) => {
          if (resolvedEmail) email.value = resolvedEmail;
          password.input.focus();
        }),
      }, 'Lupa kata sandi?'),
    ),
    submit,
  );

  const demoBox = el('div', { class: 'pp-auth-demo' });

  const bottom = el(
    'div',
    { class: 'pp-stack', style: { gap: '12px' } },
    el('p', {
      class: 'pp-auth__alt',
    }, 'Belum punya akun? ', el('a', { href: '#/daftar', text: 'Daftar gratis' })),
    el('p', {
      class: 'pp-auth__legal',
      text: 'Dengan masuk, kamu menyetujui penggunaan data sesuai kebijakan privasi komunitas.',
    }),
  );

  const node = authFrame({
    title: 'Masuk ke PinjamPakai',
    sub: 'Kelola pinjaman, antrean, dan barang milikmu dalam satu tempat.',
    form,
    bottom,
    note: demoBox,
  });

  authApi
    .demoAccounts()
    .then((data) => {
      if (!data.accounts?.length) return;
      demoBox.replaceChildren(
        el('strong', { text: 'Akun demo (kata sandi: demo1234)' }),
        ...data.accounts.map((account) =>
          el(
            'button',
            {
              class: 'pp-auth-demo__row',
              type: 'button',
              style: { width: '100%', border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'inherit', textAlign: 'left' },
              title: 'Klik untuk mengisi',
              onclick: () => {
                email.value = account.email;
                password.input.value = data.password;
                email.focus();
              },
            },
            el('code', { text: account.email }),
            el('span', { text: `· ${account.role === 'admin' ? 'admin' : account.role === 'warga' ? 'warga' : account.role}` }),
          ),
        ),
      );
    })
    .catch(() => {});

  return { node, title: 'Masuk' };
}
