(() => {
  'use strict';
  let activeAnalysis = null;
  let activeRawBuffer = null;
  let historyList = [];
  let usbBusy = false;
  let recording = false;

  const $ = id => document.getElementById(id);
  const DB_NAME = 'JalanSenseEnterpriseDB';
  const STORE_NAME = 'inspections';

  const condLabel = c => ['Normal', 'Rusak Sedang', 'Rusak Berat'][c] || 'Tidak diketahui';
  const condClass = c => ['status-normal', 'status-mid', 'status-bad'][c] || '';
  const fmtBytes = n => Number.isFinite(n) ? (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`) : 'ukuran dibaca saat unduh';

  function showNotice(msg, type = '') {
    const el = $('notice');
    el.textContent = msg;
    el.className = 'notice ' + type;
  }

  function switchPage(pageName) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.nav === pageName);
    });
    document.querySelectorAll('.page').forEach(pg => {
      pg.classList.toggle('active', pg.id === 'page-' + pageName);
    });
    if (pageName === 'history') renderHistory();
  }

  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', e => {
      e.preventDefault();
      switchPage(el.dataset.nav);
    });
  });
  $('backToDashBtn').onclick = () => switchPage('dashboard');

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Penyimpanan lokal tidak tersedia.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const st = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          st.createIndex('created', 'created');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(item) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  }

  async function dbGetAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        resolve(req.result.sort((a, b) => b.created - a.created));
      };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  }

  async function dbDelete(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  }

  async function dbClear() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  }

  function renderDashboard(parsed, rawBuffer = null, autoSave = true, openedFromHistory = false) {
    const rawName = $('roadNameInput').value.trim();
    const roadName = rawName || parsed.fileName;
    const inputDist = Number($('roadDistInput').value);
    const totalMeters = inputDist > 0 ? inputDist : 1000;

    if (!$('roadDistInput').value) {
      $('roadDistInput').value = totalMeters;
    }

    const analysis = DSP.analyze(parsed, totalMeters);
    analysis.roadName = roadName;
    activeAnalysis = analysis;
    activeRawBuffer = rawBuffer;

    Plot3D.setData(analysis);

    const [mNorm, mLight, mHeavy] = analysis.counts;
    const tot = Math.max(1, totalMeters);
    const pNorm = Math.round((mNorm / tot) * 100);
    const pLight = Math.round((mLight / tot) * 100);
    const pHeavy = Math.max(0, 100 - pNorm - pLight);

    $('mRoadName').textContent = roadName;
    $('mRoadDist').textContent = `Panjang: ${(totalMeters / 1000).toFixed(2)} km (${totalMeters.toLocaleString('id-ID')} m) · ${parsed.fileName}`;
    $('mNormal').textContent = pNorm + '%';
    $('mNormalSub').textContent = `${mNorm.toLocaleString('id-ID')} m · Perubahan < 2,0 m/s²`;
    $('mLight').textContent = pLight + '%';
    $('mLightSub').textContent = `${mLight.toLocaleString('id-ID')} m · Perubahan 2,0–3,9 m/s²`;
    $('mHeavy').textContent = pHeavy + '%';
    $('mHeavySub').textContent = `${mHeavy.toLocaleString('id-ID')} m · Perubahan ≥ 4,0 m/s²`;

    $('roadVisualTitle').textContent = `Peta Kondisi: ${roadName}`;
    $('mapSummary').textContent = `${roadName} (${(totalMeters / 1000).toFixed(2)} km)`;
    $('mapSub').textContent = `Normal ${pNorm}% · Rusak Sedang ${pLight}% · Rusak Berat ${pHeavy}%`;

    $('tbody').innerHTML = analysis.segments.map(seg => `
      <tr>
        <td><b>#${String(seg.idx + 1).padStart(2, '0')}</b></td>
        <td>${seg.startM} – ${seg.endM} m</td>
        <td>${seg.lengthM} m</td>
        <td>${seg.peakVib.toFixed(2)} m/s²</td>
        <td><span class="status-pill ${condClass(seg.cond)}">${condLabel(seg.cond)}</span></td>
      </tr>
    `).join('');

    $('dlWin').disabled = false;
    $('dlSample').disabled = false;
    $('saveHistoryBtn').disabled = false;
    $('sessionState').textContent = openedFromHistory ? 'Membuka Arsip' : 'Inspeksi Selesai';

    if (autoSave) {
      saveCurrentToHistory(true);
    }
  }

  async function saveCurrentToHistory(silent = false) {
    if (!activeAnalysis) return;
    const roadName = $('roadNameInput').value.trim() || activeAnalysis.fileName;
    const totalMeters = Math.max(10, Number($('roadDistInput').value) || 1000);
    const [mNorm, mLight, mHeavy] = activeAnalysis.counts;
    const tot = Math.max(1, totalMeters);
    const pNorm = Math.round((mNorm / tot) * 100);
    const pLight = Math.round((mLight / tot) * 100);
    const pHeavy = Math.max(0, 100 - pNorm - pLight);

    const entry = {
      id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()),
      created: Date.now(),
      roadName,
      totalMeters,
      fileName: activeAnalysis.fileName,
      pNorm,
      pLight,
      pHeavy,
      parsed: {
        fileName: activeAnalysis.fileName,
        format: activeAnalysis.format,
        samples: activeAnalysis.samples,
        labeled: true
      },
      raw: activeRawBuffer ? activeRawBuffer.slice(0) : null
    };

    try {
      await dbPut(entry);
      historyList = await dbGetAll();
      updateHistoryBadge();
      if (!silent) {
        showNotice(`Data inspeksi "${roadName}" tersimpan ke arsip.`, 'success');
      }
    } catch (e) {
      showNotice('Gagal menyimpan arsip: ' + e.message, 'error');
    }
  }

  function updateHistoryBadge() {
    $('histCountBadge').textContent = historyList.length;
  }

  function renderHistory() {
    const host = $('historyList');
    host.replaceChildren();
    updateHistoryBadge();

    if (!historyList.length) {
      host.innerHTML = `<p class="empty-state">Belum ada arsip inspeksi yang tersimpan.</p>`;
      return;
    }

    historyList.forEach(item => {
      const card = document.createElement('div');
      card.className = 'history-item';

      const dateStr = new Date(item.created).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });

      card.innerHTML = `
        <div class="h-main">
          <strong>${item.roadName}</strong>
          <div class="h-meta">
            <span>${dateStr}</span>
            <span>· ${(item.totalMeters / 1000).toFixed(2)} km (${item.totalMeters} m)</span>
            <span>· ${item.fileName}</span>
          </div>
        </div>
        <div class="h-stats">
          <span class="h-pill g">Normal ${item.pNorm}%</span>
          <span class="h-pill a">Sedang ${item.pLight}%</span>
          <span class="h-pill r">Berat ${item.pHeavy}%</span>
        </div>
        <div class="h-actions"></div>
      `;

      const actBox = card.querySelector('.h-actions');

      const openBtn = document.createElement('button');
      openBtn.className = 'button primary';
      openBtn.textContent = 'Buka Peta';
      openBtn.onclick = () => {
        // Isi kembali identitas dan panjang ruas dari arsip.
        $('roadNameInput').value = item.roadName;
        $('roadDistInput').value = item.totalMeters;

        // Tampilkan Dashboard sebelum canvas digambar.
        switchPage('dashboard');

        // Tunggu layout browser selesai diperbarui.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            renderDashboard(item.parsed, item.raw, false, true);

            // Paksa canvas mengikuti ukuran area Dashboard yang terlihat.
            Plot3D.resize();

            showNotice(
              `Menampilkan arsip ruas "${item.roadName}".`,
              'success'
            );
          });
        });
      };
      actBox.appendChild(openBtn);

      if (item.raw) {
        const binBtn = document.createElement('button');
        binBtn.className = 'button secondary';
        binBtn.textContent = 'Unduh BIN';
        binBtn.onclick = () => {
          const url = URL.createObjectURL(new Blob([item.raw], { type: 'application/octet-stream' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = `${item.roadName.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${item.fileName}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1200);
        };
        actBox.appendChild(binBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.className = 'button danger-btn';
      delBtn.textContent = 'Hapus';
      delBtn.onclick = async () => {
        await dbDelete(item.id);
        historyList = await dbGetAll();
        renderHistory();
      };
      actBox.appendChild(delBtn);

      host.appendChild(card);
    });
  }

  $('applyMetaBtn').onclick = () => {
    if (activeAnalysis) {
      renderDashboard(activeAnalysis, activeRawBuffer, false, false);
      showNotice('Parameter ruas jalan diperbarui.', 'success');
    }
  };

  $('saveHistoryBtn').onclick = () => saveCurrentToHistory(false);

  $('clearHistory').onclick = async () => {
    if (!historyList.length) return;
    if (!confirm('Hapus seluruh arsip inspeksi jalan yang tersimpan?')) return;
    await dbClear();
    historyList = [];
    renderHistory();
  };

  async function processLocalFile(file) {
    try {
      const buf = await file.arrayBuffer();
      const parsed = Parser.parseBuffer(buf, file.name);
      renderDashboard(parsed, buf, true, false);
      showNotice(`Berkas ${file.name} berhasil diproses (${parsed.samples.length} titik sampel).`, 'success');
    } catch (e) {
      showNotice(e.message, 'error');
    }
  }

  $('fileInput').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) processLocalFile(f);
    e.target.value = '';
  });

  $('usbConnectBtn').onclick = async () => {
    try {
      $('usbConnectBtn').disabled = true;
      showNotice('Membuka koneksi baca MicroSD... Pastikan perangkat dalam posisi STOP.');
      await RailUSB.connect($('baudRate').value);
      $('usbDisconnectBtn').disabled = false;
      $('startRecordBtn').disabled = false;
      $('usbDeviceInfo').textContent = 'Status: Terhubung · Modul JalanSense';
      await loadSdFiles();
    } catch (e) {
      showNotice(e.message, 'error');
      $('usbConnectBtn').disabled = false;
    }
  };

  async function loadSdFiles() {
    if (usbBusy) return;
    usbBusy = true;
    try {
      showNotice('Memindai direktori kartu MicroSD...');
      const files = await RailUSB.listFiles();
      $('usbFiles').hidden = false;
      $('fileList').replaceChildren();

      if (!files.length) {
        $('fileList').innerHTML = `<span class="empty-state">Tidak ditemukan berkas rekaman pada MicroSD.</span>`;
      }

      files.forEach(f => {
        const btn = document.createElement('button');
        btn.className = 'file-item';
        btn.textContent = `${f.name} (${fmtBytes(f.size)})`;
        btn.onclick = async () => {
          if (usbBusy) return;
          usbBusy = true;
          try {
            showNotice(`Mengunduh ${f.name} dari MicroSD...`);
            const buf = await RailUSB.readFileBuffer(f.name, pct => {
              showNotice(`Mentransfer ${f.name}: ${pct}%`);
            });
            const parsed = Parser.parseBuffer(buf, f.name);
            renderDashboard(parsed, buf, true, false);
            showNotice(`Berkas ${f.name} selesai dianalisis dan diarsipkan.`, 'success');
          } catch (e) {
            showNotice(e.message, 'error');
          } finally {
            usbBusy = false;
          }
        };
        $('fileList').appendChild(btn);
      });

      $('usbDeviceInfo').textContent = `Status: Terhubung · ${files.length} berkas pada MicroSD`;
      showNotice(`Kartu MicroSD siap (${files.length} berkas ditemukan).`, 'success');
    } catch (e) {
      showNotice(e.message, 'error');
    } finally {
      usbBusy = false;
    }
  }

  $('startRecordBtn').onclick = async () => {
    if (usbBusy) return;
    usbBusy = true;
    try {
      $('startRecordBtn').disabled = true;
      showNotice('Mengirim perintah START ke Arduino...');
      const file = await RailUSB.start();
      $('stopRecordBtn').disabled = false;
      recording = true;
      $('sessionState').textContent = 'Perekaman Berlangsung';
      showNotice(`Perekaman dimulai. File: ${file || 'dibuat di MicroSD'}.`, 'success');
    } catch (e) {
      $('startRecordBtn').disabled = false;
      showNotice(e.message, 'error');
    } finally { usbBusy = false; }
  };

  $('stopRecordBtn').onclick = async () => {
    if (usbBusy) return;
    usbBusy = true;
    try {
      $('stopRecordBtn').disabled = true;
      showNotice('Menghentikan rekaman dan memverifikasi file MicroSD...');
      const result = await RailUSB.stop();
      recording = false;
      $('sessionState').textContent = 'Rekaman Tersimpan';
      $('startRecordBtn').disabled = false;
      showNotice(`Rekaman berhasil dihentikan. ${result}. Silakan segarkan daftar file MicroSD.`, 'success');
    } catch (e) {
      $('stopRecordBtn').disabled = false;
      showNotice(e.message, 'error');
    } finally { usbBusy = false; }
  };

  $('refreshFiles').onclick = loadSdFiles;

  $('usbDisconnectBtn').onclick = async () => {
    if (recording) { showNotice('Hentikan rekaman terlebih dahulu sebelum memutuskan USB.', 'error'); return; }
    try {
      await RailUSB.disconnect();
    } finally {
      $('usbConnectBtn').disabled = false;
      $('startRecordBtn').disabled = true;
      $('stopRecordBtn').disabled = true;
      recording = false;
      $('usbDisconnectBtn').disabled = true;
      $('usbDeviceInfo').textContent = 'Status: Terputus · Port Serial USB';
      $('usbFiles').hidden = true;
      showNotice('Koneksi USB diputuskan.');
    }
  };

  function downloadCsv(fileName, content) {
    const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  $('dlWin').onclick = () => {
    if (!activeAnalysis) return;
    const rName = activeAnalysis.roadName || 'Ruas_Jalan';
    const rows = [
      'ruas_jalan,segmen,sta_awal_m,sta_akhir_m,panjang_m,getaran_puncak_ms2,klasifikasi',
      ...activeAnalysis.segments.map(s =>
        `"${rName}",${s.idx + 1},${s.startM},${s.endM},${s.lengthM},${s.peakVib.toFixed(2)},"${condLabel(s.cond)}"`
      )
    ].join('\n');
    downloadCsv(`Laporan_${rName.replace(/[^a-zA-Z0-9]+/g, '_')}.csv`, rows);
  };

  $('dlSample').onclick = () => {
    if (!activeAnalysis) return;
    const rows = [
      'waktu_s,percepatan_sumbu_ms2,perubahan_sumbu_ms2,status',
      ...activeAnalysis.samples.map(s => `${s.t.toFixed(3)},${s.axis.toFixed(2)},${s.change.toFixed(2)},${s.status}`)
    ].join('\n');
    downloadCsv('Log_Sensor_Mentah.csv', rows);
  };

  async function init() {
    try {
      historyList = await dbGetAll();
      updateHistoryBadge();
    } catch (e) {}
    setInterval(() => {
      $('clock').textContent = new Date().toLocaleTimeString('id-ID');
    }, 1000);
    $('clock').textContent = new Date().toLocaleTimeString('id-ID');
  }

  init();
})();
