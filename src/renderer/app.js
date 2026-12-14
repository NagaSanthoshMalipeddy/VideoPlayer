/* NovaPlayer renderer */
(() => {
  const $ = (s) => document.querySelector(s);
  const video = $('#video');
  const stage = $('#stage');

  const MEDIA_RE = /\.(mp4|m4v|mkv|webm|mov|avi|ogv|3gp|ts|m2ts|mpg|mpeg|wmv|flv|mp3|m4a|aac|wav|flac|ogg|oga|opus|wma|aiff?|m3u)$/i;
  const SUB_RE = /\.(srt|vtt)$/i;
  const SPEEDS = [0.25, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  const EQ_FREQS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
  const EQ_PRESETS = {
    'Flat': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'Classical': [0, 0, 0, 0, 0, 0, -7.2, -7.2, -7.2, -9.6],
    'Club': [0, 0, 8, 5.6, 5.6, 5.6, 3.2, 0, 0, 0],
    'Dance': [9.6, 7.2, 2.4, 0, 0, -5.6, -7.2, -7.2, 0, 0],
    'Full bass': [-8, 9.6, 9.6, 5.6, 1.6, -4, -8, -10.4, -11.2, -11.2],
    'Full bass & treble': [7.2, 5.6, 0, -7.2, -4.8, 1.6, 8, 11.2, 12, 12],
    'Full treble': [-9.6, -9.6, -9.6, -4, 2.4, 11.2, 16, 16, 16, 16.8],
    'Headphones': [4.8, 11.2, 5.6, -3.2, -2.4, 1.6, 4.8, 9.6, 12.8, 14.4],
    'Large hall': [10.4, 10.4, 5.6, 5.6, 0, -4.8, -4.8, -4.8, 0, 0],
    'Live': [-4.8, 0, 4, 5.6, 5.6, 5.6, 4, 2.4, 2.4, 2.4],
    'Party': [7.2, 7.2, 0, 0, 0, 0, 0, 0, 7.2, 7.2],
    'Pop': [-1.6, 4.8, 7.2, 8, 5.6, 0, -2.4, -2.4, -1.6, -1.6],
    'Reggae': [0, 0, 0, -5.6, 0, 6.4, 6.4, 0, 0, 0],
    'Rock': [8, 4.8, -5.6, -8, -3.2, 4, 8.8, 11.2, 11.2, 11.2],
    'Ska': [-2.4, -4.8, -4, 0, 4, 5.6, 8.8, 9.6, 11.2, 9.6],
    'Soft': [4.8, 1.6, 0, -2.4, 0, 4, 8, 9.6, 11.2, 12],
    'Soft rock': [4, 4, 2.4, 0, -4, -5.6, -3.2, 0, 2.4, 8.8],
    'Techno': [8, 5.6, 0, -5.6, -4.8, 0, 8, 9.6, 9.6, 8.8]
  };
  const ASPECTS = [
    { label: 'Best fit', fit: 'contain' },
    { label: 'Stretch to fill', fit: 'fill' },
    { label: 'Crop to fill', fit: 'cover' },
    { label: '16:9', ratio: 16 / 9 },
    { label: '4:3', ratio: 4 / 3 },
    { label: '21:9', ratio: 21 / 9 },
    { label: '1:1', ratio: 1 }
  ];
  const ZOOMS = [1, 1.25, 1.5, 2, 0.75, 0.5];
  // Sound modes set the "character" options; channels, balance and delay are device/sync specific and left alone.
  const SOUND_MODES = {
    'Standard': { surround: false, dialogue: 0, night: false, leveler: false, bass: 0, width: 1, downmix: 'standard' },
    'Movie': { surround: false, dialogue: 0.4, night: false, leveler: true, bass: 4, width: 1.3, downmix: 'cinematic' },
    'Music': { surround: false, dialogue: 0, night: false, leveler: false, bass: 3, width: 1.2, downmix: 'standard' },
    'Voice': { surround: false, dialogue: 1, night: false, leveler: true, bass: 0, width: 0.8, downmix: 'dialogue' },
    'Night': { surround: false, dialogue: 0.6, night: true, leveler: false, bass: 0, width: 1, downmix: 'dialogue' },
    '3D Headphones': { surround: true, dialogue: 0.2, night: false, leveler: false, bass: 2, width: 1, downmix: 'cinematic' }
  };
  const AFX_DEFAULTS = { mode: 'Standard', ...SOUND_MODES.Standard, channels: 'stereo', balance: 0, delay: 0 };

  // ---------- persisted settings ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('nova.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { localStorage.setItem('nova.' + k, JSON.stringify(v)); }
  };
  const settings = {
    volume: store.get('volume', 1),
    muted: store.get('muted', false),
    eqOn: store.get('eqOn', false),
    eqGains: store.get('eqGains', EQ_PRESETS.Flat.slice()),
    eqPreamp: store.get('eqPreamp', 0),
    eqPreset: store.get('eqPreset', 'Flat'),
    repeat: store.get('repeat', 'off'),
    shuffle: store.get('shuffle', false),
    subScale: store.get('subScale', 1),
    afx: { ...AFX_DEFAULTS, ...store.get('afx', {}) }
  };
  const saveSetting = (k) => store.set(k, settings[k]);

  // ---------- state ----------
  let playlist = [];
  let current = -1;
  let order = [];
  let selected = new Set();
  let nextId = 1;
  let hls = null;
  let cues = [];
  let subFile = null;
  let subsOn = true;
  let subDelay = 0;
  let subTracks = [];
  let subIdx = -1;
  let fileChapters = [];
  let ab = { a: null, b: null };
  let aspectIdx = 0, zoomIdx = 0, rotation = 0;
  let fx = { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0, blur: 0, flipH: false, flipV: false };
  let fps = 30;
  let lastSave = 0;
  let seeking = false;

  // ---------- helpers ----------
  const isUrl = (s) => /^(https?|rtmp|rtsp):\/\//i.test(s);
  const baseName = (p) => (isUrl(p) ? decodeURIComponent(p.split(/[?#]/)[0].split('/').pop() || p) : p.split(/[\\/]/).pop());
  const toSrc = (p) => (isUrl(p) ? p : 'nova://media/' + encodeURIComponent(p));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function fmt(s) {
    if (!isFinite(s)) return '--:--';
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(sec).padStart(2, '0');
  }
  function parseTime(str) {
    const parts = String(str).trim().split(':').map(Number);
    if (!parts.length || parts.some(isNaN)) return NaN;
    return parts.reduce((acc, v) => acc * 60 + v, 0);
  }
  const langNames = new Intl.DisplayNames(['en'], { type: 'language' });
  const langName = (code) => { if (!code || code === 'und') return ''; try { return langNames.of(code); } catch { return code; } };

  // Off-DOM video elements used to grab frames (seek previews, library thumbnails, scene detection).
  function waitEvent(target, ok, ms) {
    return new Promise((res) => {
      const done = (v) => { clearTimeout(timer); target.removeEventListener(ok, onOk); target.removeEventListener('error', onErr); res(v); };
      const onOk = () => done(true), onErr = () => done(false);
      target.addEventListener(ok, onOk); target.addEventListener('error', onErr);
      const timer = setTimeout(() => done(false), ms);
    });
  }
  function frameVideo() { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; return v; }
  function openFrames(v, src) {
    if (v.dataset.src === src && v.readyState >= 1) return Promise.resolve(true);
    v.dataset.src = src; v.src = src;
    return waitEvent(v, 'loadedmetadata', 10000);
  }
  function seekFrame(v, t) { const p = waitEvent(v, 'seeked', 8000); v.currentTime = t; return p; }
  function closeFrames(v) { delete v.dataset.src; v.removeAttribute('src'); v.load(); }

  let osdTimer;
  function osd(text) {
    const el = $('#osd');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => el.classList.remove('show'), 1400);
  }
  function popIcon(id) {
    const el = $('#osd-center');
    el.innerHTML = `<svg><use href="#${id}"/></svg>`;
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }

  // ---------- audio graph ----------
  // media -> delay -> 5.1 split -> (stereo downmix | HRTF virtual surround) -> dialogue boost -> width/mono/swap/balance
  //       -> 10-band EQ -> bass -> preamp -> (night / leveller compressor) -> volume (to 200%) -> limiter -> analyser -> out
  let actx = null, filters = [], preamp, gainNode, analyser, au = null;
  function setupAudio() {
    if (actx) return;
    try {
      actx = new AudioContext();
      const src = actx.createMediaElementSource(video);
      const gain = (v = 1, channels) => {
        const g = actx.createGain(); g.gain.value = v;
        if (channels) { g.channelCount = channels; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers'; }
        return g;
      };
      au = {};
      au.delay = actx.createDelay(5);
      src.connect(au.delay);
      // Up/down-mix everything to 5.1 (L R C LFE SL SR) so mono, stereo and surround share one path.
      const six = gain(1, 6), split6 = actx.createChannelSplitter(6);
      au.delay.connect(six); six.connect(split6);

      const mergeDown = actx.createChannelMerger(2);
      const dm = (ch, out) => { const g = gain(0); split6.connect(g, ch); g.connect(mergeDown, 0, out); return g; };
      au.dm = { L: dm(0, 0), R: dm(1, 1), CL: dm(2, 0), CR: dm(2, 1), LFEL: dm(3, 0), LFER: dm(3, 1), SL: dm(4, 0), SR: dm(5, 1) };
      au.downBus = gain(1, 2);
      mergeDown.connect(au.downBus);

      au.vsBus = gain(0, 2);
      const pan = (deg) => {
        const p = actx.createPanner(), r = (deg * Math.PI) / 180;
        p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.rolloffFactor = 0;
        p.positionX.value = Math.sin(r); p.positionY.value = 0; p.positionZ.value = -Math.cos(r);
        p.connect(au.vsBus);
        return p;
      };
      for (const [ch, deg, v] of [[0, -30, 1], [1, 30, 1], [2, 0, 0.8], [4, -110, 1], [5, 110, 1]]) { const g = gain(v); split6.connect(g, ch); g.connect(pan(deg)); }
      const lfe = gain(0.5); split6.connect(lfe, 3); lfe.connect(au.vsBus);
      // Stereo sources have no rear channels: feed the L-R difference, slightly delayed, to the rear speakers for ambience.
      const sideSum = gain(1, 1), sl = gain(0.5), sr = gain(-0.5), amb = actx.createDelay(0.1), ambL = gain(0.6), ambR = gain(-0.6);
      split6.connect(sl, 0); split6.connect(sr, 1); sl.connect(sideSum); sr.connect(sideSum);
      amb.delayTime.value = 0.018; sideSum.connect(amb); amb.connect(ambL); amb.connect(ambR);
      ambL.connect(pan(-110)); ambR.connect(pan(110));

      au.stereo = gain(1, 2);
      au.downBus.connect(au.stereo); au.vsBus.connect(au.stereo);
      // Dialogue enhancer: boost the centre (L+R) in the speech band and add it back to both sides.
      const mid = gain(1, 1), hp = actx.createBiquadFilter(), lp = actx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 280; lp.type = 'lowpass'; lp.frequency.value = 3800;
      au.dialog = gain(0);
      au.stereo.connect(mid); mid.connect(hp); hp.connect(lp); lp.connect(au.dialog);
      au.post = gain(1, 2);
      au.stereo.connect(au.post); au.dialog.connect(au.post);

      const split2 = actx.createChannelSplitter(2), merge2 = actx.createChannelMerger(2);
      au.post.connect(split2);
      au.mx = {};
      for (const [k, i, o] of [['LL', 0, 0], ['RL', 1, 0], ['LR', 0, 1], ['RR', 1, 1]]) { const g = gain(0); split2.connect(g, i); g.connect(merge2, 0, o); au.mx[k] = g; }

      filters = EQ_FREQS.map((f, i) => {
        const b = actx.createBiquadFilter();
        b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        b.frequency.value = f; b.Q.value = 1.1;
        return b;
      });
      let node = merge2;
      for (const f of filters) { node.connect(f); node = f; }
      au.bass = actx.createBiquadFilter(); au.bass.type = 'lowshelf'; au.bass.frequency.value = 110;
      node.connect(au.bass);
      preamp = actx.createGain();
      au.bass.connect(preamp);
      au.comp = actx.createDynamicsCompressor(); au.dry = gain(1); au.wet = gain(0);
      preamp.connect(au.dry); preamp.connect(au.comp); au.comp.connect(au.wet);
      gainNode = actx.createGain();
      au.dry.connect(gainNode); au.wet.connect(gainNode);
      const limiter = actx.createDynamicsCompressor();
      limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.003; limiter.release.value = 0.1;
      gainNode.connect(limiter);
      analyser = actx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.75;
      limiter.connect(analyser); analyser.connect(actx.destination);
      applyEq();
      applyAfx();
    } catch (e) {
      console.warn('Audio graph unavailable', e);
      actx = null; au = null;
    }
    applyVolume();
  }
  function applyAfx() {
    if (!actx || !au) return;
    const s = settings.afx, now = actx.currentTime;
    const set = (param, v) => param.setTargetAtTime(v, now, 0.03);
    set(au.delay.delayTime, s.delay / 1000);

    const [c, sur, lfe] = { standard: [0.7071, 0.7071, 0], dialogue: [1, 0.5, 0.25], cinematic: [0.7071, 1, 0.5] }[s.downmix] || [0.7071, 0.7071, 0];
    set(au.dm.L.gain, 1); set(au.dm.R.gain, 1);
    set(au.dm.CL.gain, c); set(au.dm.CR.gain, c);
    set(au.dm.SL.gain, sur); set(au.dm.SR.gain, sur);
    set(au.dm.LFEL.gain, lfe); set(au.dm.LFER.gain, lfe);
    set(au.downBus.gain, s.surround ? 0 : 1);
    set(au.vsBus.gain, s.surround ? 1 : 0);
    set(au.dialog.gain, s.dialogue);

    // outL = LL*L + RL*R, outR = LR*L + RR*R; swap first, then width (mono = width 0), then balance.
    const [LL, RL, LR, RR] = s.channels === 'swap' ? [0, 1, 1, 0] : [1, 0, 0, 1];
    const w = s.channels === 'mono' ? 0 : s.width, a = (1 + w) / 2, b = (1 - w) / 2;
    const bl = s.balance > 0 ? 1 - s.balance : 1, br = s.balance < 0 ? 1 + s.balance : 1;
    set(au.mx.LL.gain, (a * LL + b * LR) * bl);
    set(au.mx.RL.gain, (a * RL + b * RR) * bl);
    set(au.mx.LR.gain, (b * LL + a * LR) * br);
    set(au.mx.RR.gain, (b * RL + a * RR) * br);

    set(au.bass.gain, s.bass);
    const k = au.comp;
    if (s.night) Object.entries({ threshold: -35, knee: 10, ratio: 6, attack: 0.005, release: 0.35 }).forEach(([p, v]) => { k[p].value = v; });
    else if (s.leveler) Object.entries({ threshold: -24, knee: 20, ratio: 3, attack: 0.02, release: 0.6 }).forEach(([p, v]) => { k[p].value = v; });
    const compress = s.night || s.leveler;
    set(au.dry.gain, compress ? 0 : 1);
    set(au.wet.gain, compress ? 1 : 0);
  }
  function setAfx(patch, fromMode) {
    Object.assign(settings.afx, patch);
    if (!fromMode && Object.keys(patch).some((k) => k in SOUND_MODES.Standard)) {
      const m = Object.entries(SOUND_MODES).find(([, v]) => Object.keys(v).every((k) => v[k] === settings.afx[k]));
      settings.afx.mode = m ? m[0] : 'Custom';
    }
    saveSetting('afx');
    applyAfx();
    updateSoundButton();
  }
  function setSoundMode(name) {
    setAfx({ ...SOUND_MODES[name], mode: name }, true);
    osd('Sound: ' + name);
  }
  function cycleSoundMode() {
    const names = Object.keys(SOUND_MODES);
    setSoundMode(names[(names.indexOf(settings.afx.mode) + 1) % names.length]);
  }
  function updateSoundButton() {
    const b = $('#b-sound');
    b.textContent = settings.afx.mode === '3D Headphones' ? '3D' : settings.afx.mode;
    b.classList.toggle('on', settings.afx.mode !== 'Standard');
  }
  function applyEq() {
    if (!actx) return;
    filters.forEach((f, i) => { f.gain.value = settings.eqOn ? settings.eqGains[i] : 0; });
    preamp.gain.value = settings.eqOn ? Math.pow(10, settings.eqPreamp / 20) : 1;
  }
  function applyVolume() {
    const v = settings.muted ? 0 : settings.volume;
    const preview = $('#voice-preview');
    if (preview) preview.volume = Math.min(1, v);
    if (actx) { video.volume = 1; gainNode.gain.value = v; } else video.volume = Math.min(1, v);
    const pct = Math.round(settings.volume * 100);
    const slider = $('#volume');
    slider.value = pct; slider.style.setProperty('--p', pct / 2 + '%');
    $('#vol-label').textContent = settings.muted ? 'Muted' : pct + '%';
    $('#b-mute use').setAttribute('href', settings.muted || settings.volume === 0 ? '#i-mute' : '#i-vol');
  }
  function setVolume(v, show = true) {
    settings.volume = Math.round(clamp(v, 0, 2) * 100) / 100;
    if (settings.volume > 0) settings.muted = false;
    applyVolume(); saveSetting('volume'); saveSetting('muted');
    if (show) osd('Volume ' + Math.round(settings.volume * 100) + '%');
  }
  function toggleMute() {
    settings.muted = !settings.muted; applyVolume(); saveSetting('muted');
    osd(settings.muted ? 'Muted' : 'Volume ' + Math.round(settings.volume * 100) + '%');
  }

  // ---------- playlist ----------
  async function addPaths(paths, play, start = 0) {
    const local = paths.filter((p) => !isUrl(p));
    const expanded = local.length ? await nova.expandPaths(local) : [];
    const all = [...expanded, ...paths.filter(isUrl)];
    const subs = all.filter((p) => SUB_RE.test(p));
    const media = all.filter((p) => !SUB_RE.test(p));
    const firstNew = playlist.length;
    for (const p of media) playlist.push({ id: nextId++, src: p, title: baseName(p), duration: null });
    rebuildOrder();
    renderPlaylist();
    probeDurations();
    if (media.length && (play || current < 0)) await load(firstNew + Math.min(start, media.length - 1));
    if (subs.length && current >= 0) loadSubtitleFile(subs[0]);
  }
  function rebuildOrder() {
    order = playlist.map((_, i) => i);
    if (settings.shuffle) {
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      if (current >= 0) { order.splice(order.indexOf(current), 1); order.unshift(current); }
    }
  }
  function renderPlaylist() {
    const ol = $('#pl-items');
    const q = $('#pl-search').value.trim().toLowerCase();
    ol.innerHTML = '';
    playlist.forEach((item, i) => {
      if (q && !item.title.toLowerCase().includes(q)) return;
      const li = document.createElement('li');
      li.dataset.index = i;
      li.draggable = true;
      if (i === current) li.classList.add('current');
      if (selected.has(item.id)) li.classList.add('sel');
      const t = document.createElement('span'); t.className = 't'; t.textContent = item.title; t.title = item.src;
      const d = document.createElement('span'); d.className = 'd'; d.textContent = item.duration ? fmt(item.duration) : '';
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕'; x.title = 'Remove';
      x.onclick = (e) => { e.stopPropagation(); removeItems([item.id]); };
      li.append(t, d, x);
      li.onclick = (e) => {
        if (!e.ctrlKey) selected.clear();
        selected.has(item.id) ? selected.delete(item.id) : selected.add(item.id);
        renderPlaylist();
      };
      li.ondblclick = () => load(i);
      li.ondragstart = (e) => { e.dataTransfer.setData('text/nova-index', String(i)); e.dataTransfer.effectAllowed = 'move'; };
      li.ondragover = (e) => { if (e.dataTransfer.types.includes('text/nova-index')) { e.preventDefault(); li.classList.add('drag-over'); } };
      li.ondragleave = () => li.classList.remove('drag-over');
      li.ondrop = (e) => {
        const from = Number(e.dataTransfer.getData('text/nova-index'));
        if (isNaN(from) || !e.dataTransfer.types.includes('text/nova-index')) return;
        e.preventDefault(); e.stopPropagation();
        moveItem(from, i);
      };
      ol.appendChild(li);
    });
    $('#pl-count').textContent = playlist.length ? `(${playlist.length})` : '';
  }
  function moveItem(from, to) {
    if (from === to) return;
    const cur = playlist[current];
    const [it] = playlist.splice(from, 1);
    playlist.splice(to, 0, it);
    current = cur ? playlist.indexOf(cur) : -1;
    rebuildOrder(); renderPlaylist();
  }
  function removeItems(ids) {
    const cur = playlist[current];
    playlist = playlist.filter((p) => !ids.includes(p.id));
    ids.forEach((id) => selected.delete(id));
    if (cur && !playlist.includes(cur)) { stop(true); current = -1; } else current = cur ? playlist.indexOf(cur) : -1;
    rebuildOrder(); renderPlaylist();
    if (!playlist.length) showWelcome(true);
  }
  function clearPlaylist() { playlist = []; selected.clear(); stop(true); current = -1; rebuildOrder(); renderPlaylist(); showWelcome(true); }

  // Probe durations for the playlist in the background (local files only).
  let probing = false;
  async function probeDurations() {
    if (probing) return;
    probing = true;
    const probe = document.createElement('video');
    probe.preload = 'metadata'; probe.muted = true;
    for (const item of playlist) {
      if (item.duration !== null || isUrl(item.src)) continue;
      item.duration = await new Promise((res) => {
        const done = (v) => { probe.onloadedmetadata = probe.onerror = null; clearTimeout(to); res(v); };
        const to = setTimeout(() => done(0), 4000);
        probe.onloadedmetadata = () => done(probe.duration);
        probe.onerror = () => done(0);
        probe.src = toSrc(item.src);
      });
    }
    probe.removeAttribute('src'); probe.load();
    probing = false;
    renderPlaylist();
  }

  // ---------- playback ----------
  function showWelcome(on) {
    $('#welcome').classList.toggle('hidden', !on);
    if (on) { renderRecent(); document.body.classList.remove('audio-mode'); $('#audio-art').classList.add('hidden'); $('#now-title').textContent = ''; nova.setTitle('NovaPlayer'); }
  }

  async function load(index, autoplay = true) {
    if (index < 0 || index >= playlist.length) return;
    savePosition(true);
    setupAudio();
    if (actx && actx.state === 'suspended') actx.resume();
    if (hls) { hls.destroy(); hls = null; }
    current = index;
    const item = playlist[index];
    ab = { a: null, b: null }; updateAb();
    cues = []; subFile = null; subDelay = 0; subTracks = []; subIdx = -1; fileChapters = []; $('#subs').innerHTML = '';
    refreshMarks();
    updateModeButtons();
    showWelcome(false);
    $('#now-title').textContent = item.title;
    $('#audio-title').textContent = item.title;
    nova.setTitle(item.title + ' - NovaPlayer');
    renderPlaylist();

    video.crossOrigin = 'anonymous';
    if (isUrl(item.src) && /\.m3u8(\?|$)/i.test(item.src) && window.Hls && Hls.isSupported()) {
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) onError('Stream error: ' + data.details); });
      hls.loadSource(item.src);
      hls.attachMedia(video);
    } else {
      video.src = toSrc(item.src);
    }
    video.playbackRate = video.playbackRate || 1;
    if (autoplay) video.play().catch(() => {});
    addRecent(item);
    if (!isUrl(item.src)) {
      const info = await nova.probeMedia(item.src);
      if (playlist[current] !== item) return;
      const found = info.sidecars.map((s) => ({ label: baseName(s.path), text: s.text }))
        .concat(info.subtitles.map((s) => {
          const ln = langName(s.lang);
          const label = !s.name ? ln || 'Embedded' : s.name.toLowerCase().includes(ln.toLowerCase()) ? s.name : `${s.name} · ${ln}`;
          return { label: label + (s.forced ? ' (forced)' : ''), text: s.text, embedded: true, forced: s.forced, def: s.def };
        }));
      subTracks = subTracks.concat(found);
      if (subIdx < 0 && found.length) {
        const pick = found.find((t) => !t.embedded) || found.find((t) => !t.forced && t.def) || found.find((t) => !t.forced) || found[0];
        selectSub(subTracks.indexOf(pick));
      } else if (!found.length && info.unsupported.length) {
        osd(`Embedded ${info.unsupported[0]} subtitles are image-based and not supported`);
      }
      fileChapters = info.chapters;
      refreshMarks();
    }
  }

  function onError(msg) {
    const item = playlist[current];
    osd(msg || 'Cannot play this file');
    console.warn('Playback error', item && item.src, video.error);
    if (current >= 0 && playlist.length > 1) setTimeout(() => { if (playlist[current] === item) next(true); }, 2500);
  }

  function togglePlay() {
    if (current < 0) { if (playlist.length) return load(0); return nova.openFiles(); }
    if (actx && actx.state === 'suspended') actx.resume();
    if (video.paused || video.ended) { video.play().catch(() => {}); popIcon('i-play'); }
    else { video.pause(); popIcon('i-pause'); }
  }
  function stop(silent) {
    savePosition(true);
    if (hls) { hls.destroy(); hls = null; }
    video.pause();
    video.removeAttribute('src'); video.load();
    cues = []; subTracks = []; subIdx = -1; $('#subs').innerHTML = '';
    updatePlayIcon(); updateSeekUi(); updateModeButtons();
    if (!silent) { osd('Stopped'); showWelcome(true); }
  }
  function next(auto) {
    if (!playlist.length) return;
    const pos = order.indexOf(current);
    if (pos < order.length - 1) return load(order[pos + 1]);
    if (settings.repeat === 'all' || !auto) { if (settings.shuffle) rebuildOrder(); return load(order[0]); }
    stop(true); showWelcome(true);
  }
  function prev() {
    if (!playlist.length) return;
    if (video.currentTime > 3) { video.currentTime = 0; return; }
    const pos = order.indexOf(current);
    load(order[pos > 0 ? pos - 1 : order.length - 1]);
  }
  function seekTo(t) {
    if (!isFinite(video.duration)) return;
    video.currentTime = clamp(t, 0, video.duration - 0.05);
  }
  function seekBy(d) {
    if (current < 0) return;
    seekTo(video.currentTime + d);
    osd((d > 0 ? '+' : '') + d + 's  ' + fmt(video.currentTime) + ' / ' + fmt(video.duration));
  }
  function changeSpeed(dir) {
    let i = SPEEDS.indexOf(SPEEDS.reduce((a, b) => (Math.abs(b - video.playbackRate) < Math.abs(a - video.playbackRate) ? b : a)));
    const r = dir === 0 ? 1 : SPEEDS[clamp(i + dir, 0, SPEEDS.length - 1)];
    video.playbackRate = r; video.defaultPlaybackRate = r;
    $('#b-speed').textContent = r.toFixed(2) + 'x';
    osd('Speed ' + r.toFixed(2) + 'x');
  }
  function frameStep() {
    if (current < 0) return;
    video.pause();
    video.currentTime = Math.min(video.duration, video.currentTime + 1 / fps);
    osd('Next frame');
  }
  function toggleAb() {
    if (current < 0) return;
    if (ab.a === null) { ab.a = video.currentTime; osd('A-B loop: A = ' + fmt(ab.a)); }
    else if (ab.b === null) {
      if (video.currentTime <= ab.a) { osd('B must be after A'); return; }
      ab.b = video.currentTime; osd('A-B loop: ' + fmt(ab.a) + ' → ' + fmt(ab.b)); video.currentTime = ab.a;
    } else { ab = { a: null, b: null }; osd('A-B loop off'); }
    updateAb();
  }
  function updateAb() {
    const el = $('#ab-range');
    if (ab.a === null || !isFinite(video.duration)) return el.classList.add('hidden');
    el.classList.remove('hidden');
    const end = ab.b === null ? video.currentTime : ab.b;
    el.style.left = (ab.a / video.duration) * 100 + '%';
    el.style.width = Math.max(0.3, ((end - ab.a) / video.duration) * 100) + '%';
  }
  function cycleRepeat() {
    settings.repeat = { off: 'all', all: 'one', one: 'off' }[settings.repeat];
    saveSetting('repeat'); updateModeButtons();
    osd({ off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[settings.repeat]);
  }
  function toggleShuffle() {
    settings.shuffle = !settings.shuffle; saveSetting('shuffle'); rebuildOrder(); updateModeButtons();
    osd(settings.shuffle ? 'Shuffle on' : 'Shuffle off');
  }
  function updateModeButtons() {
    $('#b-repeat').classList.toggle('on', settings.repeat !== 'off');
    $('#repeat-one').classList.toggle('hidden', settings.repeat !== 'one');
    $('#b-shuffle').classList.toggle('on', settings.shuffle);
    $('#b-sub').classList.toggle('on', subsOn && cues.length > 0);
  }
  function updatePlayIcon() {
    $('#b-play use').setAttribute('href', video.paused || video.ended ? '#i-play' : '#i-pause');
  }

  // ---------- resume & recent ----------
  function savePosition(force) {
    const item = playlist[current];
    if (!item || !isFinite(video.duration) || video.duration < 60) return;
    const now = Date.now();
    if (!force && now - lastSave < 3000) return;
    lastSave = now;
    const pos = store.get('positions', {});
    const t = video.currentTime;
    if (t > 10 && t < video.duration - 15) pos[item.src] = Math.floor(t); else delete pos[item.src];
    if (t >= video.duration - 15) markWatched(item.src);
    const keys = Object.keys(pos);
    if (keys.length > 300) delete pos[keys[0]];
    store.set('positions', pos);
  }
  function markWatched(src) { const w = store.get('watched', {}); if (!w[src]) { w[src] = Date.now(); store.set('watched', w); } }
  function addRecent(item) {
    const list = store.get('recent', []).filter((r) => r.src !== item.src);
    list.unshift({ src: item.src, title: item.title, at: Date.now() });
    store.set('recent', list.slice(0, 10));
  }
  function renderRecent() {
    const box = $('#recent');
    const list = store.get('recent', []);
    const pos = store.get('positions', {});
    box.innerHTML = '';
    if (!list.length) return;
    const h = document.createElement('h3'); h.textContent = 'Recent media'; box.appendChild(h);
    for (const r of list) {
      const d = document.createElement('div'); d.className = 'r'; d.title = r.src;
      d.textContent = r.title;
      if (pos[r.src]) { const s = document.createElement('small'); s.textContent = 'resume at ' + fmt(pos[r.src]); d.appendChild(s); }
      d.onclick = () => addPaths([r.src], true);
      box.appendChild(d);
    }
  }

  // ---------- subtitles & audio tracks ----------
  function selectSub(i, announce = true) {
    const t = subTracks[i];
    subIdx = t ? i : -1;
    if (t && !t.cues) t.cues = Subtitles.parse(t.text);
    cues = t ? t.cues : [];
    subFile = t ? t.label : null; subsOn = !!t;
    updateModeButtons();
    if (announce) osd(t ? 'Subtitles: ' + t.label : 'Subtitles off');
  }
  function addSubTrack(text, name) {
    const t = { label: baseName(name), text, cues: Subtitles.parse(text) };
    if (!t.cues.length) return osd('No subtitles found in file');
    subTracks.push(t);
    selectSub(subTracks.length - 1);
  }
  function cycleSub() {
    if (!subTracks.length) return osd('No subtitles');
    selectSub(subIdx + 1 >= subTracks.length ? -1 : subIdx + 1);
  }
  const audioList = () => { const l = video.audioTracks; return l ? Array.from({ length: l.length }, (_, i) => l[i]) : []; };
  const audioLabel = (t, i) => t.label || langName(t.language) || 'Track ' + (i + 1);
  function selectAudio(i) {
    const list = audioList();
    list.forEach((t, k) => { t.enabled = k === i; });
    osd('Audio: ' + audioLabel(list[i], i));
  }
  function cycleAudio() {
    const list = audioList();
    if (list.length < 2) return osd('Only one audio track');
    selectAudio((list.findIndex((t) => t.enabled) + 1) % list.length);
  }
  function openTracks() {
    const pop = $('#tracks-pop');
    if (!pop.classList.contains('hidden')) return pop.classList.add('hidden');
    pop.innerHTML = '';
    const item = (label, on, fn) => pop.append(el('button', { className: on ? 'on' : '', textContent: label, title: label, onclick: () => { pop.classList.add('hidden'); fn(); } }));
    const al = audioList();
    if (al.length > 1) {
      pop.append(el('h4', { textContent: 'Audio' }));
      al.forEach((t, i) => item(audioLabel(t, i), t.enabled, () => selectAudio(i)));
    }
    pop.append(el('h4', { textContent: 'Subtitles' }));
    item('Off', subIdx < 0, () => selectSub(-1));
    subTracks.forEach((t, i) => item(t.label, i === subIdx, () => selectSub(i)));
    item('Load from file…', false, pickSubtitle);
    const r = $('#b-sub').getBoundingClientRect();
    pop.style.left = Math.min(r.left, innerWidth - 280) + 'px';
    pop.style.bottom = innerHeight - r.top + 8 + 'px';
    pop.classList.remove('hidden');
  }
  document.addEventListener('mousedown', (e) => {
    const pop = $('#tracks-pop');
    if (!pop.classList.contains('hidden') && !pop.contains(e.target) && !e.target.closest('#b-sub')) pop.classList.add('hidden');
  });
  async function loadSubtitleFile(p) { addSubTrack(await nova.readText(p), p); }
  async function pickSubtitle() {
    if (current < 0) return osd('Open a video first');
    const r = await nova.pickSubtitle();
    if (r) addSubTrack(r.text, r.path);
  }
  function renderSubs() {
    const el = $('#subs');
    if (!subsOn || !cues.length) { if (el.childElementCount || el.dataset.key) { el.innerHTML = ''; el.dataset.key = ''; } return; }
    const lines = Subtitles.active(cues, video.currentTime - subDelay);
    const key = lines.join('\n');
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    el.innerHTML = '';
    for (const l of lines) { const s = document.createElement('span'); s.textContent = l; el.appendChild(s); el.appendChild(document.createElement('br')); }
  }

  // ---------- bookmarks & chapters ----------
  const markKey = () => playlist[current] && playlist[current].src;
  const getBookmarks = () => (markKey() && store.get('bookmarks', {})[markKey()]) || [];
  function setBookmarks(list) {
    const all = store.get('bookmarks', {});
    if (list.length) all[markKey()] = list; else delete all[markKey()];
    store.set('bookmarks', all);
    refreshMarks();
  }
  const smartChapters = () => (markKey() && store.get('smartChapters', {})[markKey()]) || [];
  const getChapters = () => (fileChapters.length ? fileChapters : smartChapters());
  const chapterTitle = (c, i) => (!c.title || /^\d{1,2}:\d{2}:\d{2}([.,]\d+)?$|^chapter\s*\d+$/i.test(c.title) ? 'Chapter ' + (i + 1) : c.title);
  function chapterAt(t) {
    const ch = getChapters();
    let idx = -1;
    ch.forEach((c, i) => { if (c.t <= t) idx = i; });
    return idx >= 0 ? chapterTitle(ch[idx], idx) : '';
  }
  function addBookmark() {
    if (current < 0 || !isFinite(video.duration)) return osd('Nothing is playing');
    const t = Math.round(video.currentTime * 10) / 10;
    const list = getBookmarks().filter((b) => Math.abs(b.t - t) > 1);
    list.push({ t, name: '' });
    setBookmarks(list.sort((a, b) => a.t - b.t));
    osd('Bookmark added at ' + fmt(t));
    if ($('#modal-title').textContent === 'Bookmarks & Chapters' && !$('#modal').classList.contains('hidden')) panel('marks');
  }
  function jumpMark(dir) {
    if (current < 0) return;
    const marks = [...getChapters().map((c, i) => ({ t: c.t, label: chapterTitle(c, i) })), ...getBookmarks().map((b) => ({ t: b.t, label: b.name || 'Bookmark' }))].sort((a, b) => a.t - b.t);
    const now = video.currentTime;
    const m = dir > 0 ? marks.find((x) => x.t > now + 1) : marks.filter((x) => x.t < now - 3).pop();
    if (!m) return osd(dir > 0 ? 'No next chapter or bookmark' : 'No previous chapter or bookmark');
    seekTo(m.t);
    osd(m.label + '  ' + fmt(m.t));
  }
  function refreshMarks() {
    const box = $('#seek-marks');
    box.innerHTML = '';
    const d = video.duration;
    if (current < 0 || !isFinite(d) || d <= 0) return;
    for (const c of getChapters()) if (c.t > 0) box.append(el('i', { className: 'ch', style: `left:${(c.t / d) * 100}%` }));
    for (const b of getBookmarks()) box.append(el('i', { className: 'bm', style: `left:${(b.t / d) * 100}%`, title: b.name || 'Bookmark' }));
  }

  // Scene-change detection: sample low-res frames and cut where the picture changes most.
  let smartJob = 0;
  async function generateSmartChapters(onProgress) {
    const item = playlist[current];
    if (!item || isUrl(item.src) || !video.videoWidth || !isFinite(video.duration)) return osd('Smart chapters need a local video file');
    const job = ++smartJob, d = video.duration;
    const n = Math.round(clamp(d / 8, 60, 500)), step = d / n;
    const v = frameVideo();
    if (!(await openFrames(v, toSrc(item.src)))) return osd('Cannot analyze this video');
    const c = Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
    const g = c.getContext('2d', { willReadFrequently: true });
    const scores = [];
    let prev = null;
    for (let i = 0; i < n; i++) {
      if (job !== smartJob || playlist[current] !== item) { closeFrames(v); return; }
      if (!(await seekFrame(v, i * step))) continue;
      g.drawImage(v, 0, 0, 32, 18);
      const px = g.getImageData(0, 0, 32, 18).data, lum = new Float32Array(576);
      for (let p = 0; p < 576; p++) lum[p] = px[p * 4] * 0.299 + px[p * 4 + 1] * 0.587 + px[p * 4 + 2] * 0.114;
      if (prev) { let diff = 0; for (let p = 0; p < 576; p++) diff += Math.abs(lum[p] - prev[p]); scores.push({ t: i * step - step / 2, s: diff / 576 }); }
      prev = lum;
      if (onProgress) onProgress(i / n);
    }
    closeFrames(v);
    const k = Math.round(clamp(d / 600, 3, 20)), gap = d / (k * 2);
    const cuts = [];
    for (const sc of scores.sort((a, b) => b.s - a.s)) {
      if (cuts.length >= k - 1) break;
      if (sc.t > gap / 2 && d - sc.t > gap / 2 && cuts.every((t) => Math.abs(t - sc.t) >= gap)) cuts.push(sc.t);
    }
    const all = store.get('smartChapters', {});
    all[item.src] = [0, ...cuts.sort((a, b) => a - b)].map((t) => ({ t: Math.round(t), title: '' }));
    store.set('smartChapters', all);
    refreshMarks();
    osd(`Created ${all[item.src].length} chapters`);
  }

  // ---------- seek bar preview ----------
  const preview = { v: frameVideo(), cache: new Map(), busy: false, want: null, hover: null, src: null };
  const pcanvas = $('#seek-preview'), pctx = pcanvas.getContext('2d');
  const previewStep = () => Math.max(2, video.duration / 400);
  function showPreview(t) {
    const item = playlist[current];
    if (!item || isUrl(item.src) || !video.videoWidth) return pcanvas.classList.add('hidden');
    pcanvas.classList.remove('hidden');
    const h = Math.round((pcanvas.width * video.videoHeight) / video.videoWidth);
    if (pcanvas.height !== h) pcanvas.height = h;
    const key = Math.round(t / previewStep());
    preview.hover = key;
    const bmp = preview.src === toSrc(item.src) && preview.cache.get(key);
    if (bmp) pctx.drawImage(bmp, 0, 0, pcanvas.width, pcanvas.height);
    else { preview.want = key; pumpPreview(); }
  }
  async function pumpPreview() {
    if (preview.busy || preview.want === null || current < 0) return;
    const src = toSrc(playlist[current].src);
    if (preview.src !== src) { preview.cache.forEach((b) => b.close()); preview.cache.clear(); preview.src = src; }
    const key = preview.want;
    preview.want = null; preview.busy = true;
    try {
      if ((await openFrames(preview.v, src)) && (await seekFrame(preview.v, Math.min(key * previewStep(), preview.v.duration - 0.1)))) {
        const bmp = await createImageBitmap(preview.v, { resizeWidth: pcanvas.width, resizeHeight: pcanvas.height, resizeQuality: 'medium' });
        if (preview.src !== src) bmp.close();
        else {
          preview.cache.set(key, bmp);
          if (preview.cache.size > 300) { const [k0, b0] = preview.cache.entries().next().value; b0.close(); preview.cache.delete(k0); }
          if (preview.hover === key && !$('#seek-tip').classList.contains('hidden')) pctx.drawImage(bmp, 0, 0, pcanvas.width, pcanvas.height);
        }
      }
    } catch (e) { console.warn('Preview failed', e); }
    preview.busy = false;
    pumpPreview();
  }

  // ---------- video geometry & effects ----------
  function layoutVideo() {
    const W = stage.clientWidth, H = stage.clientHeight;
    const a = ASPECTS[aspectIdx];
    const rotated = rotation % 180 !== 0;
    let w = W, h = H;
    if (rotated) { w = H; h = W; }
    let fit = a.fit || 'fill';
    if (a.ratio) {
      const r = a.ratio;
      if (w / h > r) { w = h * r; } else { h = w / r; }
    }
    Object.assign(video.style, { width: w + 'px', height: h + 'px', left: (W - w) / 2 + 'px', top: (H - h) / 2 + 'px', objectFit: fit });
    const sx = (fx.flipH ? -1 : 1) * ZOOMS[zoomIdx], sy = (fx.flipV ? -1 : 1) * ZOOMS[zoomIdx];
    video.style.transform = `rotate(${rotation}deg) scale(${sx}, ${sy})`;
  }
  function applyFx() {
    video.style.filter = `brightness(${fx.brightness}%) contrast(${fx.contrast}%) saturate(${fx.saturate}%) hue-rotate(${fx.hue}deg) sepia(${fx.sepia}%) blur(${fx.blur}px)`;
    layoutVideo();
  }
  function cycleAspect() { aspectIdx = (aspectIdx + 1) % ASPECTS.length; layoutVideo(); osd('Aspect: ' + ASPECTS[aspectIdx].label); }
  function cycleZoom() { zoomIdx = (zoomIdx + 1) % ZOOMS.length; layoutVideo(); osd('Zoom ' + ZOOMS[zoomIdx] + 'x'); }
  function rotate() { rotation = (rotation + 90) % 360; layoutVideo(); osd('Rotation ' + rotation + '°'); }

  async function snapshot() {
    if (current < 0 || !video.videoWidth) return osd('Nothing to snapshot');
    try {
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      const g = c.getContext('2d');
      g.filter = video.style.filter || 'none';
      g.drawImage(video, 0, 0);
      const name = playlist[current].title.replace(/\.[^.]+$/, '').replace(/[^\w\- ]+/g, '_').slice(0, 60);
      const file = await nova.saveSnapshot(c.toDataURL('image/png'), name);
      osd('Snapshot saved');
      console.info('Snapshot saved to', file);
    } catch (e) { osd('Snapshot failed'); console.warn(e); }
  }

  async function toggleFullscreen(force) {
    const on = await nova.fullscreen(force);
    document.body.classList.toggle('fs', on);
    setTimeout(layoutVideo, 60);
  }

  // ---------- panels ----------
  let activeModal;
  function openModal(title, build) {
    closeModal();
    $('#modal-title').textContent = title;
    const body = $('#modal-body');
    activeModal = build(body);
    $('#modal').classList.remove('hidden');
    const first = body.querySelector('input[type=text]');
    if (first) setTimeout(() => first.focus(), 30);
  }
  function closeModal() {
    activeModal?.dispose();
    activeModal = null;
    $('#modal-body').replaceChildren();
    $('#modal').classList.add('hidden');
  }
  const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); kids.forEach((k) => e.append(k)); return e; };

  function panel(name) {
    if (name === 'playlist') {
      const pl = $('#playlist'); pl.classList.toggle('hidden');
      $('#b-list').classList.toggle('on', !pl.classList.contains('hidden'));
      return setTimeout(layoutVideo, 20);
    }
    if (name === 'eq') return openModal('Audio Equalizer', buildEq);
    if (name === 'fx') return openModal('Video Adjustments & Effects', buildFx);
    if (name === 'info') return openModal('Media Information', buildInfo);
    if (name === 'help') return openModal('Keyboard Shortcuts', buildHelp);
    if (name === 'network') return openModal('Open Network Stream', buildNetwork);
    if (name === 'jump') return openModal('Jump to Time', buildJump);
    if (name === 'marks') return openModal('Bookmarks & Chapters', buildMarks);
    if (name === 'afx') return openModal('Audio Effects', buildAfx);
    if (name === 'voice') {
      video.pause();
      const src = playlist[current]?.src;
      return openModal('Voice Tuner', (body) => window.buildVoiceTuner(body, {
        el, baseName, toSrc, waitEvent, currentFile: src && !isUrl(src) ? src : null,
        volume: settings.muted ? 0 : Math.min(1, settings.volume)
      }));
    }
  }

  function buildAfx(body) {
    const s = settings.afx;
    const refresh = () => openModal('Audio Effects', buildAfx);
    const modes = el('div', { className: 'modes' });
    for (const name of Object.keys(SOUND_MODES)) {
      modes.append(el('button', { className: 'btn' + (s.mode === name ? ' primary' : ''), textContent: name, onclick: () => { setSoundMode(name); refresh(); } }));
    }
    if (s.mode === 'Custom') modes.append(el('span', { className: 'muted', textContent: 'Custom' }));

    const toggle = (key, label, hint) => {
      const cb = el('input', { type: 'checkbox', checked: s[key], onchange: () => { setAfx({ [key]: cb.checked }); refresh(); } });
      return el('label', { className: 'toggle' }, [cb, el('span', { textContent: label }), el('small', { textContent: hint })]);
    };
    const grid = el('div', { className: 'fx' });
    const slider = (key, label, min, max, step, show) => {
      const v = el('span', { className: 'v', textContent: show(s[key]) });
      const r = el('input', { type: 'range', min, max, step, value: s[key] });
      r.oninput = () => { setAfx({ [key]: Number(r.value) }); v.textContent = show(Number(r.value)); modeLabel(); };
      r.ondblclick = () => { const d = key in SOUND_MODES.Standard ? SOUND_MODES.Standard[key] : AFX_DEFAULTS[key]; r.value = d; r.oninput(); };
      grid.append(el('span', { textContent: label }), r, v);
    };
    const modeLabel = () => modes.querySelectorAll('.btn').forEach((b) => b.classList.toggle('primary', b.textContent === settings.afx.mode));
    slider('dialogue', 'Dialogue boost', 0, 1.5, 0.05, (x) => Math.round(x * 100) + '%');
    slider('bass', 'Bass boost', 0, 12, 0.5, (x) => '+' + x + ' dB');
    slider('width', 'Stereo width', 0, 2, 0.05, (x) => Math.round(x * 100) + '%');
    slider('balance', 'Balance', -1, 1, 0.05, (x) => (x === 0 ? 'Center' : (x < 0 ? 'L ' : 'R ') + Math.round(Math.abs(x) * 100) + '%'));
    slider('delay', 'Audio delay', 0, 3000, 10, (x) => x + ' ms');

    const select = (key, label, options) => {
      const sel = el('select', { onchange: () => setAfx({ [key]: sel.value }) });
      for (const [v, t] of options) sel.append(el('option', { value: v, textContent: t, selected: s[key] === v }));
      return el('label', { className: 'pick' }, [el('span', { textContent: label }), sel]);
    };

    body.append(
      el('h3', { textContent: 'Sound mode' }), modes,
      el('h3', { textContent: 'Effects' }),
      toggle('surround', 'Virtual surround', 'HRTF 3D sound for headphones'),
      toggle('night', 'Night mode', 'Quieter loud scenes, louder whispers'),
      toggle('leveler', 'Volume levelling', 'Evens out loudness between scenes and files'),
      el('h3', { textContent: 'Adjust' }), grid,
      el('div', { className: 'row left' }, [
        select('downmix', 'Surround downmix', [['standard', 'Standard'], ['dialogue', 'Clear dialogue'], ['cinematic', 'Cinematic (more rear + LFE)']]),
        select('channels', 'Channels', [['stereo', 'Stereo'], ['mono', 'Mono'], ['swap', 'Swap left / right']])
      ]),
      el('p', { className: 'muted', textContent: 'Audio delay only helps when the sound is ahead of the picture. Double-click a slider to reset it. Dolby Digital / DTS tracks cannot be decoded by this player.' }),
      el('div', { className: 'row' }, [
        el('button', { className: 'btn', textContent: 'Voice Tuner...', onclick: () => panel('voice') }),
        el('button', { className: 'btn', textContent: 'Reset all', onclick: () => { setAfx({ ...AFX_DEFAULTS }, true); refresh(); } })
      ]),
      actx ? '' : el('p', { textContent: 'Audio processing starts when media is playing.', style: 'color:#ff7b7b' })
    );
  }

  function buildMarks(body) {
    if (current < 0) { body.textContent = 'Nothing is playing.'; return; }
    const jump = (t) => el('button', { className: 'btn time', textContent: fmt(t), onclick: () => { seekTo(t); closeModal(); } });
    const progress = el('span', { className: 'muted' });
    const genBtn = el('button', { className: 'btn', textContent: smartChapters().length ? 'Regenerate smart chapters' : 'Generate smart chapters', onclick: async () => {
      genBtn.disabled = true;
      await generateSmartChapters((p) => { progress.textContent = `Analyzing scenes… ${Math.round(p * 100)}%`; });
      if (!$('#modal').classList.contains('hidden') && $('#modal-title').textContent === 'Bookmarks & Chapters') panel('marks');
    } });
    body.append(el('div', { className: 'row left' }, [
      el('button', { className: 'btn primary', textContent: 'Add bookmark at ' + fmt(video.currentTime), onclick: addBookmark }),
      fileChapters.length ? '' : genBtn, progress
    ]));

    const ch = getChapters();
    body.append(el('h3', { textContent: `Chapters${ch.length ? '' : ' — none'}${!fileChapters.length && ch.length ? ' (auto-detected)' : ''}` }));
    const chList = el('div', { className: 'marks' });
    ch.forEach((c, i) => chList.append(el('div', {}, [jump(c.t), el('span', { className: 'name', textContent: chapterTitle(c, i) })])));
    body.append(chList);

    const bm = getBookmarks();
    body.append(el('h3', { textContent: `Bookmarks${bm.length ? '' : ' — none (press K while playing)'}` }));
    const bmList = el('div', { className: 'marks' });
    bm.forEach((b, i) => {
      const name = el('input', { type: 'text', value: b.name, placeholder: 'Bookmark name', onchange: () => { const list = getBookmarks(); list[i].name = name.value.trim(); setBookmarks(list); } });
      const del = el('button', { className: 'btn', textContent: '✕', title: 'Delete', onclick: () => { setBookmarks(getBookmarks().filter((_, k) => k !== i)); panel('marks'); } });
      bmList.append(el('div', {}, [jump(b.t), name, del]));
    });
    body.append(bmList);
  }

  function buildEq(body) {
    const on = el('input', { type: 'checkbox', checked: settings.eqOn });
    const preset = el('select');
    for (const p of Object.keys(EQ_PRESETS)) preset.append(el('option', { value: p, textContent: p, selected: p === settings.eqPreset }));
    const bands = el('div', { className: 'eq' });
    const sliders = [];
    const mkBand = (label, val, min, max, onInput) => {
      const out = el('b', { textContent: (val > 0 ? '+' : '') + val.toFixed(1) });
      const r = el('input', { type: 'range', min, max, step: 0.1, value: val });
      r.oninput = () => { const v = Number(r.value); out.textContent = (v > 0 ? '+' : '') + v.toFixed(1); onInput(v); };
      bands.append(el('div', { className: 'band' }, [out, r, el('span', { textContent: label })]));
      return { r, out };
    };
    mkBand('Preamp', settings.eqPreamp, -20, 20, (v) => { settings.eqPreamp = v; saveSetting('eqPreamp'); applyEq(); });
    EQ_FREQS.forEach((f, i) => sliders.push(mkBand(f >= 1000 ? f / 1000 + 'k' : String(f), settings.eqGains[i], -20, 20, (v) => {
      settings.eqGains[i] = v; settings.eqPreset = 'Custom'; saveSetting('eqGains'); saveSetting('eqPreset');
      if (!settings.eqOn) { settings.eqOn = true; on.checked = true; saveSetting('eqOn'); }
      applyEq();
    })));
    on.onchange = () => { settings.eqOn = on.checked; saveSetting('eqOn'); applyEq(); osd(on.checked ? 'Equalizer on' : 'Equalizer off'); };
    preset.onchange = () => {
      settings.eqPreset = preset.value; settings.eqGains = EQ_PRESETS[preset.value].slice();
      settings.eqOn = true; on.checked = true;
      ['eqPreset', 'eqGains', 'eqOn'].forEach(saveSetting);
      sliders.forEach((s, i) => { s.r.value = settings.eqGains[i]; s.r.oninput(); settings.eqPreset = preset.value; });
      saveSetting('eqPreset'); applyEq();
    };
    body.append(
      el('div', { className: 'row left' }, [el('label', { style: 'margin:0;display:flex;gap:6px;align-items:center;color:inherit' }, [on, 'Enable']), el('span', { textContent: 'Preset', style: 'margin-left:16px;color:var(--muted)' }), preset]),
      bands,
      actx ? '' : el('p', { textContent: 'Audio processing is unavailable for this source.', style: 'color:#ff7b7b' })
    );
  }

  function buildFx(body) {
    const grid = el('div', { className: 'fx' });
    const rows = [
      ['Brightness', 'brightness', 0, 200, 1, '%'], ['Contrast', 'contrast', 0, 200, 1, '%'], ['Saturation', 'saturate', 0, 300, 1, '%'],
      ['Hue', 'hue', -180, 180, 1, '°'], ['Sepia', 'sepia', 0, 100, 1, '%'], ['Blur', 'blur', 0, 10, 0.5, 'px']
    ];
    const inputs = [];
    for (const [label, key, min, max, step, unit] of rows) {
      const v = el('span', { className: 'v', textContent: fx[key] + unit });
      const r = el('input', { type: 'range', min, max, step, value: fx[key] });
      r.oninput = () => { fx[key] = Number(r.value); v.textContent = fx[key] + unit; applyFx(); };
      inputs.push([r, key]);
      grid.append(el('span', { textContent: label }), r, v);
    }
    const flipH = el('input', { type: 'checkbox', checked: fx.flipH, onchange: () => { fx.flipH = flipH.checked; applyFx(); } });
    const flipV = el('input', { type: 'checkbox', checked: fx.flipV, onchange: () => { fx.flipV = flipV.checked; applyFx(); } });
    const aspect = el('select', { onchange: () => { aspectIdx = Number(aspect.value); layoutVideo(); } });
    ASPECTS.forEach((a, i) => aspect.append(el('option', { value: i, textContent: a.label, selected: i === aspectIdx })));
    const reset = el('button', { className: 'btn', textContent: 'Reset all', onclick: () => {
      fx = { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0, blur: 0, flipH: false, flipV: false };
      aspectIdx = 0; zoomIdx = 0; rotation = 0; applyFx(); openModal('Video Adjustments & Effects', buildFx);
    } });
    body.append(grid,
      el('div', { className: 'row left' }, [el('label', { style: 'margin:0;display:flex;gap:6px;color:inherit' }, [flipH, 'Mirror horizontally']), el('label', { style: 'margin:0 0 0 14px;display:flex;gap:6px;color:inherit' }, [flipV, 'Flip vertically'])]),
      el('div', { className: 'row left' }, [el('span', { textContent: 'Aspect ratio', style: 'color:var(--muted)' }), aspect, el('button', { className: 'btn', textContent: 'Rotate 90°', onclick: rotate }), el('span', { style: 'flex:1' }), reset]));
  }

  function buildInfo(body) {
    const item = playlist[current];
    if (!item) { body.textContent = 'Nothing is playing.'; return; }
    const buffered = video.buffered.length ? fmt(video.buffered.end(video.buffered.length - 1)) : '-';
    const rows = [
      ['Title', item.title], ['Location', item.src], ['Source', isUrl(item.src) ? (hls ? 'Network (HLS)' : 'Network') : 'Local file'],
      ['Duration', fmt(video.duration)], ['Position', fmt(video.currentTime)], ['Buffered to', buffered],
      ['Video', video.videoWidth ? `${video.videoWidth} × ${video.videoHeight} (~${Math.round(fps)} fps)` : 'No video track'],
      ['Speed', video.playbackRate.toFixed(2) + 'x'], ['Volume', Math.round(settings.volume * 100) + '%' + (settings.muted ? ' (muted)' : '')],
      ['Equalizer', settings.eqOn ? settings.eqPreset : 'Off'], ['Sound mode', settings.afx.mode + (settings.afx.surround ? ' (virtual surround)' : '') + (settings.afx.delay ? `, audio delay ${settings.afx.delay} ms` : '')], ['Subtitles', subFile ? `${subFile} (${cues.length} cues, delay ${Math.round(subDelay * 1000)} ms)` : 'None'],
      ['Subtitle tracks', String(subTracks.length)], ['Audio tracks', String(audioList().length || 1)],
      ['Chapters', getChapters().length ? `${getChapters().length}${fileChapters.length ? '' : ' (auto-detected)'}` : 'None'], ['Bookmarks', String(getBookmarks().length)],
      ['A-B loop', ab.a === null ? 'Off' : `${fmt(ab.a)} → ${ab.b === null ? '…' : fmt(ab.b)}`]
    ];
    const t = el('table', { className: 'kv' });
    for (const [k, v] of rows) t.append(el('tr', {}, [el('td', { textContent: k }), el('td', { textContent: v })]));
    body.append(t);
    if (!isUrl(item.src)) body.append(el('div', { className: 'row' }, [el('button', { className: 'btn', textContent: 'Show in folder', onclick: () => nova.showInFolder(item.src) })]));
  }

  function buildHelp(body) {
    const keys = [
      ['Ctrl + Shift + V', 'Voice Tuner'],
      ['Space', 'Play / Pause'], ['S', 'Stop'], ['N / P', 'Next / Previous'], ['← / →', 'Seek 10 s'], ['Shift + ← / →', 'Seek 3 s'], ['Ctrl + ← / →', 'Seek 1 min'],
      ['0 – 9', 'Jump to 0–90 %'], ['Home / End', 'Start / End'], ['E', 'Next frame'], ['[ / ] / =', 'Slower / Faster / Normal'], ['↑ / ↓, wheel', 'Volume (up to 200 %)'], ['M', 'Mute'], ['Shift + M', 'Next sound mode'], ['Ctrl + Shift + E', 'Audio effects'],
      ['F, double-click', 'Fullscreen'], ['Esc', 'Exit fullscreen'], ['A', 'Aspect ratio'], ['Z', 'Zoom'], ['Ctrl + R', 'Rotate'], ['B', 'A-B loop'], ['L', 'Repeat off/all/one'], ['R', 'Shuffle'],
      ['V', 'Next subtitle track / off'], ['Shift + A', 'Next audio track'], ['Ctrl + Shift + T', 'Track menu'], ['G / H', 'Subtitle delay ∓50 ms'],
      ['K', 'Add bookmark'], ['Shift + N / P', 'Next / previous chapter'], ['Ctrl + K', 'Bookmarks & chapters'], ['Ctrl + B', 'Media library'],
      ['Shift + S', 'Snapshot'], ['Ctrl + O', 'Open file'], ['Ctrl + F', 'Open folder'], ['Ctrl + N', 'Network stream'],
      ['Ctrl + L', 'Playlist'], ['Ctrl + E', 'Equalizer'], ['Ctrl + J', 'Video effects'], ['Ctrl + I', 'Media info'], ['Ctrl + T', 'Jump to time'], ['Ctrl + P', 'Picture-in-picture'], ['Delete', 'Remove selected from playlist']
    ];
    const box = el('div', { className: 'keys' });
    for (const [k, d] of keys) box.append(el('div', {}, [el('span', { textContent: d }), el('kbd', { textContent: k })]));
    body.append(box);
  }

  function buildNetwork(body) {
    const input = el('input', { type: 'text', placeholder: 'https://example.com/video.mp4  or  .../playlist.m3u8' });
    const go = () => { const u = input.value.trim(); if (!isUrl(u)) { input.style.borderColor = '#ff5c5c'; return; } closeModal(); addPaths([u], true); };
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    body.append(el('label', { textContent: 'Enter a network URL (HTTP/HTTPS file or HLS .m3u8 stream):' }), input,
      el('div', { className: 'row' }, [el('button', { className: 'btn', textContent: 'Cancel', onclick: closeModal }), el('button', { className: 'btn primary', textContent: 'Play', onclick: go })]));
  }

  function buildJump(body) {
    const input = el('input', { type: 'text', value: fmt(video.currentTime), placeholder: 'hh:mm:ss' });
    const go = () => { const t = parseTime(input.value); if (isNaN(t)) { input.style.borderColor = '#ff5c5c'; return; } closeModal(); seekTo(t); osd('Jump to ' + fmt(t)); };
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    body.append(el('label', { textContent: `Time (duration ${fmt(video.duration)}):` }), input,
      el('div', { className: 'row' }, [el('button', { className: 'btn', textContent: 'Cancel', onclick: closeModal }), el('button', { className: 'btn primary', textContent: 'Go', onclick: go })]));
  }

  // ---------- commands ----------
  const commands = {
    toggle: togglePlay, stop: () => stop(false), next: () => next(false), prev,
    speed: (d) => changeSpeed(d), seekBy: (d) => seekBy(d), frame: frameStep, jump: () => current >= 0 && panel('jump'),
    abLoop: toggleAb, repeat: cycleRepeat, shuffle: toggleShuffle,
    volume: (d) => setVolume(settings.volume + d), mute: toggleMute,
    fullscreen: () => toggleFullscreen(), aspect: cycleAspect, zoom: cycleZoom, rotate, snapshot,
    pip: () => { if (document.pictureInPictureElement) document.exitPictureInPicture(); else if (video.videoWidth) video.requestPictureInPicture().catch(() => osd('Picture-in-picture unavailable')); },
    loadSubtitle: pickSubtitle,
    subToggle: cycleSub,
    audioTrack: cycleAudio,
    soundMode: cycleSoundMode,
    tracks: openTracks,
    bookmark: addBookmark,
    chapter: (d) => jumpMark(d),
    library: () => window.NovaLibrary && window.NovaLibrary.toggle(),
    subDelay: (d) => { subDelay = Math.round((subDelay + d) * 1000) / 1000; osd('Subtitle delay ' + Math.round(subDelay * 1000) + ' ms'); },
    subSize: (d) => { settings.subScale = clamp(Math.round((settings.subScale + d) * 10) / 10, 0.5, 3); saveSetting('subScale'); document.documentElement.style.setProperty('--sub-scale', settings.subScale); osd('Subtitle size ' + Math.round(settings.subScale * 100) + '%'); },
    panel, network: () => panel('network'),
    savePlaylist: async () => { if (!playlist.length) return osd('Playlist is empty'); const f = await nova.savePlaylist(playlist.map((p) => ({ src: p.src, title: p.title }))); if (f) osd('Playlist saved'); }
  };
  nova.onCmd(({ name, arg }) => commands[name] && commands[name](arg));
  nova.onAdd(({ files, play }) => addPaths(files, play));

  // ---------- keyboard ----------
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
    if (e.key === 'Escape') {
      if (!$('#modal').classList.contains('hidden')) return closeModal();
      if (!$('#tracks-pop').classList.contains('hidden')) return $('#tracks-pop').classList.add('hidden');
      if (!$('#library').classList.contains('hidden')) return window.NovaLibrary.close();
      if (document.body.classList.contains('fs')) return toggleFullscreen(false);
    }
    if (typing || !$('#modal').classList.contains('hidden') || !$('#library').classList.contains('hidden')) return;
    const k = e.key;
    if (e.shiftKey && (k === 'N' || k === 'P')) { e.preventDefault(); return jumpMark(k === 'N' ? 1 : -1); }
    if (e.shiftKey && k === 'A') { e.preventDefault(); return cycleAudio(); }
    if (e.shiftKey && k === 'M') { e.preventDefault(); return cycleSoundMode(); }
    if (e.ctrlKey && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); return seekBy(k === 'ArrowLeft' ? -60 : 60); }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const map = {
      ' ': togglePlay, 'f': () => toggleFullscreen(), 's': () => stop(false), 'n': () => next(false), 'p': prev, 'm': toggleMute,
      'ArrowLeft': () => seekBy(e.shiftKey ? -3 : -10), 'ArrowRight': () => seekBy(e.shiftKey ? 3 : 10),
      'ArrowUp': () => setVolume(settings.volume + 0.05), 'ArrowDown': () => setVolume(settings.volume - 0.05),
      '[': () => changeSpeed(-1), ']': () => changeSpeed(1), '=': () => changeSpeed(0), '+': () => changeSpeed(1), '-': () => changeSpeed(-1),
      'e': frameStep, 'b': toggleAb, 'l': cycleRepeat, 'r': toggleShuffle, 'a': cycleAspect, 'z': cycleZoom,
      'v': commands.subToggle, 'g': () => commands.subDelay(-0.05), 'h': () => commands.subDelay(0.05), 'k': addBookmark,
      'S': snapshot, 'Home': () => seekTo(0), 'End': () => seekTo(video.duration - 1),
      'Delete': () => { if (selected.size) removeItems([...selected]); }
    };
    const fn = map[k] || map[k.toLowerCase()];
    if (/^[0-9]$/.test(k) && current >= 0) { e.preventDefault(); seekTo((Number(k) / 10) * video.duration); return osd(fmt(video.currentTime)); }
    if (k === 'S' && e.shiftKey) { e.preventDefault(); return snapshot(); }
    if (fn) { e.preventDefault(); fn(); }
  });

  // ---------- mouse ----------
  let clickTimer = null;
  stage.addEventListener('click', (e) => {
    if (e.target.closest('#welcome')) return;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(togglePlay, 220);
  });
  stage.addEventListener('dblclick', (e) => { if (e.target.closest('#welcome')) return; clearTimeout(clickTimer); toggleFullscreen(); });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); setVolume(settings.volume + (e.deltaY < 0 ? 0.05 : -0.05)); }, { passive: false });

  let idleTimer, lastMouse = '';
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!video.paused && current >= 0) document.body.classList.add('idle'); }, 2500);
  }
  // Chromium fires synthetic mousemoves on layout/cursor changes; only real movement should wake the UI.
  document.addEventListener('mousemove', (e) => {
    const pos = e.screenX + ',' + e.screenY;
    if (pos === lastMouse) return;
    lastMouse = pos;
    wake();
  });

  // Seek bar
  const seekEl = $('#seek');
  const frac = (e) => clamp((e.clientX - seekEl.getBoundingClientRect().left) / seekEl.clientWidth, 0, 1);
  seekEl.addEventListener('mousedown', (e) => {
    if (current < 0 || !isFinite(video.duration)) return;
    seeking = true; seekTo(frac(e) * video.duration);
    const move = (ev) => { seekTo(frac(ev) * video.duration); updateSeekUi(); };
    const up = () => { seeking = false; removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
  seekEl.addEventListener('mousemove', (e) => {
    const tip = $('#seek-tip');
    if (!isFinite(video.duration)) return tip.classList.add('hidden');
    const t = frac(e) * video.duration;
    tip.classList.remove('hidden');
    showPreview(t);
    $('#seek-time').textContent = fmt(t);
    $('#seek-chap').textContent = chapterAt(t);
    const half = tip.offsetWidth / 2, w = seekEl.clientWidth;
    tip.style.left = clamp(frac(e) * w, half, w - half) + 'px';
  });
  seekEl.addEventListener('mouseleave', () => $('#seek-tip').classList.add('hidden'));

  // Buttons
  $('#b-play').onclick = togglePlay;
  $('#b-stop').onclick = () => stop(false);
  $('#b-prev').onclick = prev;
  $('#b-next').onclick = () => next(false);
  $('#b-full').onclick = () => toggleFullscreen();
  $('#b-list').onclick = () => panel('playlist');
  $('#b-eq').onclick = () => panel('eq');
  $('#b-fx').onclick = () => panel('fx');
  $('#b-sub').onclick = openTracks;
  $('#b-mark').onclick = () => panel('marks');
  $('#b-lib').onclick = () => commands.library();
  $('#w-lib').onclick = () => commands.library();
  $('#b-snap').onclick = snapshot;
  $('#b-repeat').onclick = cycleRepeat;
  $('#b-shuffle').onclick = toggleShuffle;
  $('#b-mute').onclick = toggleMute;
  $('#b-sound').onclick = cycleSoundMode;
  $('#b-sound').oncontextmenu = (e) => { e.preventDefault(); panel('afx'); };
  $('#b-speed').onclick = () => changeSpeed(1);
  $('#b-speed').oncontextmenu = (e) => { e.preventDefault(); changeSpeed(0); };
  $('#b-speed').onwheel = (e) => { e.preventDefault(); changeSpeed(e.deltaY < 0 ? 1 : -1); };
  $('#volume').oninput = (e) => setVolume(Number(e.target.value) / 100, false);
  $('#w-open').onclick = () => nova.openFiles();
  $('#w-folder').onclick = () => nova.openFolder();
  $('#w-net').onclick = () => panel('network');
  $('#w-voice').onclick = () => panel('voice');
  $('#modal-close').onclick = closeModal;
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
  $('#pl-add').onclick = () => nova.openFiles();
  $('#pl-clear').onclick = clearPlaylist;
  $('#pl-sort').onclick = () => { const cur = playlist[current]; playlist.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })); current = cur ? playlist.indexOf(cur) : -1; rebuildOrder(); renderPlaylist(); };
  $('#pl-search').oninput = renderPlaylist;

  // Drag & drop files/folders onto the window
  let dragDepth = 0;
  const isFileDrag = (e) => e.dataTransfer && e.dataTransfer.types.includes('Files');
  addEventListener('dragenter', (e) => { if (!isFileDrag(e)) return; dragDepth++; $('#drop').classList.remove('hidden'); });
  addEventListener('dragleave', (e) => { if (!isFileDrag(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.add('hidden'); } });
  addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault(); });
  addEventListener('drop', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault(); dragDepth = 0; $('#drop').classList.add('hidden');
    const paths = [...e.dataTransfer.files].map((f) => nova.pathForFile(f)).filter(Boolean);
    if (activeModal?.drop) return activeModal.drop(paths[0]);
    const onlySubs = paths.length && paths.every((p) => SUB_RE.test(p));
    if (onlySubs) { if (current >= 0) loadSubtitleFile(paths[0]); else osd('Open a video first'); return; }
    if (paths.length) addPaths(paths, true);
  });

  // ---------- media element events ----------
  video.addEventListener('play', () => { $('#voice-preview')?.pause(); updatePlayIcon(); wake(); });
  video.addEventListener('pause', () => { updatePlayIcon(); document.body.classList.remove('idle'); savePosition(true); });
  video.addEventListener('loadedmetadata', () => {
    const audioOnly = !video.videoWidth;
    document.body.classList.toggle('audio-mode', audioOnly);
    $('#audio-art').classList.toggle('hidden', !audioOnly);
    layoutVideo();
    refreshMarks();
    const item = playlist[current];
    if (item && !isUrl(item.src) && isFinite(video.duration)) { const m = store.get('meta', {}); m[item.src] = video.duration; store.set('meta', m); }
    if (item) {
      if (!item.duration && isFinite(video.duration)) { item.duration = video.duration; renderPlaylist(); }
      const pos = store.get('positions', {})[item.src];
      if (pos && isFinite(video.duration) && pos < video.duration - 15) { video.currentTime = pos; osd('Resumed at ' + fmt(pos)); }
    }
  });
  video.addEventListener('ended', () => {
    if (settings.repeat === 'one') { video.currentTime = 0; video.play(); return; }
    const item = playlist[current];
    if (item) { const pos = store.get('positions', {}); delete pos[item.src]; store.set('positions', pos); markWatched(item.src); }
    next(true);
  });
  video.addEventListener('error', () => {
    if (!video.getAttribute('src') && !hls) return;
    const code = video.error && video.error.code;
    onError(code === 4 ? 'Unsupported format/codec' : code === 2 ? 'Network error' : 'Cannot play this media');
  });
  video.addEventListener('ratechange', () => { $('#b-speed').textContent = video.playbackRate.toFixed(2) + 'x'; });
  addEventListener('resize', layoutVideo);
  addEventListener('beforeunload', () => savePosition(true));

  // Estimate frame rate for frame stepping.
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    let last = null;
    const onFrame = (_now, meta) => {
      if (last && meta.presentedFrames - last.frames > 0 && meta.mediaTime > last.time) {
        const est = (meta.presentedFrames - last.frames) / (meta.mediaTime - last.time);
        if (est > 5 && est < 240) fps = fps * 0.9 + est * 0.1;
      }
      last = { frames: meta.presentedFrames, time: meta.mediaTime };
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  }

  // ---------- render loop ----------
  const viz = $('#viz'), vctx = viz.getContext('2d');
  let freq = null;
  function drawViz() {
    if (!document.body.classList.contains('audio-mode') || !analyser) return;
    const w = viz.width = viz.clientWidth, h = viz.height = viz.clientHeight;
    if (!freq) freq = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(freq);
    vctx.clearRect(0, 0, w, h);
    const n = 64, bw = w / n, top = freq.length * 0.7;
    for (let i = 0; i < n; i++) {
      // Log-spaced bins so bass, mids and treble each get a fair share of the bars.
      const lo = Math.floor(2 * Math.pow(top / 2, i / n)), hi = Math.max(lo + 1, Math.floor(2 * Math.pow(top / 2, (i + 1) / n)));
      let peak = 0;
      for (let b = lo; b < hi && b < freq.length; b++) peak = Math.max(peak, freq[b]);
      const v = peak / 255;
      const bh = v * h * 0.55;
      const grad = vctx.createLinearGradient(0, h, 0, h - bh);
      grad.addColorStop(0, 'rgba(255,136,0,.9)'); grad.addColorStop(1, 'rgba(255,210,120,.6)');
      vctx.fillStyle = grad;
      vctx.fillRect(i * bw + 1, h - bh, bw - 2, bh);
    }
  }
  function updateSeekUi() {
    const d = video.duration, t = video.currentTime;
    const p = isFinite(d) && d > 0 ? (t / d) * 100 : 0;
    $('#seek-fill').style.width = p + '%';
    $('#seek-thumb').style.left = p + '%';
    if (video.buffered.length && isFinite(d)) $('#seek-buffer').style.width = (video.buffered.end(video.buffered.length - 1) / d) * 100 + '%';
    else $('#seek-buffer').style.width = '0';
    $('#time').textContent = current >= 0 ? fmt(t) + ' / ' + fmt(d) : '--:-- / --:--';
  }
  function tick() {
    if (current >= 0) {
      if (ab.a !== null && ab.b !== null && video.currentTime >= ab.b) video.currentTime = ab.a;
      if (ab.a !== null) updateAb();
      if (!video.paused) savePosition(false);
    }
    updateSeekUi();
    renderSubs();
    drawViz();
    requestAnimationFrame(tick);
  }

  // ---------- init ----------
  document.documentElement.style.setProperty('--sub-scale', settings.subScale);
  applyVolume();
  updateModeButtons();
  updateSoundButton();
  layoutVideo();
  showWelcome(true);
  requestAnimationFrame(tick);
  nova.ready().then((files) => { if (files && files.length) addPaths(files, true); });

  // Exposed for debugging / automated checks.
  window.NovaApp = { store, fmt, osd, baseName, toSrc, isUrl, el, addPaths, clearPlaylist, frameVideo, openFrames, seekFrame, closeFrames, get currentSrc() { return markKey(); } };
  window.__nova = { get state() { return { playlist: playlist.map((p) => p.title), current, paused: video.paused, time: video.currentTime, duration: video.duration, volume: settings.volume, cues: cues.length, eq: settings.eqOn, rate: video.playbackRate, audioGraph: !!actx, videoWidth: video.videoWidth, subTracks: subTracks.map((t) => t.label), subIdx, chapters: getChapters().length, bookmarks: getBookmarks().length, audioTracks: audioList().map(audioLabel), soundMode: settings.afx.mode, audioLevel: (() => { if (!analyser) return null; const d = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length); })() }; }, get audioContext() { return actx; }, commands, addPaths, load };
})();
