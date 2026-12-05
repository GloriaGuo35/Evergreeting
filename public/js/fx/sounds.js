// Small synthesized sounds (no audio files). Finger taps are silent on purpose.

const MUTE_KEY = 'santa-studio-muted';
let audio;

function context() {
  if (!audio) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    audio = new AudioContext();
  }
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  return audio;
}

export const sound = {
  get muted() { return localStorage.getItem(MUTE_KEY) === '1'; },
  set muted(value) { try { localStorage.setItem(MUTE_KEY, value ? '1' : '0'); } catch { /* ignore */ } },
  /** Call from a click/tap so browsers allow sound later. */
  unlock() { context(); },
};

function tone(freq, { at = 0, length = 0.4, type = 'sine', volume = 0.12, slideTo } = {}) {
  const ctx = context();
  if (!ctx || sound.muted) return;
  const start = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + length + 0.05);
}

function noise({ length = 0.3, volume = 0.1, from = 1200, to = 300, at = 0 } = {}) {
  const ctx = context();
  if (!ctx || sound.muted) return;
  const start = ctx.currentTime + at;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(start);
}

const MUSIC_KEY = 'evergreetings-music-muted';
const CHRISTMAS_MELODY = [
  [[76, 1], [76, 1], [76, 2]],
  [[76, 1], [76, 1], [76, 2]],
  [[76, 1], [79, 1], [72, 1], [74, 1]],
  [[76, 4]],
  [[77, 1], [77, 1], [77, 1], [77, 1]],
  [[77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5]],
  [[76, 1], [74, 1], [74, 1], [76, 1]],
  [[74, 2], [79, 2]],
  [[76, 1], [76, 1], [76, 2]],
  [[76, 1], [76, 1], [76, 2]],
  [[76, 1], [79, 1], [72, 1], [74, 1]],
  [[76, 4]],
  [[77, 1], [77, 1], [77, 1], [77, 1]],
  [[77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5]],
  [[79, 1], [79, 1], [77, 1], [74, 1]],
  [[72, 4]],
];

function musicNote(ctx, note, start, length, volume) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = 440 * 2 ** ((note - 69) / 12);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

async function renderChristmasMusic() {
  const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const beat = 0.48;
  const ctx = new OfflineContext(1, Math.ceil(64 * beat * 22050), 22050);
  const chords = { C: [48, 52, 55], F: [45, 53, 57], G: [43, 50, 55] };
  const harmony = ['C', 'C', 'C', 'C', 'F', 'C', 'G', 'G', 'C', 'C', 'C', 'C', 'F', 'C', 'G', 'C'];
  CHRISTMAS_MELODY.forEach((bar, index) => {
    let at = index * 4 * beat + 0.04;
    for (const [note, beats] of bar) {
      const length = Math.min(1.6, beats * beat + 0.25);
      musicNote(ctx, note, at, length, 0.15);
      musicNote(ctx, note + 12, at, length * 0.6, 0.025);
      at += beats * beat;
    }
    const chord = chords[harmony[index]];
    for (let pulse = 0; pulse < 4; pulse++) {
      const start = (index * 4 + pulse) * beat + 0.04;
      musicNote(ctx, chord[pulse % 2 ? 2 : 0], start, 0.65, 0.065);
      if (pulse % 2) chord.forEach(note => musicNote(ctx, note + 12, start, 0.5, 0.022));
    }
  });
  const buffer = await ctx.startRendering();
  const samples = buffer.getChannelData(0);
  const fade = Math.floor(buffer.sampleRate * 0.08);
  for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= i / fade;
  return buffer;
}

export function installMusic(button) {
  let muted = false;
  try { muted = localStorage.getItem(MUSIC_KEY) === '1'; } catch { /* storage may be unavailable */ }
  let ctx, buffer, rendering, source, output;
  let offset = 0, startedAt = 0, leaving = false, unavailable = false;

  function update() {
    const playing = Boolean(source && ctx?.state === 'running');
    button.querySelector('span').textContent = unavailable ? 'Music unavailable' : muted ? 'Music off' : playing ? 'Music on' : 'Play music';
    button.setAttribute('aria-pressed', String(playing));
    button.disabled = unavailable;
    button.title = unavailable ? 'This browser could not play the music.' : muted ? 'Play Christmas music' : playing ? 'Mute Christmas music · Jingle Bells' : 'Christmas music starts after your first tap or key press.';
  }

  function pause() {
    if (source) {
      offset = (offset + ctx.currentTime - startedAt) % buffer.duration;
      source.stop();
      source.disconnect();
      output.disconnect();
      source = null;
    }
    update();
  }

  async function play() {
    if (muted || document.hidden || leaving || unavailable) return;
    try {
      if (!ctx) {
        ctx = context();
        if (!ctx) throw new Error('Audio is unavailable');
        ctx.addEventListener('statechange', () => {
          if (ctx.state === 'running') void play(); else pause();
        });
      } else if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => update());
      }
      rendering ??= renderChristmasMusic();
      buffer = await rendering;
      if (source || muted || document.hidden || leaving || ctx.state !== 'running') { update(); return; }
      output = ctx.createGain();
      output.gain.setValueAtTime(0, ctx.currentTime);
      output.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 0.2);
      output.connect(ctx.destination);
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(output);
      startedAt = ctx.currentTime;
      source.start(0, offset);
      update();
    } catch {
      unavailable = true;
      pause();
    }
  }

  button.addEventListener('click', () => {
    muted = Boolean(source && ctx?.state === 'running');
    try { localStorage.setItem(MUSIC_KEY, muted ? '1' : '0'); } catch { /* keep the choice for this page */ }
    if (muted) pause(); else void play();
    update();
  });
  const unlock = event => {
    if (button.contains(event.target) || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!source) void play();
  };
  document.addEventListener('click', unlock);
  document.addEventListener('keydown', unlock);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else void play(); });
  window.addEventListener('pagehide', () => { leaving = true; pause(); });
  window.addEventListener('pageshow', () => { leaving = false; void play(); });
  update();
  void play();
}

export const sfx = {
  chime() { [1046, 1318, 1568].forEach((f, i) => tone(f, { at: i * 0.08, length: 0.9, type: 'triangle', volume: 0.07 })); },
  clink() { tone(2093, { length: 0.35, volume: 0.06 }); tone(2637, { at: 0.06, length: 0.4, volume: 0.05 }); },
  whoosh() { noise({ length: 0.6, volume: 0.12, from: 400, to: 2400 }); },
  shimmer() { for (let i = 0; i < 8; i++) tone(1500 + Math.random() * 1500, { at: i * 0.05, length: 0.3, volume: 0.03 }); },
  tick() { tone(880, { length: 0.08, type: 'square', volume: 0.03 }); },
  shutter() { noise({ length: 0.12, volume: 0.25, from: 3000, to: 800 }); noise({ at: 0.09, length: 0.1, volume: 0.18, from: 2000, to: 600 }); },
};
