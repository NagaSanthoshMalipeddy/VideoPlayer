// Reads embedded text subtitles (MKV/WebM S_TEXT/*, MP4/MOV tx3g) and chapters (MKV Chapters, MP4 chpl / chapter tracks).
const fs = require('fs');
const zlib = require('zlib');

class ChunkReader {
  constructor(fh, size, chunk) { this.fh = fh; this.size = size; this.chunk = chunk; this.buf = Buffer.alloc(0); this.pos = 0; }
  async read(pos, len) {
    len = Math.max(0, Math.min(len, this.size - pos));
    if (pos < this.pos || pos + len > this.pos + this.buf.length) {
      const n = Math.min(Math.max(len, this.chunk), this.size - pos);
      const b = Buffer.allocUnsafe(n);
      const { bytesRead } = await this.fh.read(b, 0, n, pos);
      this.buf = b.subarray(0, bytesRead); this.pos = pos;
    }
    return this.buf.subarray(pos - this.pos, pos - this.pos + len);
  }
}

// ---------- SRT output ----------
function srtTime(s) {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}
function toSrt(cues) {
  cues.sort((a, b) => a.start - b.start);
  cues.forEach((c, i) => { if (c.end == null) c.end = Math.min(c.start + 5, cues[i + 1] ? cues[i + 1].start : Infinity); });
  return cues.filter((c) => c.text && c.end > c.start)
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}`).join('\n\n') + '\n';
}
const cleanText = (s) => s.replace(/\r/g, '').replace(/\n{2,}/g, '\n').trim();

// ---------- Matroska ----------
function readVint(buf, off, keepMarker) {
  const first = buf[off];
  if (!first || off >= buf.length) return null;
  let len = 1, mask = 0x80;
  while (!(first & mask)) { len++; mask >>= 1; }
  if (off + len > buf.length) return null;
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) { value = value * 256 + buf[off + i]; if (buf[off + i] !== 0xff) allOnes = false; }
  return { value, len, unknown: !keepMarker && allOnes };
}
function* elements(b, start = 0, end = b.length) {
  let p = start;
  while (p < end) {
    const id = readVint(b, p, true); if (!id) return;
    const size = readVint(b, p + id.len); if (!size) return;
    const data = p + id.len + size.len;
    const stop = size.unknown ? end : Math.min(end, data + size.value);
    yield { id: id.value, data, end: stop };
    p = stop;
  }
}
const uint = (b, s, e) => { let v = 0; for (let i = s; i < e; i++) v = v * 256 + b[i]; return v; };

function parseCompression(b, s, e) {
  for (const enc of elements(b, s, e)) if (enc.id === 0x6240) {
    for (const c of elements(b, enc.data, enc.end)) if (c.id === 0x5034) {
      const comp = { algo: 0, settings: Buffer.alloc(0) };
      for (const x of elements(b, c.data, c.end)) {
        if (x.id === 0x4254) comp.algo = uint(b, x.data, x.end);
        if (x.id === 0x4255) comp.settings = Buffer.from(b.subarray(x.data, x.end));
      }
      return comp;
    }
  }
  return null;
}
function parseTracks(b) {
  const tracks = [];
  for (const te of elements(b)) {
    if (te.id !== 0xAE) continue;
    const t = { lang: 'eng', name: '', def: true, forced: false, comp: null };
    for (const c of elements(b, te.data, te.end)) {
      const str = () => b.toString('utf8', c.data, c.end).replace(/\0+$/, '');
      switch (c.id) {
        case 0xD7: t.num = uint(b, c.data, c.end); break;
        case 0x83: t.type = uint(b, c.data, c.end); break;
        case 0x86: t.codec = str(); break;
        case 0x22B59C: t.lang = str(); break;
        case 0x536E: t.name = str(); break;
        case 0x88: t.def = uint(b, c.data, c.end) === 1; break;
        case 0x55AA: t.forced = uint(b, c.data, c.end) === 1; break;
        case 0x6D80: t.comp = parseCompression(b, c.data, c.end); break;
      }
    }
    tracks.push(t);
  }
  return tracks;
}
function parseChapters(b) {
  const out = [];
  for (const ed of elements(b)) {
    if (ed.id !== 0x45B9) continue;
    for (const at of elements(b, ed.data, ed.end)) {
      if (at.id !== 0xB6) continue;
      let t = null, title = '', hidden = false;
      for (const c of elements(b, at.data, at.end)) {
        if (c.id === 0x91) t = uint(b, c.data, c.end) / 1e9;
        else if (c.id === 0x98) hidden = uint(b, c.data, c.end) === 1;
        else if (c.id === 0x80 && !title) for (const d of elements(b, c.data, c.end)) if (d.id === 0x85) title = b.toString('utf8', d.data, d.end).trim();
      }
      if (t != null && !hidden) out.push({ t, title });
    }
    if (out.length) break; // first edition only
  }
  return out.sort((a, b2) => a.t - b2.t);
}
function blockText(track, payload) {
  let data = payload;
  if (track.comp) {
    if (track.comp.algo === 0) data = zlib.inflateSync(data);
    else if (track.comp.algo === 3) data = Buffer.concat([track.comp.settings, data]);
    else return '';
  }
  let text = data.toString('utf8');
  if (/^S_TEXT\/(ASS|SSA)$/.test(track.codec)) {
    // Block = ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
    text = text.split(',').slice(8).join(',');
    if (/\{[^}]*\\p[1-9]/.test(text)) return '';
    text = text.replace(/\\N/gi, '\n').replace(/\\h/g, ' ');
  }
  return cleanText(text);
}

async function fromMatroska(r, isStale) {
  let scale = 1e6, cluster = 0, pos = 0, segData = 0, chaptersAt = null, scanning = false;
  let chapters = null, audioTracks = 0;
  const unsupported = [];
  const subs = new Map(); // track number -> { track, cues }
  const readElement = async (at) => {
    const head = await r.read(at, 12);
    const id = readVint(head, 0, true), sz = id && readVint(head, id.len);
    if (!sz || sz.unknown) return null;
    return Buffer.from(await r.read(at + id.len + sz.len, sz.value));
  };
  const subBlock = (b, off, end, duration) => {
    const tn = readVint(b, off); const s = tn && subs.get(tn.value); if (!s) return;
    const rel = b.readInt16BE(off + tn.len);
    if (b[off + tn.len + 2] & 0x06) return; // laced blocks are not used for subtitles
    const start = ((cluster + rel) * scale) / 1e9;
    s.cues.push({ start, end: duration == null ? null : start + (duration * scale) / 1e9, text: blockText(s.track, b.subarray(off + tn.len + 3, end)) });
  };
  while (pos < r.size) {
    if (isStale()) return null;
    const head = await r.read(pos, 12);
    const id = readVint(head, 0, true); if (!id) break;
    const sz = readVint(head, id.len); if (!sz) break;
    const data = pos + id.len + sz.len;
    if (id.value === 0x18538067) { segData = data; pos = data; continue; }
    if (id.value === 0x1F43B675) {
      if (!scanning) {
        if (!chapters && chaptersAt != null) { const b = await readElement(segData + chaptersAt); if (b) chapters = parseChapters(b); }
        if (!subs.size) break; // no text subtitle tracks: nothing more to read
        scanning = true;
      }
      pos = data; continue;
    }
    if (sz.unknown) break;
    const end = data + sz.value;
    if (id.value === 0x114D9B74) {
      const b = await r.read(data, sz.value);
      for (const seek of elements(b)) {
        if (seek.id !== 0x4DBB) continue;
        let sid = 0, spos = null;
        for (const c of elements(b, seek.data, seek.end)) {
          if (c.id === 0x53AB) sid = uint(b, c.data, c.end);
          if (c.id === 0x53AC) spos = uint(b, c.data, c.end);
        }
        if (sid === 0x1043A770) chaptersAt = spos;
      }
    } else if (id.value === 0x1549A966) {
      const b = await r.read(data, sz.value);
      for (const c of elements(b)) if (c.id === 0x2AD7B1) scale = uint(b, c.data, c.end);
    } else if (id.value === 0x1654AE6B) {
      for (const t of parseTracks(await r.read(data, sz.value))) {
        if (t.type === 2) audioTracks++;
        if (t.type !== 0x11) continue;
        if (/^S_TEXT\//.test(t.codec || '')) subs.set(t.num, { track: t, cues: [] });
        else unsupported.push(t.codec);
      }
    } else if (id.value === 0x1043A770) {
      chapters = parseChapters(Buffer.from(await r.read(data, sz.value)));
    } else if (id.value === 0xE7) {
      cluster = uint(await r.read(data, sz.value), 0, sz.value);
    } else if (scanning && id.value === 0xA3) {
      const tn = readVint(await r.read(data, Math.min(8, sz.value)), 0);
      if (tn && subs.has(tn.value)) { const b = Buffer.from(await r.read(data, sz.value)); subBlock(b, 0, b.length, null); }
    } else if (scanning && id.value === 0xA0) {
      const peek = await r.read(data, Math.min(24, sz.value));
      const first = [...elements(peek)][0];
      const tn = first && first.id === 0xA1 && readVint(peek, first.data);
      if (tn && subs.has(tn.value)) {
        const b = Buffer.from(await r.read(data, sz.value));
        let block = null, duration = null;
        for (const c of elements(b)) {
          if (c.id === 0xA1) block = c;
          if (c.id === 0x9B) duration = uint(b, c.data, c.end);
        }
        if (block) subBlock(b, block.data, block.end, duration);
      }
    }
    pos = end;
  }
  const subtitles = [...subs.values()].filter((s) => s.cues.some((c) => c.text))
    .map(({ track: t, cues }) => ({ name: t.name, lang: t.lang, forced: t.forced, def: t.def, text: toSrt(cues) }));
  return { subtitles, unsupported, chapters: chapters || [], audioTracks };
}

// ---------- MP4 / MOV ----------
function* boxes(b, s = 0, e = b.length) {
  let p = s;
  while (p + 8 <= e) {
    let size = b.readUInt32BE(p), h = 8;
    if (size === 1) { size = Number(b.readBigUInt64BE(p + 8)); h = 16; } else if (size === 0) size = e - p;
    if (size < h || p + size > e) return;
    yield { type: b.toString('latin1', p + 4, p + 8), data: p + h, end: p + size };
    p += size;
  }
}
const box = (b, parent, ...path) => {
  let cur = parent;
  for (const t of path) { cur = [...boxes(b, cur.data, cur.end)].find((x) => x.type === t); if (!cur) return null; }
  return cur;
};

async function readTextSamples(moov, trak, r, isStale) {
  const stbl = box(moov, trak, 'mdia', 'minf', 'stbl');
  const mdhd = box(moov, trak, 'mdia', 'mdhd');
  if (!stbl || !mdhd) return null;
  const stts = box(moov, stbl, 'stts'), stsz = box(moov, stbl, 'stsz'), stsc = box(moov, stbl, 'stsc');
  const stco = box(moov, stbl, 'stco') || box(moov, stbl, 'co64');
  if (!stts || !stsz || !stsc || !stco) return null;
  const timescale = moov.readUInt32BE(mdhd.data + (moov[mdhd.data] === 1 ? 20 : 12));

  const durations = [];
  for (let i = 0, n = moov.readUInt32BE(stts.data + 4); i < n; i++) {
    const o = stts.data + 8 + i * 8;
    for (let k = moov.readUInt32BE(o); k > 0; k--) durations.push(moov.readUInt32BE(o + 4));
  }
  const fixed = moov.readUInt32BE(stsz.data + 4), count = moov.readUInt32BE(stsz.data + 8);
  const sizes = Array.from({ length: count }, (_, i) => fixed || moov.readUInt32BE(stsz.data + 12 + i * 4));
  const wide = stco.type === 'co64';
  const chunks = Array.from({ length: moov.readUInt32BE(stco.data + 4) }, (_, i) =>
    wide ? Number(moov.readBigUInt64BE(stco.data + 8 + i * 8)) : moov.readUInt32BE(stco.data + 8 + i * 4));
  const runs = Array.from({ length: moov.readUInt32BE(stsc.data + 4) }, (_, i) =>
    ({ first: moov.readUInt32BE(stsc.data + 8 + i * 12), per: moov.readUInt32BE(stsc.data + 12 + i * 12) }));

  const cues = [];
  let sample = 0, t = 0;
  for (let c = 0; c < chunks.length && sample < count; c++) {
    const run = runs.filter((x) => x.first <= c + 1).pop();
    let off = chunks[c];
    for (let k = 0; k < (run ? run.per : 1) && sample < count; k++, sample++) {
      if (isStale()) return null;
      const d = durations[sample] || 0;
      if (sizes[sample] > 2) {
        const b = await r.read(off, sizes[sample]);
        const text = cleanText(b.toString('utf8', 2, 2 + b.readUInt16BE(0)));
        if (text) cues.push({ start: t / timescale, end: (t + d) / timescale, text });
      }
      off += sizes[sample]; t += d;
    }
  }
  return cues;
}

async function fromMp4(r, isStale) {
  let pos = 0, moov = null, head = 8;
  while (pos + 8 <= r.size) {
    const h = await r.read(pos, 16);
    let size = h.readUInt32BE(0);
    if (size === 1) { size = Number(h.readBigUInt64BE(8)); head = 16; } else { head = 8; if (size === 0) size = r.size - pos; }
    if (size < head) return null;
    if (h.toString('latin1', 4, 8) === 'moov') { moov = Buffer.from(await r.read(pos, size)); break; }
    pos += size;
  }
  if (!moov) return null;
  const root = { data: head, end: moov.length };
  const traks = [...boxes(moov, root.data, root.end)].filter((b) => b.type === 'trak');
  const trackId = (trak) => { const t = box(moov, trak, 'tkhd'); return t ? moov.readUInt32BE(t.data + (moov[t.data] === 1 ? 20 : 12)) : 0; };
  const chapterIds = new Set();
  for (const trak of traks) {
    const chap = box(moov, trak, 'tref', 'chap');
    for (let p = chap ? chap.data : 0; chap && p + 4 <= chap.end; p += 4) chapterIds.add(moov.readUInt32BE(p));
  }

  const out = { subtitles: [], unsupported: [], chapters: [], audioTracks: 0 };
  for (const trak of traks) {
    const hdlr = box(moov, trak, 'mdia', 'hdlr');
    const handler = hdlr && moov.toString('latin1', hdlr.data + 8, hdlr.data + 12);
    if (handler === 'soun') { out.audioTracks++; continue; }
    if (chapterIds.has(trackId(trak))) {
      const cues = await readTextSamples(moov, trak, r, isStale);
      if (cues === null && isStale()) return null;
      if (cues && cues.length) out.chapters = cues.map((c) => ({ t: c.start, title: c.text }));
      continue;
    }
    if (handler !== 'sbtl' && handler !== 'text' && handler !== 'subt') continue;
    const stsd = box(moov, trak, 'mdia', 'minf', 'stbl', 'stsd');
    const format = stsd && moov.toString('latin1', stsd.data + 12, stsd.data + 16);
    if (format !== 'tx3g' && format !== 'text') { out.unsupported.push(format); continue; }
    const mdhd = box(moov, trak, 'mdia', 'mdhd');
    const packed = moov.readUInt16BE(mdhd.data + (moov[mdhd.data] === 1 ? 32 : 20));
    const lang = String.fromCharCode(((packed >> 10) & 31) + 0x60, ((packed >> 5) & 31) + 0x60, (packed & 31) + 0x60);
    const cues = await readTextSamples(moov, trak, r, isStale);
    if (cues === null && isStale()) return null;
    if (cues && cues.length) out.subtitles.push({ name: '', lang, forced: false, def: true, text: toSrt(cues) });
  }
  if (!out.chapters.length) {
    // Nero chapters: version(1) flags(3) [reserved(4) if v1] count(1) { start(8, 100ns) len(1) title }
    const chpl = box(moov, root, 'udta', 'chpl');
    if (chpl) {
      let p = chpl.data + 4 + (moov[chpl.data] ? 4 : 0);
      for (let n = moov[p++]; n > 0 && p + 9 <= chpl.end; n--) {
        const t = Number(moov.readBigUInt64BE(p)) / 1e7, len = moov[p + 8];
        out.chapters.push({ t, title: moov.toString('utf8', p + 9, p + 9 + len).trim() });
        p += 9 + len;
      }
    }
  }
  return out;
}

// Returns { subtitles: [{ name, lang, forced, def, text(SRT) }], unsupported: [codec], chapters: [{ t, title }], audioTracks } or null.
async function probeMedia(file, isStale = () => false) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const magic = Buffer.alloc(8);
    await fh.read(magic, 0, 8, 0);
    if (magic.readUInt32BE(0) === 0x1A45DFA3) return await fromMatroska(new ChunkReader(fh, size, 1 << 20), isStale);
    if (['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(magic.toString('latin1', 4, 8))) return await fromMp4(new ChunkReader(fh, size, 4096), isStale);
    return null;
  } finally {
    await fh.close();
  }
}

module.exports = { probeMedia };
