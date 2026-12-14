// Match each new grain to the previous tail to avoid clicks or cancelling voiced sounds.
function align(input, output, start, target, radius, overlap, ratio, last) {
  let best = target, score = -Infinity;
  function search(from, to, step) {
    for (let pos = from; pos <= to; pos += step) {
      let dot = 0, energy = 0;
      for (let i = 0; i < overlap; i += 6) {
        const sample = input[pos + Math.round(i * ratio)];
        dot += sample * output[start + i];
        energy += sample * sample;
      }
      const similarity = dot / Math.sqrt(energy + 1e-9);
      if (similarity > score || (similarity === score && Math.abs(pos - target) < Math.abs(best - target))) {
        score = similarity;
        best = pos;
      }
    }
  }
  const low = Math.max(0, target - radius);
  // The whole grain, not just its overlap, must fit before the end of the clip.
  const high = Math.min(last, target + radius);
  search(low, high, 6);
  search(Math.max(low, best - 5), Math.min(high, best + 5), 1);
  return best;
}

function shiftPitch(input, rate, semitones) {
  if (!semitones) return input;
  const ratio = 2 ** (semitones / 12);
  const output = new Float32Array(input.length);
  const overlap = Math.round(rate * 0.012);
  const hop = Math.round(rate * 0.020);
  const radius = Math.round(rate * 0.008);
  // Resample within each grain, but anchor the grains to the original timeline.
  for (let start = 0; start < output.length; start += hop) {
    const length = Math.min(hop + overlap, output.length - start);
    const last = Math.max(0, input.length - 1 - Math.ceil((length - 1) * ratio));
    const target = Math.min(last, Math.max(0, start + Math.round((1 - ratio) * length / 2)));
    const pos = start ? align(input, output, start, target, radius, Math.min(overlap, length), ratio, last) : 0;
    for (let i = 0; i < length; i++) {
      const x = Math.min(input.length - 1, pos + i * ratio);
      const j = Math.floor(x);
      const sample = input[j] + ((input[j + 1] ?? input[j]) - input[j]) * (x - j);
      const mix = start ? Math.min(1, i / overlap) : 1;
      output[start + i] += (sample - output[start + i]) * mix;
    }
  }
  return output;
}

function render({ samples, rate, pitch, robot, echo }) {
  const voice = shiftPitch(samples, rate, pitch);
  const wav = new ArrayBuffer(44 + voice.length * 2);
  const view = new DataView(wav);
  const text = (offset, s) => new Uint8Array(wav, offset, s.length).set(new TextEncoder().encode(s));
  text(0, 'RIFF');
  view.setUint32(4, wav.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, wav.byteLength - 44, true);

  const delay = Math.round(rate * 0.175);
  const wet = echo / 100;
  for (let i = 0; i < voice.length; i++) {
    if (robot) voice[i] *= 1 - robot / 100 + robot / 100 * Math.sin(2 * Math.PI * 68 * i / rate);
    let sample = voice[i];
    if (wet && i >= delay) sample += wet * voice[i - delay];
    if (wet && i >= 2 * delay) sample += wet * 0.5 * voice[i - 2 * delay];
    sample /= 1 + 1.5 * wet;
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  }
  return wav;
}

self.onmessage = ({ data }) => {
  const wav = render(data);
  self.postMessage(wav, [wav]);
};
