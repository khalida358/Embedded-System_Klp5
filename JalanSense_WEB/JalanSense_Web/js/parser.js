/* JalanSense parser: supports legacy 13-byte records and current 9-byte records.
   Legacy 13-byte layout (little-endian): uint32 time(ms), int16 AX*100,
   int16 AY*100, int16 AZ*100, uint16 vibration*100, uint8 oldStatus.
   Current 9-byte layout: uint32 time(ms), int16 AY*100,
   uint16 deltaAY*100, uint8 status.
   Legacy records are reclassified using the current firmware formula:
   deltaAY = abs(AY - 9.81), with thresholds 2.0 and 4.0 m/s^2.
*/
window.Parser = (() => {
  const LEGACY_SIZE = 13;
  const CURRENT_SIZE = 9;
  const classify = value => value >= 4 ? 2 : value >= 2 ? 1 : 0;

  function parseLegacy13(buffer, fileName) {
    const dv = new DataView(buffer), samples = [];
    for (let off = 0; off < buffer.byteLength; off += LEGACY_SIZE) {
      const ms = dv.getUint32(off, true);
      const ax = dv.getInt16(off + 4, true) / 100;
      const ay = dv.getInt16(off + 6, true) / 100;
      const az = dv.getInt16(off + 8, true) / 100;
      const oldVibration = dv.getUint16(off + 10, true) / 100;
      const oldStatus = dv.getUint8(off + 12);
      if (oldStatus > 2 || ![ax, ay, az, oldVibration].every(Number.isFinite))
        throw new Error(`Data BIN format lama tidak valid pada record ${off / LEGACY_SIZE + 1}.`);
      const change = Math.abs(ay - 9.81);
      samples.push({ t: ms / 1000, axis: ay, ay, ax, az, change, vib: change,
        status: classify(change), oldVibration, oldStatus });
    }
    if (!samples.length) throw new Error('Tidak ada record format lama.');
    const first = samples[0].t;
    samples.forEach(s => s.t -= first);
    return { fileName, format: 'BIN lama (13-byte, klasifikasi ulang berdasarkan AY)', samples,
      labeled: true, axisLabel: 'AY', reclassified: true };
  }

  function parseCurrent9(buffer, fileName) {
    const dv = new DataView(buffer), samples = [];
    for (let off = 0; off < buffer.byteLength; off += CURRENT_SIZE) {
      const ms = dv.getUint32(off, true);
      const ay = dv.getInt16(off + 4, true) / 100;
      const change = dv.getUint16(off + 6, true) / 100;
      const status = dv.getUint8(off + 8);
      if (status > 2 || !Number.isFinite(ay) || !Number.isFinite(change))
        throw new Error(`Data BIN format baru tidak valid pada record ${off / CURRENT_SIZE + 1}.`);
      samples.push({ t: ms / 1000, axis: ay, ay, change, vib: change, status });
    }
    if (!samples.length) throw new Error('Tidak ada record format baru.');
    const first = samples[0].t;
    samples.forEach(s => s.t -= first);
    return { fileName, format: 'BIN baru (9-byte, AY)', samples, labeled: true, axisLabel: 'AY' };
  }

  function scoreLayout(buffer, size, statusOffset) {
    const dv = new DataView(buffer);
    let validStatus = 0, monotonic = 0, previous = -1;
    const count = buffer.byteLength / size;
    for (let i = 0; i < count; i++) {
      const off = i * size;
      const status = dv.getUint8(off + statusOffset);
      if (status <= 2) validStatus++;
      const t = dv.getUint32(off, true);
      if (i === 0 || t >= previous) monotonic++;
      previous = t;
    }
    return (validStatus / count) * 0.65 + (monotonic / count) * 0.35;
  }

  function parseArduino(buffer, fileName) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0)
      throw new Error('Berkas BIN kosong.');
    const is13 = buffer.byteLength % LEGACY_SIZE === 0;
    const is9 = buffer.byteLength % CURRENT_SIZE === 0;
    if (is13 && !is9) return parseLegacy13(buffer, fileName);
    if (is9 && !is13) return parseCurrent9(buffer, fileName);
    if (is13 && is9) {
      const score13 = scoreLayout(buffer, LEGACY_SIZE, 12);
      const score9 = scoreLayout(buffer, CURRENT_SIZE, 8);
      return score13 >= score9 ? parseLegacy13(buffer, fileName) : parseCurrent9(buffer, fileName);
    }
    throw new Error(`Ukuran BIN ${buffer.byteLength} byte tidak cocok dengan format 13-byte maupun 9-byte. Sisa format 13-byte: ${buffer.byteLength % LEGACY_SIZE} byte; sisa format 9-byte: ${buffer.byteLength % CURRENT_SIZE} byte. File tidak diubah; perlu pemeriksaan struktur lebih lanjut.`);
  }

  function parseCSV(buffer, fileName) {
    const text = new TextDecoder().decode(buffer);
    const lines = text.split(/\r?\n/).filter(x => x.trim());
    if (!lines.length) throw new Error('CSV kosong.');
    const first = lines[0].toLowerCase();
    const hasHeader = /waktu|time|axis|ax|ay|perubahan|status/.test(first);
    const samples = [];
    for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
      const p = lines[i].split(/[,;\t]/).map(x => x.trim());
      const t = Number(p[0]), axis = Number(p[1]), change = Number(p[2]), status = Number(p[3]);
      if (![axis, change].every(Number.isFinite)) continue;
      samples.push({ t: Number.isFinite(t) ? t : (i - (hasHeader ? 1 : 0)) * .1, axis, ay: axis, change, vib: change,
        status: Number.isInteger(status) && status >= 0 && status <= 2 ? status : classify(change) });
    }
    if (!samples.length) throw new Error('CSV harus berisi kolom waktu, percepatan_sumbu, perubahan_sumbu, status.');
    const t0 = samples[0].t; samples.forEach(s => s.t -= t0);
    return { fileName, format: 'CSV', samples, labeled: true, axisLabel: 'AY' };
  }

  function parseBuffer(buffer, fileName = 'JALAN01.BIN') {
    if (!buffer || !buffer.byteLength) throw new Error('Berkas kosong.');
    const ext = fileName.toLowerCase();
    if (ext.endsWith('.bin')) return parseArduino(buffer, fileName);
    if (ext.endsWith('.csv') || ext.endsWith('.txt')) return parseCSV(buffer, fileName);
    throw new Error('Format tidak didukung. Gunakan BIN 13-byte, BIN 9-byte, atau CSV.');
  }
  return { parseBuffer, RECORD_SIZE: CURRENT_SIZE, LEGACY_RECORD_SIZE: LEGACY_SIZE };
})();
