import { el, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { meApi } from '../core/api.js';
import { getState } from '../core/store.js';
import { timeAgo } from '../core/format.js';
import { avatar, alert, emptyState, pageHead, setButtonBusy, toast, toastError } from '../components/ui.js';

function threadButton(thread, active) {
  return el('a', {
    class: `pp-inbox-thread${active ? ' is-active' : ''}`,
    href: `#/inbox?request_id=${encodeURIComponent(thread.id)}`,
  },
    avatar(thread.partner, 'sm'),
    el('span', { class: 'pp-grow pp-inbox-thread__copy' },
      el('strong', { text: thread.partner?.name || 'Warga' }),
      el('span', { class: 'pp-small', text: thread.item?.name || 'Pesanan' }),
      el('span', { class: 'pp-xs pp-muted pp-truncate', text: thread.last_message || '' }),
    ),
    thread.unread_count > 0 ? el('span', { class: 'pp-inbox-unread', text: thread.unread_count > 9 ? '9+' : String(thread.unread_count) }) : null,
  );
}

function messageList(messages, userId) {
  if (!messages.length) {
    return el('div', { class: 'pp-inbox-empty-message', text: 'Belum ada pesan. Mulai dengan mengatur waktu pengambilan barang.' });
  }
  return el('div', { class: 'pp-inbox-messages' }, messages.map((message) =>
    el('div', { class: `pp-inbox-message${message.sender_id === userId ? ' is-mine' : ''}` },
      el('div', { class: 'pp-inbox-message__body', text: message.body }),
      el('span', { class: 'pp-inbox-message__time', text: timeAgo(message.created_at) }),
    ),
  ));
}

export async function render(ctx) {
  const wrap = el('div', { class: 'container page pp-inbox-page' });
  const userId = getState().user?.id;
  let threads = [];
  try {
    threads = (await meApi.inbox()).threads || [];
  } catch (error) {
    wrap.appendChild(alert({ tone: 'danger', title: 'Inbox tidak bisa dimuat', body: error.message }));
    return { node: wrap, title: 'Inbox' };
  }

  const selectedId = ctx.query.request_id || threads[0]?.id || null;
  let conversation = null;
  if (selectedId) {
    try { conversation = await meApi.conversation(selectedId); }
    catch (error) {
      wrap.appendChild(alert({ tone: 'danger', title: 'Percakapan tidak bisa dibuka', body: error.message }));
    }
  }

  wrap.appendChild(pageHead({
    eyebrow: 'Pesanan siap diserahkan',
    title: 'Inbox',
    sub: 'Atur waktu pengambilan barang dengan pemilik atau penyewa.',
  }));

  if (!threads.length) {
    wrap.appendChild(emptyState({
      compact: true,
      title: 'Belum ada percakapan',
      body: 'Inbox tersedia untuk semua akun. Percakapan muncul setelah pemilik menyetujui pesanan; jika ada biaya sewa, setelah pembayaran berhasil.',
      actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/permintaan-saya', text: 'Lihat pesanan' })],
    }));
    let polling = false;
    const timer = window.setInterval(async () => {
      if (polling || document.visibilityState === 'hidden') return;
      polling = true;
      try {
        const latest = (await meApi.inbox()).threads || [];
        if (latest.length) location.hash = `#/inbox?request_id=${encodeURIComponent(latest[0].id)}`;
      } catch {
        // Inbox tetap bisa dibuka lagi; percobaan berikutnya akan mengulang.
      } finally {
        polling = false;
      }
    }, 8000);
    return { node: wrap, title: 'Inbox', cleanup: () => window.clearInterval(timer) };
  }

  const list = el('div', { class: 'pp-inbox-list' }, threads.map((thread) => threadButton(thread, thread.id === selectedId)));
  const pane = el('section', { class: 'pp-card pp-inbox-chat' });
  const drawConversation = (data) => {
    clear(pane);
    if (!data?.thread) {
      pane.appendChild(el('div', { class: 'pp-inbox-empty-message', text: 'Pilih percakapan untuk melihat pesan.' }));
      return;
    }
    const thread = data.thread;
    pane.appendChild(el('header', { class: 'pp-inbox-chat__head' },
      avatar({ name: thread.partner_name }, 'sm'),
      el('div', { class: 'pp-grow' },
        el('strong', { text: thread.partner_name }),
        el('div', { class: 'pp-xs pp-muted', text: thread.item_name }),
      ),
      thread.whatsapp_url
        ? el('a', {
            class: 'pp-btn pp-btn--whatsapp pp-btn--sm',
            href: thread.whatsapp_url,
            target: '_blank',
            rel: 'noopener noreferrer',
          }, icon('phone', { size: 15 }), el('span', { text: 'WhatsApp' }))
        : null,
    ));
    const scroll = el('div', { class: 'pp-inbox-scroll' }, messageList(data.messages || [], userId));
    pane.appendChild(scroll);
    const input = el('textarea', {
      class: 'pp-textarea pp-inbox-input',
      rows: 2,
      maxlength: '1000',
      placeholder: 'Tulis pesan…',
      'aria-label': 'Tulis pesan',
    });
    const send = el('button', { class: 'pp-btn pp-btn--primary', type: 'submit' }, icon('send', { size: 16 }), el('span', { text: 'Kirim' }));
    pane.appendChild(el('form', {
      class: 'pp-inbox-compose',
      onsubmit: async (event) => {
        event.preventDefault();
        if (!input.value.trim()) return;
        setButtonBusy(send, true);
        try {
          await meApi.sendMessage(selectedId, input.value.trim());
          input.value = '';
          const latest = await meApi.conversation(selectedId);
          drawConversation(latest);
          pane.querySelector('.pp-inbox-scroll')?.scrollTo({ top: 999999, behavior: 'smooth' });
          toast({ title: 'Pesan terkirim', tone: 'success' });
        } catch (error) {
          toastError(error);
          setButtonBusy(send, false);
        }
      },
    }, input, send));
    requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; });
  };
  drawConversation(conversation);
  wrap.appendChild(el('div', { class: 'pp-inbox-layout' },
    el('aside', { class: 'pp-card pp-inbox-sidebar' },
      el('div', { class: 'pp-inbox-sidebar__head', text: `Percakapan · ${threads.length}` }),
      list,
    ),
    pane,
  ));

  let polling = false;
  const timer = selectedId ? window.setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const latest = await meApi.conversation(selectedId);
      const before = pane.querySelectorAll('.pp-inbox-message').length;
      if ((latest.messages || []).length !== before) drawConversation(latest);
      const updated = (await meApi.inbox()).threads || [];
      clear(list);
      updated.forEach((thread) => list.appendChild(threadButton(thread, thread.id === selectedId)));
    } catch {
      // Poll berikutnya akan mencoba lagi; pesan yang sudah tampil tetap tersedia.
    } finally {
      polling = false;
    }
  }, 4000) : null;

  return { node: wrap, title: 'Inbox', cleanup: () => { if (timer) window.clearInterval(timer); } };
}
