// SRT / WebVTT parsing. Cues are rendered by app.js so a VLC-style delay can be applied.
(function () {
  function toSeconds(ts) {
    const m = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/.exec(ts.trim());
    if (!m) return NaN;
    return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
  }

  function clean(text) {
    return text
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
      .trim();
  }

  function parse(raw) {
    const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = text.split(/\n{2,}/);
    const cues = [];
    for (const block of blocks) {
      const lines = block.split('\n').filter((l) => l.trim() !== '');
      const i = lines.findIndex((l) => l.includes('-->'));
      if (i < 0) continue;
      const [a, b] = lines[i].split('-->');
      const start = toSeconds(a);
      const end = toSeconds(b.trim().split(/\s+/)[0]);
      const body = clean(lines.slice(i + 1).join('\n'));
      if (!isNaN(start) && !isNaN(end) && body) cues.push({ start, end, text: body });
    }
    cues.sort((x, y) => x.start - y.start);
    return cues;
  }

  function active(cues, t) {
    let lo = 0, hi = cues.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    const out = [];
    for (let k = idx; k >= 0 && k > idx - 6; k--) if (cues[k].end > t) out.unshift(cues[k].text);
    return out;
  }

  window.Subtitles = { parse, active };
})();
