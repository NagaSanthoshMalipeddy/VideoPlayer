// Smoke test: `npx electron test/smoke.js <video> <audio>`
// Boots the real app, drives it through its renderer API and prints a JSON report + screenshots.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const [videoFile, audioFile] = process.argv.slice(2);
process.argv = process.argv.slice(0, 2);
app.setPath('userData', path.join(require('os').tmpdir(), 'nova-smoke-profile'));
require('../src/main.js');

const outDir = path.join(require('os').tmpdir(), 'nova-smoke');
fs.mkdirSync(outDir, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code, true);
    const state = () => js('window.__nova.state');
    const shot = async (name) => { win.webContents.invalidate(); await wait(250); fs.writeFileSync(path.join(outDir, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    try {
      await wait(800);
      await shot('01-welcome');
      await js(`window.__nova.addPaths(${JSON.stringify([videoFile, audioFile])}, true)`);
      await wait(3500);
      report.afterLoad = await state();
      await shot('02-playing');

      const key = async (keyCode, modifiers = []) => {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
        if (keyCode.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
        await wait(400);
      };
      win.focus();
      report.keys = {};
      await key('Space'); report.keys.spacePaused = (await state()).paused;
      await key('Space'); report.keys.spaceResumed = !(await state()).paused;
      const kt = (await state()).time; await key('Right'); report.keys.rightSeek = +((await state()).time - kt).toFixed(1);
      await key('m'); report.keys.mutedLabel = await js(`document.querySelector('#vol-label').textContent`);
      await key('m');
      await key(']'); report.keys.fasterRate = (await state()).rate; await key('=');
      await key('Up'); report.keys.volUp = (await state()).volume; await key('Down');

      const t0 = (await state()).time;
      await js(`window.__nova.commands.seekBy(20)`);
      await wait(1200);
      report.seek = { before: t0, after: (await state()).time };

      await js(`window.__nova.commands.speed(1); window.__nova.commands.speed(1)`);
      report.speed = (await state()).rate;
      await js(`window.__nova.commands.speed(0)`);

      await js(`window.__nova.commands.abLoop()`); await wait(1500); await js(`window.__nova.commands.abLoop()`);
      report.abLoopSamples = [];
      for (let i = 0; i < 6; i++) { await wait(500); report.abLoopSamples.push(+(await state()).time.toFixed(2)); }
      await js(`window.__nova.commands.abLoop()`);

      await js(`window.__nova.commands.volume(0.5)`);
      report.volume = (await state()).volume;
      await js(`window.__nova.commands.volume(-0.5)`);

      await js(`window.__nova.commands.panel('playlist')`);
      await js(`window.__nova.commands.panel('eq')`);
      await wait(400);
      await js(`(() => { const s = document.querySelector('#modal-body select'); s.value = 'Rock'; s.onchange(); })()`);
      report.eqOn = (await state()).eq;
      await wait(500);
      await shot('03-equalizer');
      await js(`document.querySelector('#modal-close').click()`);

      const pics = path.join(app.getPath('pictures'), 'NovaPlayer');
      const before = fs.existsSync(pics) ? fs.readdirSync(pics) : [];
      await js(`window.__nova.commands.snapshot()`);
      await wait(1500);
      const after = fs.existsSync(pics) ? fs.readdirSync(pics) : [];
      const created = after.filter((f) => !before.includes(f));
      report.snapshot = created;
      for (const f of created) { fs.copyFileSync(path.join(pics, f), path.join(outDir, '04-snapshot.png')); fs.unlinkSync(path.join(pics, f)); }
      if (fs.existsSync(pics) && !fs.readdirSync(pics).length) fs.rmdirSync(pics);

      await js(`window.__nova.commands.panel('info')`);
      await wait(300);
      await shot('05-info');
      await js(`document.querySelector('#modal-close').click()`);

      await js(`window.__nova.commands.next()`);
      await wait(3000);
      report.audio = await state();
      report.audio.modalHidden = await js(`document.querySelector('#modal').classList.contains('hidden')`);
      report.audio.artShown = await js(`!document.querySelector('#audio-art').classList.contains('hidden')`);
      await shot('06-audio');

      await js(`window.__nova.commands.fullscreen()`);
      await wait(1200);
      report.fullscreen = win.isFullScreen();
      await shot('07-fullscreen');
      await js(`window.__nova.commands.fullscreen()`);
      await wait(800);
    } catch (e) {
      report.error = String((e && e.stack) || e);
    }
    console.log('SMOKE_REPORT ' + JSON.stringify(report, null, 1));
    console.log('SCREENSHOTS ' + outDir);
    app.exit(0);
  });
});
