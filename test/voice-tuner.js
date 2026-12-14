// npx electron test/voice-tuner.js
const { app, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');

const dir = fs.mkdtempSync(path.join(tmpdir(), 'nova-voice-'));
const input = path.join(dir, 'voice sample.wav');
const output = path.join(dir, 'result.wav');
app.setPath('userData', dir);
require('../src/main.js');

const rate = 44100;
const tone = Buffer.alloc(44 + 4 * rate);
tone.write('RIFF');
tone.writeUInt32LE(tone.length - 8, 4);
tone.write('WAVEfmt ', 8);
tone.writeUInt32LE(16, 16);
tone.writeUInt16LE(1, 20);
tone.writeUInt16LE(1, 22);
tone.writeUInt32LE(rate, 24);
tone.writeUInt32LE(rate * 2, 28);
tone.writeUInt16LE(2, 32);
tone.writeUInt16LE(16, 34);
tone.write('data', 36);
tone.writeUInt32LE(tone.length - 44, 40);
for (let i = 0; i < rate * 2; i++) tone.writeInt16LE(Math.round(14000 * Math.sin(2 * Math.PI * 220 * i / rate)), 44 + i * 2);
fs.writeFileSync(input, tone);

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    let exitCode = 0;
    const js = (code) => win.webContents.executeJavaScript(code, true);
    const until = async (condition) => {
      for (let i = 0; i < 160; i++) {
        if (await js(condition)) return;
        await wait(50);
      }
      assert.fail(`Timed out: ${condition} - ${await js('document.querySelector("#modal-body").innerText')}`);
    };
    try {
      await js(`document.querySelector('#w-voice').click()`);
      assert.equal(await js(`document.querySelector('#voice-save').disabled`), true);
      await js(`document.querySelector('#modal-close').click()`);
      await js(`window.__nova.addPaths([${JSON.stringify(input)}], true)`);
      await js(`window.__nova.commands.panel('voice')`);
      assert.equal(await js('window.__nova.state.paused'), true);
      await js(`window.preview = document.querySelector('#voice-preview'); window.save = document.querySelector('#voice-save')`);
      await until('!save.disabled && preview.readyState >= 1');
      assert.equal(await js('preview.duration'), 2);
      await js('preview.play()');
      await until('preview.currentTime > 0');
      dialog.showSaveDialog = async () => ({ filePath: input });
      await js('save.click()');
      await until(`document.querySelector('[role=status]').textContent.includes('already exists')`);
      assert.ok(fs.readFileSync(input).equals(tone));
      dialog.showSaveDialog = async () => ({ filePath: output });
      await js('save.click()');
      await until(`document.querySelector('[role=status]').textContent.includes('Saved result.wav')`);
      const wav = fs.readFileSync(output);
      assert.equal(wav.length, tone.length);
      assert.equal(wav.readUInt32LE(24), rate);
      assert.equal(wav.readUInt32LE(40), wav.length - 44);
      let crossings = 0;
      for (let i = 46; i < wav.length; i += 2) {
        if (wav.readInt16LE(i - 2) <= 0 && wav.readInt16LE(i) > 0) crossings++;
      }
      assert.ok(Math.abs(crossings / 2 - 349.23) < 3, `Chipmunk: ${crossings / 2} Hz`);
      const bytes = await js(`fetch(preview.src).then(r => r.arrayBuffer()).then(b => new Uint8Array(b))`);
      assert.ok(Buffer.from(bytes).equals(wav));
      for (const name of ['Original', 'Giant', 'Robot', 'Alien', 'Echo']) {
        await js(`[...document.querySelectorAll('.voice-modes button')].find(b => b.textContent === '${name}').click()`);
        await until('!save.disabled && preview.readyState >= 1');
        assert.equal(await js('preview.duration'), 2);
        const audio = await js(`fetch(preview.src).then(r => r.arrayBuffer()).then(b => new Uint8Array(b))`);
        assert.equal(Buffer.from(audio).equals(tone), name === 'Original', name);
      }
      await js(`document.querySelector('#voice-pitch').value = -4; document.querySelector('#voice-pitch').oninput()`);
      await until(`!save.disabled && document.querySelector('[role=status]').textContent.includes('Custom')`);
      await js(`window.__nova.commands.panel('eq')`);
      assert.equal(await js(`preview.paused && !preview.hasAttribute('src') && !!document.querySelector('#modal-body select')`), true);
      console.log(`PASS: 220 Hz -> ${crossings / 2} Hz, 2 s, exact preview/export, all presets, custom pitch, overwrite protection and cleanup`);
    } catch (err) {
      console.error(err);
      exitCode = 1;
    }
    for (const file of [input, output]) fs.rmSync(file, { force: true });
    app.exit(exitCode);
  });
});
