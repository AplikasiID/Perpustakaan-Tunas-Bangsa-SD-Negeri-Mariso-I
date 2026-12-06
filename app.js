// ===== SHIM google.script.run -> Apps Script JSON API (Google Sheets tetap jadi database) =====
(function () {
  function callApi(name, args, ok, fail) {
    var url = window.API_URL || '';
    if (!url || url.indexOf('GANTI') !== -1) {
      fail && fail({ message: 'API_URL belum diisi di assets/config.js' });
      return;
    }
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: name, args: args })
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) { ok && ok(j.data); }
        else { fail && fail({ message: (j && j.error) || 'Terjadi kesalahan di server' }); }
      })
      .catch(function (e) { fail && fail({ message: 'Gagal terhubung ke server: ' + e.message }); });
  }
  function makeRunner(ok, fail) {
    return new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (f) { return makeRunner(f, fail); };
        if (name === 'withFailureHandler') return function (f) { return makeRunner(ok, f); };
        return function () { callApi(String(name), Array.prototype.slice.call(arguments), ok, fail); };
      }
    });
  }
  window.google = window.google || {};
  window.google.script = { run: makeRunner() };
})();

// ===== Helper navigasi / sesi (pengganti isAdmin & token di server) =====
function sptToken() { try { return localStorage.getItem('spt_token') || ''; } catch (e) { return ''; } }
// Dipakai halaman admin: kalau sesi tidak valid -> kembali ke login.html
function sptRequireAdminPage() {
  document.documentElement.style.visibility = 'hidden';
  var t = sptToken();
  var pergi = function () { window.top.location.href = 'login.html'; };
  if (!t) return pergi();
  google.script.run.withSuccessHandler(function (ok) {
    if (ok) document.documentElement.style.visibility = ''; else pergi();
  }).withFailureHandler(function () { document.documentElement.style.visibility = ''; }).isPetugasLoggedIn(t);
}

