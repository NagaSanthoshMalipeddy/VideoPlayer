/* NovaPlayer media library: scans folders, generates thumbnails, groups movies / TV shows / music. */
(() => {
  const A = window.NovaApp;
  const $ = (s) => document.querySelector(s);
  const el = A.el;
  const AUDIO_RE = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|wma|aiff?)$/i;
  const pad = (n) => String(n).padStart(2, '0');
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true });
  const byEpisode = (a, b) => a.season - b.season || a.episode - b.episode;

  let items = [];
  let folders = [];
  let tab = 'home';
  let showName = null;
  const meta = A.store.get('meta', {});
  let metaTimer;
  const saveMeta = () => { clearTimeout(metaTimer); metaTimer = setTimeout(() => A.store.set('meta', { ...A.store.get('meta', {}), ...meta }), 1000); };

  // "@GRP_x265.Some Movie.2019.720p.BluRay.mkv" -> "Some Movie (2019)"; "Show.Name.S01E02.1080p.mkv" -> show/season/episode
  function parseName(p) {
    const tidy = (s) => s.replace(/[._]+/g, ' ').replace(/\s*[-–([]+\s*$/, '').replace(/\s+/g, ' ').trim();
    let n = A.baseName(p).replace(/\.[^.]+$/, '');
    n = n.replace(/^(\[[^\]]*\]\s*)+/, '').replace(/^@\w+?[_\s.-]+(x26[45][._\s-]+)?/i, '').replace(/^www\.\S+\s*-\s*/i, '');
    const ep = n.match(/^(.*?)[\s._-]*\bS(\d{1,2})[\s._-]*E(\d{1,3})/i) || n.match(/^(.*?)[\s._-]+(\d{1,2})x(\d{2,3})\b/i);
    if (ep && tidy(ep[1])) {
      const show = tidy(ep[1]).replace(/\s*\(?\b(19|20)\d{2}\)?$/, '');
      return { show, season: +ep[2], episode: +ep[3], title: `${show} S${pad(ep[2])}E${pad(ep[3])}` };
    }
    const m = n.match(/^(.*?)[\s._([-]+((?:19|20)\d{2})(?:[\s._)\]-]|$)/);
    if (m && tidy(m[1])) return { title: `${tidy(m[1])} (${m[2]})`, year: +m[2] };
    const q = n.split(/[\s._-](?:2160p|1080p|720p|480p|4k|bluray|brrip|bdrip|web-?dl|webrip|hdrip|dvdrip|hdtv|x26[45]|hevc|h\.?26[45])\b/i)[0];
    return { title: tidy(q) || tidy(n) || A.baseName(p) };
  }
  const enrich = (r) => ({ ...r, ...parseName(r.path), audio: AUDIO_RE.test(r.path) });

  async function refresh() {
    Object.assign(meta, A.store.get('meta', {}));
    folders = (await nova.libraryGet()).folders;
    items = folders.length ? (await nova.libraryScan()).map(enrich) : [];
    render();
  }

  function continueWatching() {
    const positions = A.store.get('positions', {});
    const recent = A.store.get('recent', []).map((r) => r.src);
    const byPath = new Map(items.map((i) => [i.path, i]));
    return Object.keys(positions).filter((p) => !A.isUrl(p))
      .sort((a, b) => (recent.indexOf(a) + 1 || 1e9) - (recent.indexOf(b) + 1 || 1e9))
      .slice(0, 12)
      .map((p) => byPath.get(p) || enrich({ path: p, folder: '', mtime: 0, thumb: null }));
  }
  function groupShows(eps) {
    const map = new Map();
    for (const e of eps) {
      const key = e.show.toLowerCase();
      if (!map.has(key)) map.set(key, { name: e.show, eps: [] });
      map.get(key).eps.push(e);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------- thumbnails ----------
  const fv = A.frameVideo();
  const canvas = el('canvas', { width: 384, height: 216 });
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const queue = [];
  let working = false;
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); queue.push(e.target._item); pump(); }
  }, { root: $('#lib-body'), rootMargin: '300px' });

  function drawCover() {
    const vw = fv.videoWidth, vh = fv.videoHeight, cr = canvas.width / canvas.height;
    let sw = vw, sh = vh, sx = 0, sy = 0;
    if (vw / vh > cr) { sw = vh * cr; sx = (vw - sw) / 2; } else { sh = vw / cr; sy = (vh - sh) / 2; }
    g.drawImage(fv, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 400) sum += px[i] + px[i + 1] + px[i + 2];
    return sum / (px.length / 400) / 3; // average brightness, to skip black frames
  }
  async function pump() {
    if (working || !queue.length) return;
    working = true;
    const item = queue.shift();
    try {
      if (!item.thumb && (await A.openFrames(fv, A.toSrc(item.path)))) {
        if (isFinite(fv.duration)) { meta[item.path] = fv.duration; saveMeta(); }
        if (fv.videoWidth) {
          let t = Math.min(fv.duration * 0.1 || 1, 300);
          for (let attempt = 0; attempt < 3; attempt++, t = Math.min(t * 1.8, fv.duration * 0.8)) {
            if (!(await A.seekFrame(fv, t))) break;
            if (drawCover() > 24) break;
          }
          item.thumb = await nova.thumbSave(item.path, canvas.toDataURL('image/jpeg', 0.82));
        }
      }
      if (item.thumb) {
        const pos = A.store.get('positions', {})[item.path];
        for (const art of document.querySelectorAll('#lib-body .art')) {
          if (art._item.path !== item.path) continue;
          if (!art.querySelector('img')) art.append(el('img', { src: item.thumb }));
          if (meta[item.path] && !art.querySelector('.dur')) art.append(el('span', { className: 'dur', textContent: A.fmt(meta[item.path]) }));
          if (pos && meta[item.path] && !art.querySelector('.prog')) art.append(el('div', { className: 'prog', style: `width:${Math.min(100, (pos / meta[item.path]) * 100)}%` }));
        }
      }
    } catch (e) { console.warn('Thumbnail failed', item.path, e); }
    working = false;
    if ($('#library').classList.contains('hidden')) { queue.length = 0; A.closeFrames(fv); } else pump();
  }

  // ---------- rendering ----------
  const empty = (text) => el('div', { className: 'empty', textContent: text });
  function section(body, title, content, note) {
    body.append(el('h3', {}, [title, note ? el('small', { textContent: note }) : '']), content);
  }
  const row = (cards) => el('div', { className: 'lib-row' }, cards);
  const grid = (cards) => el('div', { className: 'lib-grid' }, cards);

  function card(item, title, sub, onclick) {
    const positions = A.store.get('positions', {});
    const watched = A.store.get('watched', {});
    const d = meta[item.path], pos = positions[item.path];
    const art = el('div', { className: 'art', textContent: item.audio ? '\u266a' : '\u25b6' });
    art._item = item;
    if (item.thumb) art.append(el('img', { src: item.thumb, loading: 'lazy' }));
    else if (!item.audio) observer.observe(art);
    if (d) art.append(el('span', { className: 'dur', textContent: A.fmt(d) }));
    if (pos && d) art.append(el('div', { className: 'prog', style: `width:${Math.min(100, (pos / d) * 100)}%` }));
    else if (watched[item.path]) art.append(el('span', { className: 'badge', textContent: '\u2713 Watched' }));
    return el('div', { className: 'card', title: item.path, onclick }, [art, el('div', { className: 't', textContent: title }), el('div', { className: 's', textContent: sub })]);
  }
  const folderOf = (p) => p.split(/[\\/]/).slice(-2, -1)[0] || '';
  const itemCard = (i) => card(i, i.title, folderOf(i.path), () => play(i));
  function showCard(s) {
    const first = s.eps.find((e) => e.thumb) || s.eps.slice().sort(byEpisode)[0];
    const seasons = new Set(s.eps.map((e) => e.season)).size;
    return card(first, s.name, `${s.eps.length} episode${s.eps.length > 1 ? 's' : ''} \u00b7 ${seasons} season${seasons > 1 ? 's' : ''}`, () => { tab = 'shows'; showName = s.name; render(); });
  }

  function render() {
    document.querySelectorAll('#lib-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const body = $('#lib-body');
    observer.disconnect();
    body.innerHTML = '';
    const q = $('#lib-search').value.trim().toLowerCase();
    const match = (i) => !q || `${i.title} ${i.show || ''} ${i.path}`.toLowerCase().includes(q);
    const videos = items.filter((i) => !i.audio && match(i));
    const episodes = videos.filter((i) => i.show);
    const movies = videos.filter((i) => !i.show).sort(byTitle);
    const music = items.filter((i) => i.audio && match(i)).sort(byTitle);

    if (tab === 'folders' || (!folders.length && tab === 'home')) return renderFolders(body);
    if (tab === 'home') {
      const cw = continueWatching().filter(match);
      if (cw.length) section(body, 'Continue watching', row(cw.map((i) => card(i, i.title, 'Resume at ' + A.fmt(A.store.get('positions', {})[i.path]), () => play(i)))));
      const recent = [...videos].sort((a, b) => b.mtime - a.mtime).slice(0, 20);
      if (recent.length) section(body, 'Recently added', row(recent.map(itemCard)));
      const shows = groupShows(episodes);
      if (shows.length) section(body, 'TV shows', row(shows.map(showCard)));
      if (movies.length) section(body, 'Movies', row(movies.slice(0, 30).map(itemCard)), movies.length > 30 ? `${movies.length} total \u2014 see Movies tab` : '');
      if (!body.childElementCount) body.append(empty(q ? 'Nothing matches your search.' : 'No videos found in your library folders.'));
    } else if (tab === 'movies') {
      section(body, 'Movies', movies.length ? grid(movies.map(itemCard)) : empty('No movies found.'), `${movies.length}`);
    } else if (tab === 'shows') {
      const shows = groupShows(episodes);
      const s = showName && shows.find((x) => x.name === showName);
      if (!s) { showName = null; return section(body, 'TV shows', shows.length ? grid(shows.map(showCard)) : empty('No TV episodes found (file names like "Show.S01E02.mkv").'), `${shows.length}`); }
      body.append(el('div', { className: 'row left' }, [el('button', { className: 'btn', textContent: '\u2190 All shows', onclick: () => { showName = null; render(); } })]));
      const bySeason = new Map();
      for (const e of s.eps.sort(byEpisode)) { if (!bySeason.has(e.season)) bySeason.set(e.season, []); bySeason.get(e.season).push(e); }
      for (const [season, eps] of bySeason) section(body, `${s.name} \u2014 Season ${season}`, grid(eps.map((e) => card(e, `Episode ${e.episode}`, A.baseName(e.path), () => play(e)))), `${eps.length} episode${eps.length > 1 ? 's' : ''}`);
    } else if (tab === 'music') {
      const list = el('div', { className: 'lib-list' });
      music.forEach((m, i) => list.append(el('div', { title: m.path, onclick: () => playAll(music, i) }, [
        el('span', { textContent: '\u266a', className: 's' }), el('span', { className: 't', textContent: m.title }),
        el('span', { className: 's', textContent: folderOf(m.path) }), el('span', { className: 's', textContent: meta[m.path] ? A.fmt(meta[m.path]) : '' })
      ])));
      section(body, 'Music', music.length ? list : empty('No audio files found.'), `${music.length}`);
    }
  }

  function renderFolders(body) {
    tab = 'folders';
    document.querySelectorAll('#lib-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const list = el('div', { className: 'lib-list' });
    for (const f of folders) {
      list.append(el('div', {}, [
        el('span', { className: 't', textContent: f }),
        el('span', { className: 's', textContent: `${items.filter((i) => i.folder === f).length} files` }),
        el('button', { className: 'btn x', textContent: 'Remove', onclick: async () => { await nova.libraryRemoveFolder(f); refresh(); } })
      ]));
    }
    section(body, 'Library folders', folders.length ? list : empty('Add the folders that contain your movies, TV shows and music.'));
    body.append(el('div', { className: 'row left' }, [
      el('button', { className: 'btn primary', textContent: 'Add folder\u2026', onclick: async () => { await nova.libraryAddFolder(); tab = 'home'; refresh(); } }),
      folders.length ? el('button', { className: 'btn', textContent: 'Rescan', onclick: refresh }) : ''
    ]));
  }

  async function playAll(list, index) {
    close();
    A.clearPlaylist();
    await A.addPaths(list.map((x) => x.path), true, index);
  }
  function play(item) {
    if (item.show) {
      const eps = items.filter((i) => i.show && i.show.toLowerCase() === item.show.toLowerCase()).sort(byEpisode);
      const idx = eps.findIndex((e) => e.path === item.path);
      if (idx >= 0) return playAll(eps, idx);
    }
    close();
    A.addPaths([item.path], true);
  }

  function open() { $('#library').classList.remove('hidden'); refresh(); }
  function close() { $('#library').classList.add('hidden'); observer.disconnect(); }
  function toggle() { if ($('#library').classList.contains('hidden')) open(); else close(); }

  document.querySelectorAll('#lib-tabs button').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; showName = null; render(); }; });
  $('#lib-search').oninput = render;
  $('#lib-close').onclick = close;

  window.NovaLibrary = { open, close, toggle, parseName };
})();
