window.RailUSB = (() => {
  let port = null, reader = null, writer = null, queue = new Uint8Array(0), pending = [], reading = false;
  const decoder = new TextDecoder();
  function push(chunk) { const merged = new Uint8Array(queue.length + chunk.length); merged.set(queue); merged.set(chunk, queue.length); queue = merged; wake(); }
  function wake() {
    while (pending.length) {
      const p = pending[0];
      if (p.kind === 'line') {
        const i = queue.indexOf(10); if (i < 0) break;
        const bytes = queue.slice(0, i); queue = queue.slice(i + 1); pending.shift(); clearTimeout(p.timer);
        p.resolve(decoder.decode(bytes).replace(/\r$/, '').trim());
      } else {
        if (queue.length < p.size) break;
        const out = queue.slice(0, p.size); queue = queue.slice(p.size); pending.shift(); clearTimeout(p.timer); p.resolve(out);
      }
    }
  }
  async function pump() {
    if (reading) return; reading = true;
    try { while (port && reader) { const { value, done } = await reader.read(); if (done) break; if (value) push(value); } }
    catch (e) { pending.splice(0).forEach(p => { clearTimeout(p.timer); p.reject(e); }); }
    finally { reading = false; }
  }
  function readLine(timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const p = { kind: 'line', resolve, reject };
      p.timer = setTimeout(() => { const i = pending.indexOf(p); if (i >= 0) pending.splice(i, 1); reject(new Error('Timeout membaca respons Arduino.')); }, timeoutMs);
      pending.push(p); wake();
    });
  }
  function readExact(size, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const p = { kind: 'bytes', size, resolve, reject };
      p.timer = setTimeout(() => { const i = pending.indexOf(p); if (i >= 0) pending.splice(i, 1); reject(new Error('Timeout transfer data MicroSD.')); }, timeoutMs);
      pending.push(p); wake();
    });
  }
  async function writeLine(line) {
    if (!writer) throw new Error('Port serial belum terhubung.');
    await writer.write(new TextEncoder().encode(line + '\n'));
  }
  async function waitFor(predicate, timeout = 8000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const line = await readLine(end - Date.now()); if (predicate(line)) return line; }
    throw new Error('Arduino tidak memberikan respons yang diharapkan.');
  }
  async function connect(baud = 9600) {
    if (!('serial' in navigator)) throw new Error('Gunakan Chrome atau Edge versi terbaru melalui localhost/HTTPS untuk Web Serial.');
    if (port) throw new Error('Perangkat sudah terhubung.');
    port = await navigator.serial.requestPort();
    try {
      await port.open({ baudRate: Number(baud) || 9600, bufferSize: 4096 });
      try { await port.setSignals({ dataTerminalReady: false }); } catch {}
      reader = port.readable.getReader(); writer = port.writable.getWriter(); queue = new Uint8Array(0); pump();
      await new Promise(r => setTimeout(r, 2300));
      await writeLine('PING');
      await waitFor(line => line === 'PONG' || line.startsWith('ERROR:'), 5000).then(line => { if (line !== 'PONG') throw new Error(line); });
      return true;
    } catch (e) { await disconnect(); throw e; }
  }
  async function start() { await writeLine('START'); const line = await waitFor(x => x.startsWith('START_OK') || x.startsWith('ERROR:'), 8000); if (!line.startsWith('START_OK')) throw new Error(line); return line.split('|')[1] || ''; }
  async function stop() {
    await writeLine('STOP');
    const end = Date.now() + 12000; let result = '';
    while (Date.now() < end) { const line = await readLine(end - Date.now()); if (line.startsWith('STOP_OK')) result = line; if (line.startsWith('SAVE_STATUS:')) { if (line.endsWith('SUCCESS')) return result; throw new Error('Arduino melaporkan penyimpanan gagal.'); } if (line.startsWith('ERROR:')) throw new Error(line); }
    throw new Error('Tidak menerima konfirmasi penyimpanan setelah STOP.');
  }
  async function listFiles() {
    await writeLine('LIST'); const files = [], end = Date.now() + 10000;
    while (Date.now() < end) {
      const line = await readLine(end - Date.now());
      if (line === 'END_LIST') return files;
      if (line === 'BEGIN_LIST' || !line) continue;
      if (line.startsWith('ERR:')) throw new Error('Arduino: ' + line.slice(4));
      if (/^JALAN\d{2}\.BIN$/i.test(line)) files.push({ name: line, size: null });
    }
    throw new Error('Daftar file tidak selesai diterima (END_LIST tidak ditemukan).');
  }
  async function readFileBuffer(name, onProgress = () => {}) {
    if (!/^JALAN\d{2}\.BIN$/i.test(name)) throw new Error('Nama file BIN tidak valid.');
    await writeLine('GET ' + name);
    const line = await waitFor(x => x.startsWith('SIZE:') || x.startsWith('ERR:'), 10000);
    if (line.startsWith('ERR:')) throw new Error(line);
    const size = Number(line.slice(5));
    if (!Number.isSafeInteger(size) || size <= 0 || size > 32 * 1024 * 1024) throw new Error('Ukuran file tidak valid atau kosong.');
    const cocok9 = size % 9 === 0;
    const cocok13 = size % 13 === 0;
    if (!cocok9 && !cocok13) {
      throw new Error(`Ukuran file ${size} byte tidak cocok dengan record BIN 9-byte maupun 13-byte. File tetap tersimpan di MicroSD; transfer dibatalkan agar data asli tidak berubah.`);
    }
    const result = new Uint8Array(size); let offset = 0;
    while (offset < size) { const part = await readExact(Math.min(512, size - offset)); result.set(part, offset); offset += part.length; onProgress(Math.round(offset / size * 100)); }
    return result.buffer;
  }
  async function disconnect() {
    try { if (reader) { await reader.cancel(); reader.releaseLock(); } } catch {}
    try { if (writer) writer.releaseLock(); } catch {}
    try { if (port) await port.close(); } catch {}
    port = reader = writer = null; queue = new Uint8Array(0);
    pending.splice(0).forEach(p => { clearTimeout(p.timer); p.reject(new Error('Koneksi USB diputus.')); });
  }
  return { connect, start, stop, listFiles, readFileBuffer, disconnect, isConnected: () => !!port };
})();
