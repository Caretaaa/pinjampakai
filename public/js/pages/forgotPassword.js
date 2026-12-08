import { el, clear } from '../core/dom.js';
import { lucideIcon } from '../core/lucide.js';
import { authApi } from '../core/api.js';
import { openModal, toast, setButtonBusy, alert } from '../components/ui.js';
import { passwordField, field } from './authShared.js';
import { textInput } from './formHelpers.js';

/** Alur atur ulang kata sandi: minta kode → masukkan kode + kata sandi baru. */
export function openForgotPassword(initialEmail = '', onDone = null) {
  let step = 1;

  const emailInput = textInput('email', {
    type: 'email',
    placeholder: 'nama@warga.id',
    value: initialEmail || '',
    autocomplete: 'email',
  });
  const requestBtn = el('button', {
    class: 'pp-btn pp-btn--primary pp-btn--block',
    type: 'button',
  }, lucideIcon('mail', { size: 16 }), el('span', { text: 'Kirim kode reset' }));

  const tokenInput = textInput('token', {
    placeholder: 'Kode 24 karakter',
    autocomplete: 'one-time-code',
    value: '',
  });
  const newPassword = passwordField('Kata sandi baru', 'new_password', 'new-password');
  const confirmPassword = passwordField('Ulangi kata sandi baru', 'confirm_password', 'new-password');
  const resetBtn = el('button', {
    class: 'pp-btn pp-btn--primary pp-btn--block',
    type: 'button',
  }, lucideIcon('key', { size: 16 }), el('span', { text: 'Simpan kata sandi baru' }));

  const body = el('div', { class: 'pp-stack' });
  const foot = el('div', { class: 'pp-row pp-row--end', style: { gap: '8px' } });
  const closeBtn = el('button', {
    class: 'pp-btn pp-btn--ghost pp-btn--sm',
    type: 'button',
    text: 'Batal',
  });

  const modal = openModal({
    title: 'Lupa kata sandi?',
    subtitle: 'Kami bantu kamu masuk kembali ke akun komunitas.',
    body,
    footer: foot,
    onClose: () => {},
  });
  closeBtn.onclick = () => modal.close();
  foot.appendChild(closeBtn);

  function drawStep1() {
    step = 1;
    clear(body);
    clear(foot);
    foot.appendChild(closeBtn);
    foot.appendChild(requestBtn);
    body.append(
      alert({
        tone: 'info',
        title: 'Kode reset berlaku 30 menit',
        body: 'Masukkan email yang dipakai saat mendaftar. Kode hanya bisa dipakai sekali.',
      }),
      field('Email terdaftar', emailInput, 'email', { required: true }),
    );
  }

  function drawStep2(token, message) {
    step = 2;
    tokenInput.value = token || '';
    clear(body);
    clear(foot);
    foot.appendChild(closeBtn);
    foot.appendChild(resetBtn);
    body.append(
      alert({ tone: 'success', title: 'Kode siap dipakai', body: message || 'Masukkan kode reset dan kata sandi baru kamu.' }),
      field('Kode reset', tokenInput, 'token', { required: true }),
      newPassword.wrapper,
      confirmPassword.wrapper,
    );
  }

  requestBtn.onclick = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailInput.value.trim())) {
      emailInput.focus();
      toast({ title: 'Email tidak valid', tone: 'warn' });
      return;
    }
    setButtonBusy(requestBtn, true);
    try {
      const result = await authApi.forgotPassword(emailInput.value.trim());
      if (result.dev_token) drawStep2(result.dev_token, result.message);
      else {
        toast({ title: 'Permintaan diterima', body: result.message, tone: 'success' });
        modal.close();
      }
    } catch (error) {
      toastError(error);
    } finally {
      setButtonBusy(requestBtn, false);
    }
  };

  resetBtn.onclick = async () => {
    if (newPassword.input.value.length < 8) {
      newPassword.input.focus();
      toast({ title: 'Kata sandi minimal 8 karakter', tone: 'warn' });
      return;
    }
    if (newPassword.input.value !== confirmPassword.input.value) {
      confirmPassword.input.focus();
      toast({ title: 'Kata sandi tidak sama', tone: 'warn' });
      return;
    }
    setButtonBusy(resetBtn, true);
    try {
      const result = await authApi.resetPassword(
        tokenInput.value.trim(),
        newPassword.input.value,
      );
      toast({ title: 'Kata sandi diperbarui', body: result.message, tone: 'success' });
      modal.close();
      onDone?.(emailInput.value.trim());
    } catch (error) {
      toastError(error);
    } finally {
      setButtonBusy(resetBtn, false);
    }
  };

  drawStep1();
  return modal;
}

function toastError(error) {
  toast({ title: 'Gagal', body: error?.message || 'Terjadi kesalahan.', tone: 'error' });
}
