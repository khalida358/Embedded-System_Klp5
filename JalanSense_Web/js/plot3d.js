window.Plot3D = (() => {
  let data = null;
  let canvas, ctx;
  let asphaltPattern = null;

  function buildAsphaltPattern() {
    const off = document.createElement("canvas");
    off.width = 96;
    off.height = 96;
    const octx = off.getContext("2d");
    octx.fillStyle = "#2b3138";
    octx.fillRect(0, 0, 96, 96);

    for (let i = 0; i < 420; i++) {
      const x = (i * 37) % 96;
      const y = (i * 53) % 96;
      const v = (i % 3 === 0) ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.08)";
      octx.fillStyle = v;
      octx.fillRect(x, y, 1.5, 1.5);
    }
    return ctx.createPattern(off, "repeat");
  }

  function resize() {
    if (!canvas || !ctx) return;

    // Ambil ukuran tampilan canvas, bukan ukuran internal pixel canvas.
    const rect = canvas.getBoundingClientRect();

    // Saat halaman tersembunyi, tunggu sampai halaman ditampilkan.
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(rect.width * dpr);
    const pixelHeight = Math.round(rect.height * dpr);

    // Ubah resolusi internal hanya jika ukurannya memang berubah.
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    // Semua koordinat gambar tetap menggunakan satuan CSS pixel.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function setData(analysis) {
    data = analysis;
    draw();
  }

  function roadGeometry(p, w, h) {
    const horizonY = h * 0.22;
    const bottomY = h * 0.97;
    const ease = Math.pow(p, 1.42);
    const y = horizonY + (bottomY - horizonY) * ease;
    const cx = w * 0.50;
    const halfWidth = w * (0.075 + 0.355 * ease);
    return { y, cx, halfWidth, scale: 0.22 + 0.98 * ease };
  }

  function drawGuardrails(w, h) {
    const posts = 14;
    for (let side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= posts; i++) {
        const p = i / posts;
        const g = roadGeometry(p, w, h);
        const rx = g.cx + side * (g.halfWidth * 1.15);
        const ry = g.y - 7 * g.scale;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.strokeStyle = "rgba(180, 194, 206, 0.38)";
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let i = 1; i <= posts; i++) {
        const p = i / posts;
        const g = roadGeometry(p, w, h);
        const rx = g.cx + side * (g.halfWidth * 1.15);
        ctx.fillStyle = "rgba(148, 163, 176, 0.45)";
        ctx.fillRect(rx - 1.2 * g.scale, g.y - 9 * g.scale, 2.4 * g.scale, 9 * g.scale);
      }
    }
  }

  function drawPotholeDetail(x, y, scale, isHeavy, seed) {
    const rx = (isHeavy ? 38 : 13) * scale;
    const ry = (isHeavy ? 16 : 5) * scale;

    ctx.save();
    ctx.translate(x, y);

    ctx.strokeStyle = "rgba(15, 18, 22, 0.55)";
    ctx.lineWidth = Math.max(0.8, 1.0 * scale);
    for (let c = 0; c < (isHeavy ? 5 : 3); c++) {
      const ang = (c * 1.3) + seed;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rx * 0.9, Math.sin(ang) * ry * 0.9);
      ctx.lineTo(Math.cos(ang + 0.15) * rx * 1.45, Math.sin(ang + 0.15) * ry * 1.45);
      ctx.stroke();
    }

    ctx.beginPath();
    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const jag = 1.0 + 0.12 * Math.sin(ang * 4 + seed) + 0.06 * Math.cos(ang * 7 - seed);
      const px = Math.cos(ang) * rx * 1.15 * jag;
      const py = Math.sin(ang) * ry * 1.15 * jag;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = isHeavy ? "#5a3433" : "#49443c";
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const jag = 1.0 + 0.08 * Math.sin(ang * 4 + seed);
      const px = Math.cos(ang) * rx * jag;
      const py = Math.sin(ang) * ry * jag + (isHeavy ? 1.4 * scale : 0.6 * scale);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = isHeavy ? "#1b1112" : "#2a2723";
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(0, isHeavy ? 2.6 * scale : 1.1 * scale, rx * 0.66, ry * 0.56, 0, 0, Math.PI * 2);
    ctx.fillStyle = isHeavy ? "#100e0f" : "#191716";
    ctx.fill();

    ctx.strokeStyle = isHeavy ? "rgba(215, 123, 117, 0.72)" : "rgba(215, 173, 104, 0.60)";
    ctx.lineWidth = Math.max(1, 1.3 * scale);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.stroke();

    ctx.restore();
  }

  function drawWavyPatch(x, y, scale, seed) {
    ctx.save();
    ctx.translate(x, y);
    const width = 34 * scale;
    const height = 7 * scale;
    ctx.strokeStyle = "rgba(232, 183, 91, 0.95)";
    ctx.lineWidth = Math.max(1.2, 2.0 * scale);
    for (let line = -1; line <= 1; line++) {
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const px = -width + (i / 24) * width * 2;
        const py = line * height + Math.sin(i * 0.72 + seed + line) * height * 0.42;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPin(x, y, code, text, color) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath();
    ctx.ellipse(x, y, 7, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y - 15, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 8);
    ctx.lineTo(x + 5, y - 8);
    ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#fff";
    ctx.font = "700 10px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(code, x, y - 11.5);

    ctx.font = "600 10.5px Inter, sans-serif";
    const tw = ctx.measureText(text).width + 14;
    ctx.fillStyle = "rgba(15, 21, 27, 0.92)";
    ctx.strokeStyle = "#34424e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - tw / 2, y - 46, tw, 19, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(text, x, y - 33);
    ctx.restore();
  }

  function drawSegmentTag(x, y, title, sub, accentColor, alignRight) {
    ctx.save();
    ctx.font = "600 11px Inter, sans-serif";
    const w1 = ctx.measureText(title).width;
    ctx.font = "400 10px Inter, sans-serif";
    const w2 = ctx.measureText(sub).width;
    const boxW = Math.max(w1, w2) + 18;
    const boxH = 34;

    const dir = alignRight ? 1 : -1;
    const elbowX = x + dir * 36;
    const boxX = alignRight ? elbowX : elbowX - boxW;
    const boxY = y - boxH / 2;

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(elbowX, y);
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(15, 21, 27, 0.94)";
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f1f5f9";
    ctx.font = "600 10.5px Inter, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(title, boxX + 9, boxY + 14);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "400 10px Inter, sans-serif";
    ctx.fillText(sub, boxX + 9, boxY + 27);
    ctx.restore();
  }

  function draw() {
    if (!canvas || !ctx) return;

    const w = canvas.clientWidth;
    const h = canvas.clientHeight;

    // Jangan menggambar dengan ukuran nol ketika halaman masih tersembunyi.
    if (w <= 0 || h <= 0) return;

    ctx.clearRect(0, 0, w, h);

    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.23);
    sky.addColorStop(0, "#10171e");
    sky.addColorStop(1, "#1b2631");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.23);

    const ground = ctx.createLinearGradient(0, h * 0.22, 0, h);
    ground.addColorStop(0, "#192420");
    ground.addColorStop(1, "#131c18");
    ctx.fillStyle = ground;
    ctx.fillRect(0, h * 0.22, w, h * 0.78);

    const far = roadGeometry(0, w, h);
    const near = roadGeometry(1, w, h);

    ctx.fillStyle = "#293036";
    ctx.beginPath();
    ctx.moveTo(far.cx - far.halfWidth * 1.14, far.y);
    ctx.lineTo(far.cx + far.halfWidth * 1.14, far.y);
    ctx.lineTo(near.cx + near.halfWidth * 1.14, near.y);
    ctx.lineTo(near.cx - near.halfWidth * 1.14, near.y);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(far.cx - far.halfWidth, far.y);
    ctx.lineTo(far.cx + far.halfWidth, far.y);
    ctx.lineTo(near.cx + near.halfWidth, near.y);
    ctx.lineTo(near.cx - near.halfWidth, near.y);
    ctx.closePath();
    ctx.fillStyle = asphaltPattern || "#2d333a";
    ctx.fill();

    const shade = ctx.createLinearGradient(0, far.y, 0, near.y);
    shade.addColorStop(0, "rgba(255,255,255,0.06)");
    shade.addColorStop(0.5, "rgba(0,0,0,0.0)");
    shade.addColorStop(1, "rgba(0,0,0,0.22)");
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.restore();

    drawGuardrails(w, h);

    ctx.strokeStyle = "rgba(226, 232, 240, 0.80)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(far.cx - far.halfWidth * 0.91, far.y);
    ctx.lineTo(near.cx - near.halfWidth * 0.91, near.y);
    ctx.moveTo(far.cx + far.halfWidth * 0.91, far.y);
    ctx.lineTo(near.cx + near.halfWidth * 0.91, near.y);
    ctx.stroke();

    const dashCount = 12;
    for (let i = 0; i < dashCount; i++) {
      const p0 = i / dashCount;
      const p1 = (i + 0.48) / dashCount;
      const g0 = roadGeometry(p0, w, h);
      const g1 = roadGeometry(p1, w, h);

      ctx.strokeStyle = "rgba(241, 245, 249, 0.84)";
      ctx.lineWidth = Math.max(1.2, 3.4 * g0.scale);
      ctx.beginPath();
      ctx.moveTo(g0.cx, g0.y);
      ctx.lineTo(g1.cx, g1.y);
      ctx.stroke();
    }

    if (!data || !data.segments || !data.segments.length) {
      ctx.fillStyle = "#9aa8b2";
      ctx.font = "12.5px Inter, Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Hubungkan perangkat USB atau impor berkas MicroSD untuk memetakan kondisi ruas jalan", w * 0.5, h * 0.64);
      return;
    }

    const totalM = Math.max(1, data.totalMeters || 1000);

    data.segments.forEach(seg => {
      const pStart = 0.95 - (seg.startM / totalM) * 0.89;
      const pEnd = 0.95 - (seg.endM / totalM) * 0.89;
      const gA = roadGeometry(pStart, w, h);
      const gB = roadGeometry(pEnd, w, h);
      const fill = seg.cond === 2 ? "rgba(220, 65, 65, 0.27)" : seg.cond === 1 ? "rgba(230, 170, 55, 0.20)" : "rgba(70, 190, 130, 0.13)";
      const edge = seg.cond === 2 ? "rgba(244, 82, 82, 0.95)" : seg.cond === 1 ? "rgba(244, 190, 73, 0.95)" : "rgba(75, 205, 142, 0.90)";

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(gB.cx - gB.halfWidth * 0.90, gB.y);
      ctx.lineTo(gB.cx + gB.halfWidth * 0.90, gB.y);
      ctx.lineTo(gA.cx + gA.halfWidth * 0.90, gA.y);
      ctx.lineTo(gA.cx - gA.halfWidth * 0.90, gA.y);
      ctx.closePath();
      ctx.fill();

      // Penanda warna mengikuti klasifikasi data pada seluruh lebar segmen.
      ctx.strokeStyle = edge;
      ctx.lineWidth = Math.max(2, 3.2 * ((gA.scale + gB.scale) / 2));
      ctx.beginPath();
      ctx.moveTo(gA.cx - gA.halfWidth * 0.82, gA.y);
      ctx.lineTo(gB.cx - gB.halfWidth * 0.82, gB.y);
      ctx.moveTo(gA.cx + gA.halfWidth * 0.82, gA.y);
      ctx.lineTo(gB.cx + gB.halfWidth * 0.82, gB.y);
      ctx.stroke();
    });

    data.segments.forEach((seg, idx) => {
      if (seg.cond === 0) return;
      const midM = (seg.startM + seg.endM) / 2;
      const pMid = 0.95 - (midM / totalM) * 0.89;
      const g = roadGeometry(pMid, w, h);

      if (seg.cond === 2) {
        const holeX = g.cx + g.halfWidth * 0.34;
        drawPotholeDetail(holeX, g.y, g.scale, true, idx + 1.3);

        if (seg.lengthM > totalM * 0.12) {
          const g2 = roadGeometry(Math.min(0.93, pMid + 0.045), w, h);
          drawPotholeDetail(g2.cx - g2.halfWidth * 0.28, g2.y, g2.scale * 0.85, true, idx + 3.7);
        }

        drawSegmentTag(
          holeX, g.y,
          `Rusak Berat (${seg.startM}–${seg.endM} m)`,
          `Puncak ${seg.peakVib.toFixed(1)} m/s²`,
          "#d77b75",
          true
        );
      } else if (seg.cond === 1) {
        const waveX = g.cx - g.halfWidth * 0.28;
        drawWavyPatch(waveX, g.y, g.scale, idx + 2.1);
        const g2 = roadGeometry(Math.max(0.08, pMid - 0.025), w, h);
        drawWavyPatch(g2.cx + g2.halfWidth * 0.20, g2.y, g2.scale * 0.78, idx + 5.4);

        drawSegmentTag(
          waveX, g.y,
          `Rusak Ringan (${seg.startM}–${seg.endM} m)`,
          `Puncak ${seg.peakVib.toFixed(1)} m/s²`,
          "#efbd55",
          false
        );
      }
    });

    const gStart = roadGeometry(0.95, w, h);
    const gEnd = roadGeometry(0.06, w, h);
    drawPin(gStart.cx - gStart.halfWidth * 0.72, gStart.y, "A", "STA Awal (0 m)", "#3b82f6");
    drawPin(gEnd.cx + gEnd.halfWidth * 0.72, gEnd.y, "B", `STA Akhir (${totalM} m)`, "#3b82f6");
  }

  function init() {
    canvas = document.getElementById("c3d");
    ctx = canvas.getContext("2d");
    asphaltPattern = buildAsphaltPattern();
    window.addEventListener("resize", resize);
    resize();
  }

  document.addEventListener("DOMContentLoaded", init);

  // setData untuk memasukkan analisis, resize untuk menggambar ulang
  // setelah halaman/canvas ditampilkan atau ukuran area berubah.
  return {
    setData,
    resize
  };
})();
