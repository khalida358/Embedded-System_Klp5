window.DSP = (() => {
  function analyze(parsed, totalMeters = 1000) {
    const samples = parsed.samples || [];
    const n = samples.length;
    if (!n) return { ...parsed, segments: [], totalMeters, counts: [0, 0, 0] };

    const blockCount = Math.min(20, Math.max(6, Math.floor(n / 10)));
    const rawBlocks = [];

    for (let i = 0; i < blockCount; i++) {
      const s0 = Math.floor((i / blockCount) * n);
      const s1 = Math.max(s0 + 1, Math.floor(((i + 1) / blockCount) * n));
      const part = samples.slice(s0, s1);

      let maxStatus = 0;
      let peakVib = 0;
      for (const s of part) {
        if (s.vib > peakVib) peakVib = s.vib;
        const st = Number.isInteger(s.status) ? s.status : (s.vib >= 4.0 ? 2 : s.vib >= 2.0 ? 1 : 0);
        if (st > maxStatus) maxStatus = st;
      }

      rawBlocks.push({
        startM: Math.round((i / blockCount) * totalMeters),
        endM: Math.round(((i + 1) / blockCount) * totalMeters),
        peakVib,
        cond: maxStatus
      });
    }

    const segments = [];
    for (const b of rawBlocks) {
      const prev = segments[segments.length - 1];
      if (prev && prev.cond === b.cond) {
        prev.endM = b.endM;
        prev.peakVib = Math.max(prev.peakVib, b.peakVib);
      } else {
        segments.push({ ...b });
      }
    }

    const counts = [0, 0, 0];
    segments.forEach((seg, idx) => {
      seg.idx = idx;
      seg.lengthM = Math.max(1, seg.endM - seg.startM);
      counts[seg.cond] += seg.lengthM;
    });

    return { ...parsed, segments, totalMeters, counts };
  }

  return { analyze };
})();
