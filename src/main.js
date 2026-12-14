const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const crypto = require('crypto');
const { probeMedia } = require('./media-probe');

const MEDIA_EXT = new Set([
  'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'ogv', '3gp', 'ts', 'm2ts', 'mpg', 'mpeg', 'wmv', 'flv',
  'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif'
]);
const SUB_EXT = new Set(['srt', 'vtt']);
const MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', mkv: 'video/webm', webm: 'video/webm', ogv: 'video/ogg',
  '3gp': 'video/3gpp', ts: 'video/mp2t', m2ts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv', flv: 'video/x-flv', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma', aiff: 'audio/aiff', aif: 'audio/aiff',
  html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg'
};

const RENDERER_DIR = path.join(__dirname, 'renderer');
const HLS_DIR = path.join(__dirname, '..', 'node_modules', 'hls.js', 'dist');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Exposes HTMLMediaElement.audioTracks so multi-audio files can switch tracks.
app.commandLine.appendSwitch('enable-blink-features', 'AudioVideoTracks');

protocol.registerSchemesAsPrivileged([
  { scheme: 'nova', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
]);

const ext = (p) => path.extname(p).slice(1).toLowerCase();
const isMedia = (p) => MEDIA_EXT.has(ext(p));

let win = null;
let pendingFiles = filesFromArgv(process.argv);

function filesFromArgv(argv) {
  return argv.slice(app.isPackaged ? 1 : 2).filter((a) => !a.startsWith('-') && fs.existsSync(a) && (isMedia(a) || ext(a) === 'm3u')).map((a) => path.resolve(a));
}

// Serves app files (nova://app/...) and local media (nova://media/<encoded path>) from one origin,
// so Web Audio (equalizer) and canvas snapshots work, with Range support for seeking.
async function handleNova(request) {
  const url = new URL(request.url);
  let filePath;
  if (url.host === 'app') {
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    filePath = rel.startsWith('vendor/') ? path.join(HLS_DIR, path.basename(rel)) : path.join(RENDERER_DIR, rel);
    if (!filePath.startsWith(RENDERER_DIR) && !filePath.startsWith(HLS_DIR)) return new Response('Forbidden', { status: 403 });
  } else if (url.host === 'media') {
    filePath = decodeURIComponent(url.pathname.slice(1));
  } else if (url.host === 'thumb') {
    const name = path.basename(url.pathname);
    if (!/^[a-f0-9]{40}\.jpg$/.test(name)) return new Response('Not found', { status: 404 });
    filePath = path.join(thumbDir(), name);
  } else {
    return new Response('Not found', { status: 404 });
  }

  let stat;
  try { stat = await fs.promises.stat(filePath); } catch { return new Response('Not found', { status: 404 }); }
  if (!stat.isFile()) return new Response('Not found', { status: 404 });

  const type = MIME[ext(filePath)] || 'application/octet-stream';
  const cors = { 'Access-Control-Allow-Origin': '*' };
  const range = request.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) {
    let start = m[1] === '' ? stat.size - Number(m[2]) : Number(m[1]);
    let end = m[1] !== '' && m[2] !== '' ? Number(m[2]) : stat.size - 1;
    start = Math.max(0, start); end = Math.min(end, stat.size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(filePath, { start, end })), {
      status: 206,
      headers: { ...cors, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${stat.size}` }
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(filePath)), {
    status: 200,
    headers: { ...cors, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(stat.size) }
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function listMedia(dir, recursive = true, depth = 0, maxDepth = 4) {
  let out = [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && recursive && depth < maxDepth) out = out.concat(listMedia(full, recursive, depth + 1, maxDepth));
    else if (e.isFile() && isMedia(full)) out.push(full);
  }
  return out;
}

function readM3u(file) {
  const dir = path.dirname(file);
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => (/^[a-z]+:\/\//i.test(l) ? l : path.resolve(dir, l)))
    .filter((l) => /^[a-z]+:\/\//i.test(l) || fs.existsSync(l));
}

async function openFiles(append) {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open Media',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Media files', extensions: [...MEDIA_EXT, 'm3u'] },
      { name: 'All files', extensions: ['*'] }
    ]
  });
  if (!r.canceled && r.filePaths.length) send('media:add', { files: r.filePaths, play: !append });
}

async function openFolder() {
  const r = await dialog.showOpenDialog(win, { title: 'Open Folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths.length) return;
  const files = listMedia(r.filePaths[0]);
  if (!files.length) return dialog.showMessageBox(win, { type: 'info', message: 'No playable media found in that folder.' });
  send('media:add', { files, play: true });
}

function buildMenu() {
  const cmd = (name, arg) => () => send('cmd', { name, arg });
  const template = [
    {
      label: '&Media',
      submenu: [
        { label: 'Open File...', accelerator: 'CmdOrCtrl+O', click: () => openFiles(false) },
        { label: 'Add to Playlist...', accelerator: 'CmdOrCtrl+Shift+O', click: () => openFiles(true) },
        { label: 'Open Folder...', accelerator: 'CmdOrCtrl+F', click: openFolder },
        { label: 'Open Network Stream...', accelerator: 'CmdOrCtrl+N', click: cmd('network') },
        { type: 'separator' },
        { label: 'Save Playlist...', accelerator: 'CmdOrCtrl+Y', click: cmd('savePlaylist') },
        { type: 'separator' },
        { role: 'quit', accelerator: 'CmdOrCtrl+Q' }
      ]
    },
    {
      label: '&Playback',
      submenu: [
        { label: 'Play / Pause', accelerator: 'Space', registerAccelerator: false, click: cmd('toggle') },
        { label: 'Stop', accelerator: 'S', registerAccelerator: false, click: cmd('stop') },
        { label: 'Previous', accelerator: 'P', registerAccelerator: false, click: cmd('prev') },
        { label: 'Next', accelerator: 'N', registerAccelerator: false, click: cmd('next') },
        { type: 'separator' },
        { label: 'Faster', accelerator: ']', registerAccelerator: false, click: cmd('speed', 1) },
        { label: 'Slower', accelerator: '[', registerAccelerator: false, click: cmd('speed', -1) },
        { label: 'Normal Speed', accelerator: '=', registerAccelerator: false, click: cmd('speed', 0) },
        { type: 'separator' },
        { label: 'Jump Forward 10s', accelerator: 'Right', registerAccelerator: false, click: cmd('seekBy', 10) },
        { label: 'Jump Backward 10s', accelerator: 'Left', registerAccelerator: false, click: cmd('seekBy', -10) },
        { label: 'Next Frame', accelerator: 'E', registerAccelerator: false, click: cmd('frame') },
        { label: 'Jump to Time...', accelerator: 'CmdOrCtrl+T', click: cmd('jump') },
        { type: 'separator' },
        { label: 'A-B Loop', accelerator: 'B', registerAccelerator: false, click: cmd('abLoop') },
        { label: 'Repeat Mode (Off / All / One)', accelerator: 'L', registerAccelerator: false, click: cmd('repeat') },
        { label: 'Shuffle', accelerator: 'R', registerAccelerator: false, click: cmd('shuffle') },
        { type: 'separator' },
        { label: 'Add Bookmark', accelerator: 'K', registerAccelerator: false, click: cmd('bookmark') },
        { label: 'Next Chapter / Bookmark', accelerator: 'Shift+N', registerAccelerator: false, click: cmd('chapter', 1) },
        { label: 'Previous Chapter / Bookmark', accelerator: 'Shift+P', registerAccelerator: false, click: cmd('chapter', -1) },
        { label: 'Bookmarks && Chapters...', accelerator: 'CmdOrCtrl+K', click: cmd('panel', 'marks') }
      ]
    },
    {
      label: '&Audio',
      submenu: [
        { label: 'Volume Up', accelerator: 'CmdOrCtrl+Up', click: cmd('volume', 0.05) },
        { label: 'Volume Down', accelerator: 'CmdOrCtrl+Down', click: cmd('volume', -0.05) },
        { label: 'Mute', accelerator: 'M', registerAccelerator: false, click: cmd('mute') },
        { label: 'Next Audio Track', accelerator: 'Shift+A', registerAccelerator: false, click: cmd('audioTrack') },
        { type: 'separator' },
        { label: 'Next Sound Mode', accelerator: 'Shift+M', registerAccelerator: false, click: cmd('soundMode') },
        { label: 'Audio Effects...', accelerator: 'CmdOrCtrl+Shift+E', click: cmd('panel', 'afx') },
        { label: 'Voice Tuner...', accelerator: 'CmdOrCtrl+Shift+V', click: cmd('panel', 'voice') },
        { type: 'separator' },
        { label: 'Equalizer...', accelerator: 'CmdOrCtrl+E', click: cmd('panel', 'eq') }
      ]
    },
    {
      label: '&Video',
      submenu: [
        { label: 'Fullscreen', accelerator: 'F', registerAccelerator: false, click: cmd('fullscreen') },
        { label: 'Aspect Ratio / Fit', accelerator: 'A', registerAccelerator: false, click: cmd('aspect') },
        { label: 'Zoom', accelerator: 'Z', registerAccelerator: false, click: cmd('zoom') },
        { label: 'Rotate 90°', accelerator: 'CmdOrCtrl+R', click: cmd('rotate') },
        { label: 'Adjustments & Effects...', accelerator: 'CmdOrCtrl+J', click: cmd('panel', 'fx') },
        { type: 'separator' },
        { label: 'Take Snapshot', accelerator: 'Shift+S', registerAccelerator: false, click: cmd('snapshot') },
        { label: 'Picture in Picture', accelerator: 'CmdOrCtrl+P', click: cmd('pip') },
        { label: 'Always on Top', type: 'checkbox', click: (item) => win.setAlwaysOnTop(item.checked) }
      ]
    },
    {
      label: 'Su&btitle',
      submenu: [
        { label: 'Add Subtitle File...', click: cmd('loadSubtitle') },
        { label: 'Next Subtitle Track', accelerator: 'V', registerAccelerator: false, click: cmd('subToggle') },
        { label: 'Audio && Subtitle Tracks...', accelerator: 'CmdOrCtrl+Shift+T', click: cmd('tracks') },
        { label: 'Delay -50 ms', accelerator: 'G', registerAccelerator: false, click: cmd('subDelay', -0.05) },
        { label: 'Delay +50 ms', accelerator: 'H', registerAccelerator: false, click: cmd('subDelay', 0.05) },
        { label: 'Bigger Text', click: cmd('subSize', 0.1) },
        { label: 'Smaller Text', click: cmd('subSize', -0.1) }
      ]
    },
    {
      label: '&View',
      submenu: [
        { label: 'Media Library', accelerator: 'CmdOrCtrl+B', click: cmd('library') },
        { label: 'Playlist', accelerator: 'CmdOrCtrl+L', click: cmd('panel', 'playlist') },
        { label: 'Media Information', accelerator: 'CmdOrCtrl+I', click: cmd('panel', 'info') },
        { label: 'Keyboard Shortcuts', accelerator: 'F1', click: cmd('panel', 'help') },
        { type: 'separator' },
        { role: 'toggleDevTools', accelerator: 'CmdOrCtrl+Shift+I' }
      ]
    },
    {
      label: '&Help',
      submenu: [
        { label: 'About NovaPlayer', click: () => dialog.showMessageBox(win, { type: 'info', title: 'About', message: 'NovaPlayer', detail: `A VLC-style media player.\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome}` }) }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 680,
    minWidth: 480,
    minHeight: 320,
    backgroundColor: '#000000',
    title: 'NovaPlayer',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadURL('nova://app/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const files = filesFromArgv(argv);
    if (files.length) send('media:add', { files, play: true });
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(() => {
    protocol.handle('nova', handleNova);
    // Lets network streams be used with Web Audio / snapshots (desktop app, user-chosen URLs only).
    session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
      const headers = details.responseHeaders || {};
      for (const k of Object.keys(headers)) if (k.toLowerCase() === 'access-control-allow-origin') delete headers[k];
      headers['Access-Control-Allow-Origin'] = ['*'];
      cb({ responseHeaders: headers });
    });
    buildMenu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

ipcMain.handle('ready', () => { const f = pendingFiles; pendingFiles = []; return f; });
ipcMain.handle('open-files', () => openFiles(false));
ipcMain.handle('open-folder', () => openFolder());
ipcMain.handle('expand-paths', (_e, paths) => {
  let out = [];
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (st.isDirectory()) out = out.concat(listMedia(p));
      else if (ext(p) === 'm3u') out = out.concat(readM3u(p));
      else if (isMedia(p) || SUB_EXT.has(ext(p))) out.push(p);
    } catch { /* ignore */ }
  }
  return out;
});
// Sidecar subtitles: "Movie.srt", "Movie.en.srt", "Movie.English.srt", Subs/Movie*.srt, Subs/Movie/*.srt, Subs/English.srt
function findSidecarSubtitles(mediaPath) {
  const dir = path.dirname(mediaPath);
  const base = path.basename(mediaPath, path.extname(mediaPath)).toLowerCase();
  const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  const subsIn = (d) => list(d).filter((e) => e.isFile() && SUB_EXT.has(ext(e.name))).map((e) => path.join(d, e.name));
  const matches = (p) => { const n = path.basename(p).toLowerCase(); return n.startsWith(base + '.') || n.startsWith(base + '_') || n.startsWith(base + ' '); };
  const english = (p) => /(^|[._\s-])(en|eng|english)([._\s-]|$)/i.test(path.basename(p, path.extname(p)));
  const rank = (p) => {
    const n = path.basename(p).toLowerCase();
    if (/forced/.test(n)) return 4;
    if (n === base + '.srt' || n === base + '.vtt') return 0;
    return english(p) ? 1 : 2;
  };

  let found = subsIn(dir).filter(matches);
  for (const e of list(dir)) {
    if (!e.isDirectory() || !/^(subs?|subtitles?)$/i.test(e.name)) continue;
    const sd = path.join(dir, e.name);
    const inSubs = subsIn(sd);
    found = found.concat(inSubs.filter(matches), subsIn(path.join(sd, path.basename(mediaPath, path.extname(mediaPath)))));
    if (!found.length) found = inSubs.filter(english);
  }
  found.sort((a, b) => rank(a) - rank(b));
  return [...new Set(found)];
}

// Handles UTF-8, UTF-16 (BOM) and legacy Windows-1252 subtitle files.
function readSubtitleText(p) {
  const buf = fs.readFileSync(p);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le', 2);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  const utf8 = buf.toString('utf8');
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : utf8;
}

let probeRequest = 0;
ipcMain.handle('probe-media', async (_e, mediaPath) => {
  const id = ++probeRequest;
  const sidecars = findSidecarSubtitles(mediaPath).map((p) => ({ path: p, text: readSubtitleText(p) }));
  let embedded = null;
  try {
    embedded = await probeMedia(mediaPath, () => id !== probeRequest);
  } catch (err) {
    console.warn('Media probe failed', mediaPath, err);
  }
  return { sidecars, subtitles: [], unsupported: [], chapters: [], audioTracks: 0, ...(embedded || {}) };
});

// ---------- media library ----------
const libraryFile = () => path.join(app.getPath('userData'), 'library.json');
const thumbDir = () => path.join(app.getPath('userData'), 'thumbs');
function readLibrary() {
  try { return JSON.parse(fs.readFileSync(libraryFile(), 'utf8')); } catch { return { folders: [] }; }
}
function writeLibrary(lib) { fs.writeFileSync(libraryFile(), JSON.stringify(lib, null, 1)); }
function thumbName(p) {
  try {
    const st = fs.statSync(p);
    return crypto.createHash('sha1').update(`${p}|${st.size}|${st.mtimeMs}`).digest('hex') + '.jpg';
  } catch { return null; }
}
function thumbUrl(p) {
  const name = thumbName(p);
  return name && fs.existsSync(path.join(thumbDir(), name)) ? 'nova://thumb/' + name : null;
}
ipcMain.handle('library-get', () => readLibrary());
ipcMain.handle('library-add-folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add Folder to Library', properties: ['openDirectory', 'multiSelections'] });
  const lib = readLibrary();
  if (!r.canceled) for (const f of r.filePaths) if (!lib.folders.includes(f)) lib.folders.push(f);
  writeLibrary(lib);
  return lib;
});
ipcMain.handle('library-remove-folder', (_e, folder) => {
  const lib = readLibrary();
  lib.folders = lib.folders.filter((f) => f !== folder);
  writeLibrary(lib);
  return lib;
});
ipcMain.handle('library-scan', () => {
  const items = [];
  for (const folder of readLibrary().folders) {
    for (const p of listMedia(folder, true, 0, 8)) {
      try {
        const st = fs.statSync(p);
        items.push({ path: p, folder, size: st.size, mtime: st.mtimeMs, thumb: thumbUrl(p) });
      } catch { /* vanished */ }
    }
  }
  return items;
});
ipcMain.handle('thumb-get', (_e, paths) => Object.fromEntries(paths.map((p) => [p, thumbUrl(p)])));
ipcMain.handle('thumb-save', (_e, { path: p, dataUrl }) => {
  const name = thumbName(p);
  if (!name || !/^data:image\/jpeg;base64,/.test(dataUrl)) return null;
  fs.mkdirSync(thumbDir(), { recursive: true });
  fs.writeFileSync(path.join(thumbDir(), name), Buffer.from(dataUrl.split(',')[1], 'base64'));
  return 'nova://thumb/' + name;
});
ipcMain.handle('pick-subtitle', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open Subtitle', properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt'] }] });
  if (r.canceled || !r.filePaths.length) return null;
  return { path: r.filePaths[0], text: readSubtitleText(r.filePaths[0]) };
});
ipcMain.handle('read-text', (_e, p) => readSubtitleText(p));
ipcMain.handle('save-snapshot', async (_e, { dataUrl, name }) => {
  const dir = path.join(app.getPath('pictures'), 'NovaPlayer');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return file;
});
ipcMain.handle('save-voice', async (_e, { name, wav }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save tuned voice as a new file',
    defaultPath: path.basename(name) + '.wav',
    filters: [{ name: 'WAV audio', extensions: ['wav'] }]
  });
  if (r.canceled || !r.filePath) return null;
  const file = ext(r.filePath) === 'wav' ? r.filePath : r.filePath + '.wav';
  try {
    await fs.promises.writeFile(file, Buffer.from(wav), { flag: 'wx' });
  } catch (err) {
    if (err.code === 'EEXIST') return { error: 'File already exists. Choose a new name to keep both recordings.' };
    throw err;
  }
  return { file };
});
ipcMain.handle('save-playlist', async (_e, items) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save Playlist', defaultPath: 'playlist.m3u', filters: [{ name: 'M3U Playlist', extensions: ['m3u'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, '#EXTM3U\n' + items.map((i) => `#EXTINF:-1,${i.title}\n${i.src}`).join('\n') + '\n');
  return r.filePath;
});
ipcMain.handle('set-title', (_e, t) => { if (win) win.setTitle(t); });
ipcMain.handle('fullscreen', (_e, on) => { if (win) win.setFullScreen(typeof on === 'boolean' ? on : !win.isFullScreen()); return win.isFullScreen(); });
ipcMain.handle('show-in-folder', (_e, p) => shell.showItemInFolder(p));
