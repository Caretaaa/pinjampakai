import { el, clear } from '../core/dom.js';
import { icon, categoryIcon } from '../core/icons.js';
import { catalogApi, api, meApi } from '../core/api.js';
import { getState } from '../core/store.js';
import { money, itemPhoto } from '../core/format.js';
import {
  pageHead,
  breadcrumbs,
  alert,
  toast,
  toastError,
  setButtonBusy,
  emptyState,
} from '../components/ui.js';
import { textInput, selectInput } from './formHelpers.js';

const CONDITIONS = ['Baru', 'Sangat Baik', 'Baik', 'Perlu Perhatian'];

function leafOptions(roots) {
  const options = [];
  for (const root of roots) {
    const walk = (node, depth) => {
      if (!node.children?.length) {
        options.push({
          value: node.id,
          label: `${depth ? '— '.repeat(Math.min(depth, 3)) : ''}${node.name}`,
          group: root.name,
        });
      } else {
        for (const child of node.children) walk(child, depth + 1);
      }
    };
    walk(root, 0);
  }
  return options;
}

function categorySelect(roots, selected) {
  const groups = new Map();
  for (const option of leafOptions(roots)) {
    if (!groups.has(option.group)) groups.set(option.group, []);
    groups.get(option.group).push(option);
  }
  const children = [el('option', { value: '', text: 'Pilih kategori (pilih yang paling spesifik)', disabled: true })];
  for (const [name, items] of groups) {
    children.push(
      el(
        'optgroup',
        { label: name },
        items.map((item) =>
          el('option', {
            value: item.value,
            text: item.label,
            selected: item.value === selected ? true : null,
          }),
        ),
      ),
    );
  }
  return el('select', { class: 'pp-select', name: 'category_id', required: true }, children);
}

function photoEditor(initial = []) {
  const photos = [...initial];
  const thumbs = el('div', { class: 'pp-thumbs' });
  const input = el('input', {
    type: 'file',
    name: 'photos',
    accept: 'image/jpeg,image/png,image/webp,image/gif',
    multiple: true,
  });
  const dropzone = el(
    'label',
    { class: 'pp-dropzone' },
    icon('camera', { size: 28 }),
    el('strong', { text: 'Tambah foto barang' }),
    el('span', { text: 'Klik atau tarik foto ke sini · maksimal 6 foto · JPG/PNG/WebP' }),
    input,
  );

  function draw() {
    clear(thumbs);
    for (const photo of photos) {
      thumbs.appendChild(
        el(
          'div',
          { class: 'pp-thumb' },
          el('img', { src: photo, alt: 'Foto barang' }),
          el('button', {
            type: 'button',
            'aria-label': 'Hapus foto',
            text: '×',
            onclick: (event) => {
              event.preventDefault();
              const index = photos.indexOf(photo);
              if (index !== -1) photos.splice(index, 1);
              draw();
              onChange?.();
            },
          }),
        ),
      );
    }
  }

  let onChange = null;
  draw();

  input.addEventListener('change', async () => {
    const files = [...input.files];
    if (!files.length) return;
    if (photos.length + files.length > 6) {
      toast({ title: 'Terlalu banyak foto', body: 'Maksimal 6 foto per barang.', tone: 'warn' });
      input.value = '';
      return;
    }
    const form = new FormData();
    for (const file of files) form.append('photos', file);
    dropzone.classList.add('is-loading');
    try {
      const result = await api.upload('/uploads/photos', form);
      photos.push(...(result.urls || []));
      draw();
      onChange?.();
      toast({ title: 'Foto terunggah', body: `${result.urls.length} foto siap dipakai.`, tone: 'success' });
    } catch (error) {
      toastError(error);
    } finally {
      dropzone.classList.remove('is-loading');
      input.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach((type) =>
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.add('is-drag');
    }),
  );
  ['dragleave', 'drop'].forEach((type) =>
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.remove('is-drag');
    }),
  );
  dropzone.addEventListener('drop', (event) => {
    input.files = event.dataTransfer.files;
    input.dispatchEvent(new Event('change'));
  });

  return {
    node: el('div', {}, dropzone, thumbs),
    get: () => [...photos],
    set onChange(fn) { onChange = fn; },
  };
}

