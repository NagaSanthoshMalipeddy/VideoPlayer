window.buildVoiceTuner = (body, { el, baseName, toSrc, waitEvent, currentFile, volume }) => {
  const presets = {
    Original: { pitch: 0, robot: 0, echo: 0 },
    Chipmunk: { pitch: 8, robot: 0, echo: 0 },
    Giant: { pitch: -8, robot: 0, echo: 15 },
    Robot: { pitch: 0, robot: 85, echo: 0 },
    Alien: { pitch: 5, robot: 60, echo: 30 },
    Echo: { pitch: 0, robot: 0, echo: 55 }
  };
  const rate = 44100;
  const effects = { ...presets.Chipmunk };
  const accept = '.wav,.mp3,.m4a,.aac,.flac,.ogg,.oga,.opus,.webm';
  const supported = (path) => path && accept.split(',').some((ext) => path.toLowerCase().endsWith(ext));
  const picker = el('input', { type: 'file', accept, hidden: true });
  const choose = el('button', { className: 'btn', textContent: 'Choose voiceover', onclick: () => picker.click() });
  const fileName = el('span', { className: 'voice-name', textContent: 'or drop an audio file here' });
  const modes = el('div', { className: 'voice-modes' });
  const sliders = el('div', { className: 'fx' });
  const preview = el('audio', { id: 'voice-preview', controls: true, volume });
  const status = el('span', { className: 'muted', role: 'status' });
  const save = el('button', { id: 'voice-save', className: 'btn primary', textContent: 'Save WAV...', disabled: true });
  const folder = el('button', { className: 'btn', textContent: 'Show in folder', hidden: true });
  let samples, worker, timer, wav, url, loading;
  let preset, resume = false, position = 0;

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('voice-error', error);
    folder.hidden = true;
  }

  function clearPreview() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    preview.pause();
    preview.removeAttribute('src');
    preview.load();
    if (url) URL.revokeObjectURL(url);
    url = wav = null;
    save.disabled = true;
  }

  function render() {
    if (!samples) return;
    if (url) {
      resume = !preview.paused;
      position = preview.ended ? 0 : preview.currentTime;
    }
    clearPreview();
    message('Tuning voice...');
    timer = setTimeout(() => {
      worker = new Worker('voice-worker.js');
      worker.onerror = () => message('Could not tune this recording. Try a shorter clip.', true);
      worker.onmessage = ({ data }) => {
        worker.terminate();
        worker = null;
        wav = data;
        url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
        preview.src = url;
        preview.currentTime = position;
        if (resume) preview.play().catch((err) => {
          if (err.name !== 'AbortError') message('Press Play to start the preview.', true);
        });
        save.disabled = false;
        message(`${preset} · Mono WAV · 44.1 kHz`);
      };
      worker.postMessage({ samples, rate, ...effects });
    }, 120);
  }

  async function load(path) {
    if (!supported(path)) {
      message('Choose a supported audio file, such as WAV or MP3.', true);
      return;
    }
    loading?.abort();
    loading = new AbortController();
    const { signal } = loading;
    samples = null;
    clearPreview();
    resume = false;
    position = 0;
    fileName.textContent = fileName.title = baseName(path);
    message('Reading voiceover...');
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.src = toSrc(path);
    try {
      const ready = await waitEvent(probe, 'loadedmetadata', 10000);
      if (signal.aborted) return;
      if (!ready) return message('Cannot read this recording. Try WAV or MP3.', true);
      if (probe.duration > 300) return message('Choose a recording up to 5 minutes long.', true);
      const response = await fetch(probe.src, { signal });
      if (!response.ok) return message('Could not open the audio file.', true);
      if (Number(response.headers.get('content-length')) > 64 * 1024 * 1024) {
        return message('Choose a file up to 64 MB.', true);
      }
      const decoder = new OfflineAudioContext(1, 1, rate);
      const audio = await decoder.decodeAudioData(await response.arrayBuffer());
      if (signal.aborted) return;
      if (audio.duration > 300) return message('Choose a recording up to 5 minutes long.', true);
      samples = new Float32Array(audio.length);
      for (let ch = 0; ch < audio.numberOfChannels; ch++) {
        const data = audio.getChannelData(ch);
        for (let i = 0; i < samples.length; i++) samples[i] += data[i] / audio.numberOfChannels;
      }
      render();
    } catch (err) {
      if (!signal.aborted) {
        console.warn('Voiceover decode failed', err);
        message('Cannot decode this recording. Try WAV or MP3.', true);
      }
    } finally {
      probe.removeAttribute('src');
      probe.load();
    }
  }

  function update() {
    preset = Object.keys(presets).find((name) => Object.keys(effects).every((k) => presets[name][k] === effects[k])) || 'Custom';
    for (const button of modes.children) button.ariaPressed = String(button.textContent === preset);
    for (const input of sliders.querySelectorAll('input')) {
      const value = effects[input.name];
      input.value = value;
      input.style.setProperty('--p', 100 * (value - input.min) / (input.max - input.min) + '%');
      input.nextSibling.textContent = input.name === 'pitch' ? `${value > 0 ? '+' : ''}${value} st` : value + '%';
    }
    render();
  }
  for (const [name, values] of Object.entries(presets)) {
    modes.append(el('button', { className: 'btn', textContent: name, onclick: () => { Object.assign(effects, values); update(); } }));
  }
  function slider(name, label, min, max) {
    const input = el('input', { type: 'range', name, id: 'voice-' + name, min, max });
    input.oninput = () => { effects[name] = Number(input.value); update(); };
    sliders.append(el('label', { htmlFor: input.id, textContent: label }), input, el('span', { className: 'v' }));
  }
  slider('pitch', 'Pitch (semitones)', -12, 12);
  slider('robot', 'Robot', 0, 100);
  slider('echo', 'Echo', 0, 75);

  picker.onchange = () => {
    if (picker.files.length) load(nova.pathForFile(picker.files[0]));
    picker.value = '';
  };
  preview.onplay = () => document.querySelector('#video').pause();
  save.onclick = async () => {
    preview.pause();
    save.disabled = true;
    const name = fileName.textContent.replace(/\.[^.]+$/, '') + '-' + preset.toLowerCase();
    const recording = wav;
    try {
      const result = await nova.saveVoice(name, recording);
      if (!result || recording !== wav) return;
      if (result.error) return message(result.error, true);
      message('Saved ' + baseName(result.file));
      folder.hidden = false;
      folder.onclick = () => nova.showInFolder(result.file);
    } catch (err) {
      console.warn('Voiceover save failed', err);
      message('Could not save the WAV. Check the folder and available space.', true);
    } finally {
      if (recording === wav) save.disabled = false;
    }
  };

  body.append(el('div', { className: 'voice-tuner' }, [
    el('div', { className: 'voice-file' }, [picker, choose, fileName]),
    el('small', { className: 'muted', textContent: 'Local audio only · Up to 5 minutes / 64 MB · Original file stays unchanged' }),
    el('h3', { textContent: 'Pick a voice' }), modes,
    el('h3', { textContent: 'Fine-tune' }), sliders,
    el('h3', { textContent: 'Preview' }), preview,
    el('div', { className: 'row' }, [status, folder, save])
  ]));
  update();
  if (supported(currentFile)) load(currentFile);
  return {
    drop: load,
    dispose() { loading?.abort(); clearPreview(); samples = null; }
  };
};