// Kumpulan helper JS yang dipakai di beberapa halaman (index, peminjaman, pengembalian, kunjungan, laporan)
  // Dimuat dengan: <script src="assets/app.js"></script>

  function formatTanggal(dateVal) {
    if (!dateVal) return '-';
    const d = new Date(dateVal);
    if (isNaN(d)) return '-';
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function showToast(text, type) {
    const el = document.getElementById('msgArea');
    if (!el) return;
    el.innerHTML = '<div class="msg ' + (type || 'success') + '">' + text + '</div>';
    setTimeout(() => { el.innerHTML = ''; }, 4000);
  }

  function whenGSRReady(callback, attempt) {
    attempt = attempt || 0;
    if (typeof google !== 'undefined' && google.script && google.script.run) {
      callback();
    } else if (attempt < 60) {
      setTimeout(() => whenGSRReady(callback, attempt + 1), 300);
    } else {
      showToast('Gagal terhubung ke server setelah beberapa saat. Coba refresh halaman (F5).', 'error');
    }
  }

  // ===== LOGOUT (session token) =====
  // Sebelumnya login/logout dipegang lewat PropertiesService.getUserProperties()
  // di server, yang ternyata bisa "nyampur" status login antar pengunjung kalau
  // web app di-deploy sebagai "Execute as: Me / Anyone" - pengunjung anonim tidak
  // selalu punya identitas Google yang jelas bagi Apps Script.
  // Sekarang sesi dipegang lewat token acak yang disimpan di localStorage browser
  // ini saja (key 'spt_token'), dan dikirim eksplisit ke server tiap kali dibutuhkan.
  // Fungsi ini sengaja ambil token langsung dari localStorage (bukan dari variabel
  // SESSION_TOKEN tiap halaman) supaya tetap jalan dipanggil dari halaman mana pun,
  // termasuk halaman yang belum mendefinisikan variabel token sendiri.
  function doLogout() {
        const token = localStorage.getItem('spt_token') || '';
    const pulang = () => {
      localStorage.removeItem('spt_token');
      window.top.location.href = 'login.html';
    };
    whenGSRReady(() => {
      google.script.run
        .withSuccessHandler(pulang)
        .withFailureHandler(pulang) // walau gagal hapus sesi di server, tetap bersihkan sisi client & kembali ke login
        .logout(token);
    });
  }

  function showConfirm(message, onConfirm) {
    const old = document.getElementById('customConfirmModal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'customConfirmModal';
    modal.style.cssText = 'display:flex; position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(6,15,31,0.45); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); align-items:center; justify-content:center; z-index:9999; padding:16px;';
    modal.innerHTML = `
      <div class="card" style="width:320px; max-width:90vw; margin-bottom:0;">
        <p style="margin-bottom:18px; font-size:15px; color:var(--ink);">${message}</p>
        <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;">
          <button class="btn secondary" id="customConfirmCancel">Batal</button>
          <button class="btn danger" id="customConfirmOk">Ya, Lanjutkan</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('customConfirmCancel').onclick = () => modal.remove();
    document.getElementById('customConfirmOk').onclick = () => { modal.remove(); onConfirm(); };
  }

  // ===================================================================
  // ===== RESULT MODAL - popup "Berhasil!/Ups!" gaya seperti gambar =====
  // Pemakaian: showResultModal('success'|'error', 'Judul', 'Pesan', callbackOpsional)
  // ===================================================================
  function ensureResultModal() {
    if (document.getElementById('resultModalOverlay')) return;
    const div = document.createElement('div');
    div.id = 'resultModalOverlay';
    div.className = 'result-modal-overlay';
    div.innerHTML = `
      <div class="result-modal-box">
        <div class="result-modal-icon" id="resultModalIcon"></div>
        <div class="result-modal-title" id="resultModalTitle"></div>
        <div class="result-modal-message" id="resultModalMessage"></div>
        <button class="btn" id="resultModalBtn">Oke</button>
      </div>`;
    document.body.appendChild(div);
    document.getElementById('resultModalBtn').onclick = () => {
      div.classList.remove('open');
      if (div._onOk) { const fn = div._onOk; div._onOk = null; fn(); }
    };
  }

  function showResultModal(type, title, message, onOk) {
    ensureResultModal();
    const overlay = document.getElementById('resultModalOverlay');
    const icon = document.getElementById('resultModalIcon');
    icon.className = 'result-modal-icon ' + (type === 'success' ? 'success' : 'error');
    icon.textContent = type === 'success' ? '✓' : '✕';
    document.getElementById('resultModalTitle').textContent = title;
    document.getElementById('resultModalMessage').textContent = message;
    overlay._onOk = onOk || null;
    overlay.classList.add('open');
  }

  // ===================================================================
  // ===== PROGRESS MODAL - loading bar saat proses berjalan =====
  // Pemakaian: showProgressModal('Memproses...'); ... hideProgressModal();
  // ===================================================================
  function ensureProgressModal() {
    if (document.getElementById('progressModalOverlay')) return;
    const div = document.createElement('div');
    div.id = 'progressModalOverlay';
    div.className = 'progress-modal-overlay';
    div.innerHTML = `
      <div class="progress-modal-box">
        <div class="progress-modal-msg" id="progressModalMsg">Memproses...</div>
        <div class="progress-bar-track"><div class="progress-bar-fill"></div></div>
      </div>`;
    document.body.appendChild(div);
  }

  function showProgressModal(message) {
    ensureProgressModal();
    document.getElementById('progressModalMsg').textContent = message || 'Memproses...';
    document.getElementById('progressModalOverlay').classList.add('open');
  }

  function hideProgressModal() {
    const el = document.getElementById('progressModalOverlay');
    if (el) el.classList.remove('open');
  }

  // ===================================================================
  // ===== PAGINATION - generik, dipakai untuk tabel Daftar Sedang Dipinjam dll =====
  // data: array lengkap, perPage: jumlah per halaman (30),
  // renderFn(pageItems): fungsi yang merender isi tbody untuk 1 halaman,
  // containerId: id div tempat tombol halaman ditampilkan
  // ===================================================================
  function setupPagination(data, perPage, renderFn, containerId) {
    const totalPages = Math.max(1, Math.ceil(data.length / perPage));
    let currentPage = 1;

    function renderPage(page) {
      currentPage = Math.min(Math.max(1, page), totalPages);
      const start = (currentPage - 1) * perPage;
      renderFn(data.slice(start, start + perPage));
      renderControls();
    }

    function renderControls() {
      const cont = document.getElementById(containerId);
      if (!cont) return;
      if (totalPages <= 1) { cont.innerHTML = ''; return; }
      let html = `<button ${currentPage === 1 ? 'disabled' : ''} onclick="window['__pg_${containerId}'](${currentPage - 1})">‹</button>`;
      const windowSize = 5;
      let startP = Math.max(1, currentPage - Math.floor(windowSize / 2));
      let endP = Math.min(totalPages, startP + windowSize - 1);
      startP = Math.max(1, endP - windowSize + 1);
      if (startP > 1) html += `<button onclick="window['__pg_${containerId}'](1)">1</button>` + (startP > 2 ? `<span style="padding:0 4px;color:var(--ink-faint);">…</span>` : '');
      for (let i = startP; i <= endP; i++) {
        html += `<button class="${i === currentPage ? 'active' : ''}" onclick="window['__pg_${containerId}'](${i})">${i}</button>`;
      }
      if (endP < totalPages) html += (endP < totalPages - 1 ? `<span style="padding:0 4px;color:var(--ink-faint);">…</span>` : '') + `<button onclick="window['__pg_${containerId}'](${totalPages})">${totalPages}</button>`;
      html += `<button ${currentPage === totalPages ? 'disabled' : ''} onclick="window['__pg_${containerId}'](${currentPage + 1})">›</button>`;
      cont.innerHTML = html;
    }

    window['__pg_' + containerId] = renderPage;
    renderPage(1);
  }

  // ===================================================================
  // ===== SEARCHABLE SELECT - dropdown dengan pencarian (pengganti <select> biasa) =====
  // Dipakai di peminjaman (anggota/buku) dan kunjungan (anggota).
  // data yang dipakai berbentuk [{ id, label }].
  // ===================================================================
  function setupSearchableSelect({ searchId, hiddenId, dropdownId, dataGetter, onSelect }) {
    const searchEl = document.getElementById(searchId);
    const hiddenEl = document.getElementById(hiddenId);
    const dropdownEl = document.getElementById(dropdownId);
    if (!searchEl || !hiddenEl || !dropdownEl) return;
    let filtered = [];
    let activeIndex = -1;

    function render(list) {
      filtered = list;
      activeIndex = -1;
      dropdownEl.innerHTML = list.length
        ? list.map((item, i) => `<div class="ss-option" data-index="${i}">${item.label}</div>`).join('')
        : '<div class="ss-empty">Tidak ditemukan</div>';
      dropdownEl.classList.add('open');
      // Fallback untuk browser/WebView yang belum dukung CSS :has()
      const cardEl = dropdownEl.closest('.card');
      if (cardEl) cardEl.classList.add('dropdown-open');
    }

    function closeDropdown() {
      dropdownEl.classList.remove('open');
      const cardEl = dropdownEl.closest('.card');
      if (cardEl) cardEl.classList.remove('dropdown-open');
    }

    function updateActive() {
      Array.from(dropdownEl.children).forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      const activeEl = dropdownEl.children[activeIndex];
      if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
    }

    function selectItem(item) {
      hiddenEl.value = item.id;
      searchEl.value = item.label;
      closeDropdown();
      if (onSelect) onSelect(item);
    }

    searchEl.addEventListener('focus', () => render(dataGetter()));

    searchEl.addEventListener('input', () => {
      hiddenEl.value = '';
      const q = searchEl.value.trim().toLowerCase();
      const all = dataGetter();
      render(q ? all.filter(item => item.label.toLowerCase().includes(q)) : all);
    });

    searchEl.addEventListener('keydown', (e) => {
      if (!dropdownEl.classList.contains('open')) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIndex = Math.min(activeIndex + 1, filtered.length - 1);
        updateActive();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIndex = Math.max(activeIndex - 1, 0);
        updateActive();
      } else if (e.key === 'Enter') {
        if (activeIndex >= 0 && filtered[activeIndex]) {
          e.preventDefault();
          selectItem(filtered[activeIndex]);
        }
      } else if (e.key === 'Escape') {
        closeDropdown();
      }
    });

    dropdownEl.addEventListener('click', (e) => {
      const optEl = e.target.closest('.ss-option');
      if (!optEl) return;
      selectItem(filtered[Number(optEl.dataset.index)]);
    });

    document.addEventListener('click', (e) => {
      if (!searchEl.contains(e.target) && !dropdownEl.contains(e.target)) closeDropdown();
    });
  }

  // ===================================================================
  // ===== MODAL GENERIK - buka/tutup modal yang pakai pola display:flex/none =====
  // ===================================================================
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  }

  // ===================================================================
  // ===== SCAN BARCODE PAKAI KAMERA HP (dipakai di index/peminjaman/pengembalian) =====
  // Kamera dijalankan di halaman terpisah (di luar Apps Script) via popup window,
  // karena iframe sandbox Apps Script memblokir akses kamera langsung.
  // Ganti SCANNER_URL di bawah dengan URL hasil hosting scanner.html kamu.
  // Pemakaian: openScanKamera(kode => { ...lakukan sesuatu dengan kode... });
  // ===================================================================
  const SCANNER_URL = `https://perpustakaantunasbangsasmart-cell.github.io/scan-barcode-perpustakaan/scanner.html`;
  let scanPopup = null;
  let scanKameraCallback = null;

  function openScanKamera(onResult) {
    scanKameraCallback = onResult;
    scanPopup = window.open(SCANNER_URL, 'scanKamera', 'width=420,height=560');
    if (!scanPopup) {
      showToast('Popup diblokir browser. Izinkan popup untuk situs ini.', 'error');
    }
  }

  function closeScanKamera() {
    if (scanPopup && !scanPopup.closed) scanPopup.close();
    scanPopup = null;
  }

  window.addEventListener('message', (event) => {
    // Untuk keamanan tambahan, bisa cek origin, misal:
    // if (event.origin !== 'https://perpustakaantunasbangsasmart-cell.github.io') return;
    if (event.data && event.data.type === 'BARCODE_SCANNED' && scanKameraCallback) {
      scanKameraCallback(event.data.code);
      scanKameraCallback = null;
    }
  });