function preview(form, photos) {
  const media = el('img', { src: '/assets/item-fallback.svg', alt: 'Pratinjau barang' });
  const title = el('span', { class: 'pp-preview__title', text: 'Nama barang' });
  const meta = el('span', { class: 'pp-preview__meta', text: 'Kondisi · Blok' });
  const chip = el('div', { class: 'pp-preview__chip' });

  function update() {
    const data = new FormData(form);
    title.textContent = data.get('name') || 'Nama barang';
    const condition = data.get('condition') || 'Kondisi';
    const blockId = data.get('block_id');
    const block = (getState().blocks || []).find((row) => row.id === blockId);
    meta.textContent = `${condition}${block ? ` · ${block.name.split('—').pop().trim()}` : ''}`;
    const deposit = Number(data.get('deposit') || 0);
    clear(chip);
    chip.appendChild(
      el('span', {
        class: `pp-badge ${deposit ? 'pp-badge--pending' : 'pp-badge--available'}`,
        text: deposit ? `Deposit ${money(deposit)}` : 'Tanpa deposit',
      }),
    );
    const value = photos.get()[0];
    media.src = value || itemPhoto({ photos: [] });
  }

  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();

  return el(
    'div',
    { class: 'pp-preview' },
    el('div', { class: 'pp-preview__label' }, icon('eye', { size: 14 }), el('span', { text: 'Pratinjau kartu' })),
    el('div', { class: 'pp-preview__media' }, media),
    el('div', { class: 'pp-preview__body' }, title, meta, chip),
  );
}

function formSection(title, sub, ...children) {
  return el(
    'section',
    { class: 'pp-form-section' },
    el(
      'div',
      { class: 'pp-form-section__head' },
      el('h2', { text: title }),
      sub ? el('p', { text: sub }) : null,
    ),
    ...children,
  );
}

