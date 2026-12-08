import { el } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { authApi } from '../core/api.js';
import { getState, loadSession, isAuthed } from '../core/store.js';
import { toast, setButtonBusy, alert } from '../components/ui.js';
import { authFrame, passwordField, formError, field } from './authShared.js';
import { textInput, selectInput } from './formHelpers.js';

export async function render() {
  if (isAuthed()) {
    setTimeout(() => { location.hash = '/dashboard'; }, 0);
    return { node: el('div', { class: 'container page' }), title: 'Daftar' };
  }

  const blocks = getState().blocks || [];
  const name = textInput('name', { placeholder: 'Nama lengkap', autocomplete: 'name', required: true });
  const email = textInput('email', { type: 'email', placeholder: 'nama@warga.id', autocomplete: 'email', required: true });
  const block = selectInput(
    'block_id',
    [
      { value: '', label: 'Pilih blok tempat tinggal', disabled: true },
      ...blocks.map((row) => ({ value: row.id, label: row.name })),
    ],
    getState().user?.block_id || '',
  );
  const password = passwordField('Kata sandi', 'password', 'new-password');
  const confirm = passwordField('Ulangi kata sandi', 'confirm_password', 'new-password');
  const terms = el('input', { type: 'checkbox', required: true });

  const adminToggle = el('input', { type: 'checkbox' });
  const adminCode = textInput('admin_code', { placeholder: 'Kode dari pengurus RT', autocomplete: 'off' });
  const adminWrap = el('div', { style: { display: 'none', marginTop: '12px' } }, field('Kode admin komunitas', adminCode, 'admin_code'));
  adminToggle.addEventListener('change', () => {
    adminWrap.style.display = adminToggle.checked ? 'block' : 'none';
  });

  const submit = el(
    'button',
    { class: 'pp-btn pp-btn--primary pp-btn--block pp-btn--lg', type: 'submit' },
    icon('user', { size: 16 }),
    el('span', { text: 'Buat akun' }),
  );

  const form = el(
    'form',
    {
      class: 'pp-stack',
      novalidate: true,
      onsubmit: async (event) => {
        event.preventDefault();
        const errors = [];
        if (name.value.trim().length < 2) errors.push(['name', 'Nama minimal 2 karakter.', name]);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) errors.push(['email', 'Format email tidak valid.', email]);
        if (!block.value) errors.push(['block_id', 'Pilih blok tempat tinggalmu.', block]);
        if (password.input.value.length < 8) errors.push(['password', 'Kata sandi minimal 8 karakter.', password.input]);
        if (password.input.value !== confirm.input.value) errors.push(['confirm_password', 'Kata sandi tidak sama.', confirm.input]);
        if (!terms.checked) errors.push(['terms', 'Kamu perlu menyetujui aturan komunitas.', terms]);

        form.querySelectorAll('.pp-error-text').forEach((node) => { node.textContent = ''; });
        form.querySelectorAll('.pp-field.is-invalid').forEach((node) => node.classList.remove('is-invalid'));
        for (const [key, message, input] of errors) {
          formError(form.querySelector(`[data-error-for="${key}"]`), message, input);
        }
        if (errors.length) return;

        setButtonBusy(submit, true);
        try {
          await authApi.register({
            name: name.value.trim(),
            email: email.value.trim(),
            password: password.input.value,
            block_id: block.value,
            role: adminToggle.checked ? 'admin' : 'warga',
            admin_code: adminToggle.checked ? adminCode.value.trim() : undefined,
          });
          await loadSession({ force: true });
          location.hash = '/dashboard';
          toast({ title: 'Akun berhasil dibuat', body: 'Selamat datang di komunitas!', tone: 'success' });
        } catch (error) {
          if (error.details?.field) {
            const key = error.details.field;
            formError(form.querySelector(`[data-error-for="${key}"]`), error.message);
          }
          toast({ title: 'Gagal mendaftar', body: error.message, tone: 'error' });
        } finally {
          setButtonBusy(submit, false);
        }
      },
    },
    field('Nama lengkap', name, 'name', { required: true }),
    field('Email', email, 'email', { required: true }),
    field('Blok tempat tinggal', block, 'block_id', { required: true, hint: 'Untuk jarak & antrean' }),
    el('div', { class: 'pp-two-col' }, password.wrapper, confirm.wrapper),
    el(
      'div',
      {},
      el('label', { class: 'pp-check' }, terms, el('span', { text: 'Saya menyetujui aturan penggunaan barang komunitas dan menjaga privasi tetangga.' })),
      el('span', { class: 'pp-error-text', 'data-error-for': 'terms' }),
    ),
    el('div', {}, el('label', { class: 'pp-check' }, adminToggle, el('span', { text: 'Daftar sebagai admin RT/RW (perlu kode undangan)' })), adminWrap),
    submit,
  );

  const bottom = el(
    'div',
    { class: 'pp-stack', style: { gap: '12px' } },
    el('p', { class: 'pp-auth__alt' }, 'Sudah punya akun? ', el('a', { href: '#/masuk', text: 'Masuk' })),
    el('p', { class: 'pp-auth__legal', text: 'Email, nomor telepon, dan alamatmu tidak ditampilkan ke warga lain. Hanya dibuka setelah pemilik menyetujui permintaan kontak.' }),
  );

  const note = blocks.length
    ? null
    : alert({ tone: 'warn', title: 'Blok belum tersedia', body: 'Hubungi admin RT agar menambahkan blok komunitas terlebih dahulu.' });

  return {
    node: authFrame({
      title: 'Daftar jadi warga',
      sub: 'Gratis, tanpa iklan. Mulai pinjam atau pinjamkan barang dalam hitungan menit.',
      form,
      bottom,
      note,
    }),
    title: 'Daftar',
  };
}