export async function render(ctx) {
  const isEdit = Boolean(ctx.params.id);
  const wrap = el('div', { class: 'container page' });
  const state = getState();

  let categories = { categories: [] };
  let item = null;
  try {
    const tasks = [catalogApi.categories().catch(() => ({ categories: [] }))];
    if (isEdit) tasks.push(catalogApi.item(ctx.params.id));
    const results = await Promise.all(tasks);
    categories = results[0];
    if (isEdit) item = results[1].item;
  } catch (error) {
    wrap.appendChild(
      emptyState({ title: 'Barang tidak ditemukan', body: error.message, actions: [el('a', { class: 'pp-btn pp-btn--primary', href: '#/barang-saya', text: 'Ke barang saya' })] }),
    );
    return { node: wrap, title: 'Ubah barang' };
  }

  if (isEdit && item && !item.can_manage && state.user?.role !== 'admin') {
    wrap.appendChild(
      alert({ tone: 'danger', title: 'Akses ditolak', body: 'Hanya pemilik barang yang bisa mengubah detail ini.' }),
    );
    return { node: wrap, title: 'Ubah barang' };
  }

  const source = item || {};
  const blockOptions = [
    { value: '', label: 'Pilih blok', disabled: true },
    ...(state.blocks || []).map((row) => ({ value: row.id, label: row.name })),
  ];

  const name = textInput('name', { placeholder: 'Contoh: Bor listrik 800W', value: source.name || '', required: true });
  const description = el('textarea', {
    class: 'pp-textarea',
    name: 'description',
    placeholder: 'Jelaskan kondisi, kelengkapan, dan cara pakai barang…',
    required: true,
  });
  description.value = source.description || '';
  const category = categorySelect(categories.categories || [], source.category?.id);
  const condition = selectInput(
    'condition',
    [{ value: '', label: 'Pilih kondisi', disabled: true }, ...CONDITIONS.map((value) => ({ value, label: value }))],
    source.condition || '',
  );
  const block = selectInput('block_id', blockOptions, source.block?.id || state.user?.block_id || '');
  const pickupAddress = textInput('pickup_address', { placeholder: 'Contoh: Jl. Melati No. 12, Blok A', value: source.pickup_address || '', required: true, maxLength: '300' });
  const mapsUrl = textInput('maps_url', { type: 'url', placeholder: 'https://maps.app.goo.gl/...', value: source.maps_url || '', required: true, maxLength: '500' });
  const whatsappPhone = textInput('whatsapp_phone', { type: 'tel', placeholder: '08xxxxxxxxxx', value: state.user?.phone || '', maxLength: '24' });
  pickupAddress.maxLength = 300;
  mapsUrl.maxLength = 500;
  const maxDays = textInput('max_days', { type: 'number', value: String(source.max_days || 7), min: '1', max: '30' });
  const deposit = textInput('deposit', { type: 'number', value: String(source.deposit || 0), min: '0', max: '5000000' });
  const fee = textInput('fee', { type: 'number', value: String(source.fee || 0), min: '0', max: '5000000' });
  const rules = el('textarea', {
    class: 'pp-textarea',
    name: 'rules',
    placeholder: 'Satu aturan per baris. Contoh: kembalikan dalam keadaan bersih.',
  });
  rules.value = source.rules || '';
  const availableNow = el('input', { type: 'checkbox', checked: source.availability !== 'inactive' });
  const whatsappEnabled = el('input', { type: 'checkbox', checked: Boolean(source.whatsapp_enabled) });
  const photos = photoEditor(source.photos || []);
  const submit = el('button', {
    class: 'pp-btn pp-btn--primary pp-btn--lg',
    type: 'submit',
  }, icon(isEdit ? 'check' : 'plus', { size: 16 }), el('span', { text: isEdit ? 'Simpan perubahan' : 'Pasang barang' }));

  const form = el(
    'form',
    {
      class: 'pp-stack',
      novalidate: true,
      onsubmit: async (event) => {
        event.preventDefault();
        const errors = [];
        if (name.value.trim().length < 3) errors.push('Nama barang minimal 3 karakter.');
        if (description.value.trim().length < 10) errors.push('Deskripsi minimal 10 karakter.');
        if (!category.value) errors.push('Pilih kategori barang.');
        if (!block.value) errors.push('Pilih blok lokasi.');
        if (pickupAddress.value.trim().length < 8) errors.push('Masukkan alamat pengambilan yang lengkap.');
        if (!mapsUrl.value.trim()) errors.push('Masukkan tautan pin Google Maps barang.');
        if (whatsappEnabled.checked && !whatsappPhone.value.trim()) errors.push('Isi nomor WhatsApp untuk mengaktifkan tombol WhatsApp.');
        const days = Number(maxDays.value);
        if (!(days >= 1 && days <= 30)) errors.push('Durasi maksimal harus 1–30 hari.');
        if (errors.length) {
          toast({ title: 'Periksa lagi', body: errors[0], tone: 'warn' });
          return;
        }
        const payload = {
          name: name.value.trim(),
          description: description.value.trim(),
          category_id: category.value,
          condition: condition.value,
          block_id: block.value,
          pickup_address: pickupAddress.value.trim(),
          maps_url: mapsUrl.value.trim(),
          whatsapp_enabled: whatsappEnabled.checked,
          max_days: days,
          deposit: Number(deposit.value || 0),
          fee: Number(fee.value || 0),
          rules: rules.value.trim(),
          photos: photos.get(),
          available_now: availableNow.checked,
        };
        setButtonBusy(submit, true);
        try {
          if (whatsappPhone.value.trim() && whatsappPhone.value.trim() !== (state.user?.phone || '')) {
            await meApi.updateProfile({ phone: whatsappPhone.value.trim() });
          }
          let result;
          if (isEdit) {
            result = await catalogApi.updateItem(ctx.params.id, payload);
            toast({ title: 'Perubahan disimpan', tone: 'success' });
          } else {
            result = await catalogApi.createItem(payload);
            toast({ title: 'Barang berhasil dipasang', body: 'Tetangga sekitar bisa langsung menemukannya.', tone: 'success' });
          }
          location.hash = `#/barang/${result.item.id}`;
        } catch (error) {
          toastError(error);
        } finally {
          setButtonBusy(submit, false);
        }
      },
    },
    formSection(
      'Informasi barang',
      'Nama dan deskripsi yang jelas membantu tetangga memutuskan.',
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Nama barang', el('span', { class: 'pp-req', text: ' *' })), name),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Deskripsi', el('span', { class: 'pp-req', text: ' *' })), description, el('span', { class: 'pp-help', text: 'Minimal 10 karakter. Sertakan kelengkapan dan kondisi terbaru.' })),
      el('div', { class: 'pp-two-col' },
        el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Kategori', el('span', { class: 'pp-req', text: ' *' })), category),
        el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Kondisi', el('span', { class: 'pp-req', text: ' *' })), condition),
      ),
    ),
    formSection('Foto barang', 'Foto pertama dipakai sebagai sampul kartu.', photos.node),
    formSection(
      'Lokasi & peminjaman',
      'Gunakan titik temu aman di lingkungan, seperti pos satpam atau tempat umum. Hindari alamat rumah pribadi. Lokasi hanya terlihat setelah pesanan siap diambil.',
      el('div', { class: 'pp-two-col' },
        el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Blok lokasi', el('span', { class: 'pp-req', text: ' *' })), block),
        el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Durasi maksimal (hari)' }), maxDays),
      ),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Titik temu pengambilan', el('span', { class: 'pp-req', text: ' *' })), pickupAddress, el('span', { class: 'pp-help', text: 'Pilih lokasi bersama yang aman, misalnya pos satpam atau fasilitas umum.' })),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label' }, 'Tautan Google Maps', el('span', { class: 'pp-req', text: ' *' })), mapsUrl, el('span', { class: 'pp-help', text: 'Buka Google Maps, pilih Bagikan, lalu tempel tautannya di sini.' })),
      el('div', { class: 'pp-two-col' },
        el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Deposit (Rp)' }), deposit, el('span', { class: 'pp-help', text: 'Dikembalikan setelah barang selesai.' })),
        el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Biaya pemeliharaan (Rp)' }), fee, el('span', { class: 'pp-help', text: 'Isi 0 jika tidak ada.' })),
      ),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Nomor WhatsApp' }), whatsappPhone, el('span', { class: 'pp-help', text: 'Disimpan di profilmu. Nomor hanya dibagikan lewat tombol WhatsApp pada pesanan yang sudah dibayar.' })),
      el('label', { class: 'pp-field' }, el('span', { class: 'pp-label', text: 'Aturan penggunaan' }), rules, el('span', { class: 'pp-help', text: 'Satu aturan per baris.' })),
      el('label', { class: 'pp-check', style: { marginTop: '14px' } }, whatsappEnabled, el('span', { text: 'Izinkan tombol WhatsApp setelah pembayaran berhasil' })),
      el('span', { class: 'pp-help', text: 'Nomor tidak muncul di kartu barang atau halaman publik.' }),
      el('label', { class: 'pp-check', style: { marginTop: '14px' } }, availableNow, el('span', { text: 'Tampilkan sebagai tersedia sekarang (nonaktifkan untuk menjeda listing)' })),
    ),
    el(
      'div',
      { class: 'pp-form-actions' },
      el('a', { class: 'pp-btn pp-btn--ghost', href: isEdit ? `#/barang/${ctx.params.id}` : '#/', text: 'Batal' }),
      submit,
    ),
  );

  const previewNode = preview(form, photos);
  photos.onChange = () => {
    const event = new Event('input', { bubbles: true });
    form.dispatchEvent(event);
  };

  wrap.appendChild(
    breadcrumbs([
      { label: 'Jelajah', href: '#/' },
      { label: isEdit ? 'Ubah barang' : 'Pasang barang' },
    ]),
  );
  wrap.appendChild(
    pageHead({
      eyebrow: isEdit ? 'Kelola barang' : 'Berbagi barang',
      title: isEdit ? 'Ubah detail barang' : 'Pasang barangmu',
      sub: isEdit
        ? 'Perubahan dapat dibatalkan lewat riwayat aksi (undo) selama belum ada permintaan aktif.'
        : 'Pasang gratis. Tentukan sendiri deposit, aturan, dan durasi peminjaman.',
    }),
  );
  wrap.appendChild(
    el('div', { class: 'pp-form-layout' }, form, el('div', {}, previewNode, el('div', { class: 'pp-card', style: { marginTop: 'var(--pp-space-4)' } }, el('div', { class: 'pp-card__body' }, alert({ tone: 'info', title: 'Tips listing', body: 'Gunakan 2–3 foto dengan cahaya terang. Cantumkan kelengkapan seperti kabel atau adapter agar peminjam tahu apa yang akan diterima.' }))))),
  );

  return { node: wrap, title: isEdit ? 'Ubah barang' : 'Pasang barang' };
}
