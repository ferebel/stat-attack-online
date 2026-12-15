// Sound effects made on the fly with Web Audio, the family's meme clips (assets/sounds,
// listed in clips.js) and a robot voice (the device's own text-to-speech) for a few shouted lines.

import { getLang, t } from './i18n.js';
import { CLIPS } from './clips.js';

let ctx = null;
let master = null;
let noiseBuf = null;
let muted = localStorage.getItem('sa-muted') === '1';

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  localStorage.setItem('sa-muted', m ? '1' : '0');
  if (m) try { window.speechSynthesis?.cancel(); } catch { /* no voice */ }
}

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended' && !ctx.startRendering) ctx.resume();
  return ctx;
}

// For tests: play the sounds into an OfflineAudioContext instead of the speakers.
export function _setContext(c) { ctx = c; master = null; noiseBuf = null; muted = false; clipBufs.clear(); }

// Everything goes through one gentle limiter so stacked sounds never get too loud.
function out() {
  const a = ac();
  if (!a) return null;
  if (!master || master.context !== a) {
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    master = a.createGain();
    master.gain.value = 0.9;
    master.connect(comp).connect(a.destination);
  }
  return master;
}

// Unlock the audio on the first tap (browsers need one), and start loading the voices and clips.
export function unlock() {
  if (!muted) ac();
  loadVoices();
  loadClips();
}

// ---------- the meme clips ----------

const clipBufs = new Map(); // key -> AudioBuffer, or a Promise while loading
export function loadClips() {
  const a = ac();
  if (!a) return Promise.resolve();
  return Promise.all(Object.entries(CLIPS).map(([key, c]) => {
    if (clipBufs.has(key)) return clipBufs.get(key);
    const p = fetch(c.file).then((r) => r.arrayBuffer())
      .then((data) => new Promise((ok, fail) => a.decodeAudioData(data, ok, fail)))
      .then((buf) => { clipBufs.set(key, buf); return buf; })
      .catch(() => { clipBufs.delete(key); return null; });
    clipBufs.set(key, p);
    return p;
  }));
}
// Play a clip; false if it has not loaded yet (the caller plays something else).
function playClip(key) {
  const a = ac();
  const dest = out();
  const buf = clipBufs.get(key);
  if (!a || !dest || muted || !(buf instanceof AudioBuffer)) { loadClips(); return false; }
  const src = a.createBufferSource();
  src.buffer = buf;
  const g = a.createGain();
  g.gain.value = 0.6; // voices sound louder than the made-up sounds at the same level
  src.connect(g).connect(dest);
  src.start(a.currentTime + 0.01);
  return true;
}

// a value that changes over time: a number, or [[seconds, value], ...]
function automate(param, path, t0) {
  const p = Array.isArray(path) ? path : [[0, path]];
  param.setValueAtTime(p[0][1], t0);
  for (const [t, v] of p.slice(1)) param.exponentialRampToValueAtTime(Math.max(v, 0.0001), t0 + t);
}

function envelope(a, t0, dur, vol, attack, release) {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.setValueAtTime(vol, t0 + Math.max(attack, dur - release));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  return g;
}

function lfo(a, t0, dur, hz, depth, target, decay = false) {
  const l = a.createOscillator();
  const lg = a.createGain();
  l.frequency.value = hz;
  lg.gain.setValueAtTime(depth, t0);
  if (decay) lg.gain.exponentialRampToValueAtTime(1, t0 + dur);
  l.connect(lg).connect(target);
  l.start(t0);
  l.stop(t0 + dur + 0.1);
}

// One synth note. f and lp can glide; vib is vibrato in cents, trem is a volume wobble (0-1).
function note({ at = 0, dur, type = 'sawtooth', f, vol = 0.1, lp = null, q = 1, detune = 0,
  vib = 0, vibHz = 6, vibDecay = false, trem = 0, tremHz = 8, attack = 0.015, release = 0.06 }) {
  const a = ac();
  const dest = out();
  if (!a || !dest || muted) return;
  const t0 = a.currentTime + 0.01 + at;
  const o = a.createOscillator();
  o.type = type;
  o.detune.value = detune;
  automate(o.frequency, f, t0);
  let node = o;
  if (lp) {
    const fl = a.createBiquadFilter();
    fl.type = 'lowpass';
    fl.Q.value = q;
    automate(fl.frequency, lp, t0);
    node = node.connect(fl);
  }
  const g = envelope(a, t0, dur, vol, attack, release);
  node = node.connect(g);
  if (trem) {
    const tg = a.createGain();
    tg.gain.value = 1 - trem;
    lfo(a, t0, dur, tremHz, trem, tg.gain);
    node = node.connect(tg);
  }
  if (vib) lfo(a, t0, dur, vibHz, vib, o.detune, vibDecay);
  node.connect(dest);
  o.start(t0);
  o.stop(t0 + dur + 0.1);
}

// Filtered noise: hisses, claps, crowds and scratches.
function hiss({ at = 0, dur, vol = 0.1, type = 'bandpass', f = 1000, q = 1, attack = 0.01, release = 0.1, trem = 0, tremHz = 8 }) {
  const a = ac();
  const dest = out();
  if (!a || !dest || muted) return;
  if (!noiseBuf || noiseBuf.sampleRate !== a.sampleRate) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + 0.01 + at;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const fl = a.createBiquadFilter();
  fl.type = type;
  fl.Q.value = q;
  automate(fl.frequency, f, t0);
  let node = src.connect(fl).connect(envelope(a, t0, dur, vol, attack, release));
  if (trem) {
    const tg = a.createGain();
    tg.gain.value = 1 - trem;
    lfo(a, t0, dur, tremHz, trem, tg.gain);
    node = node.connect(tg);
  }
  node.connect(dest);
  src.start(t0, Math.random());
  src.stop(t0 + dur + 0.1);
}

// the old simple helpers, used by the small interface sounds
const tone = (freq, at, dur, { type = 'square', vol = 0.12, slide = 0 } = {}) =>
  note({ at, dur, type, f: slide ? [[0, freq], [dur, Math.max(30, freq + slide)]] : freq, vol, attack: 0.015, release: dur - 0.015 });
const noise = (at, dur, { vol = 0.15, hp = 2000 } = {}) => hiss({ at, dur, vol, type: 'highpass', f: hp, attack: 0.005, release: dur - 0.005 });

const N = { C4: 262, D4: 294, E4: 330, F4: 349, G4: 392, A4: 440, B4: 494, C5: 523, D5: 587, E5: 659, G5: 784, C6: 1047 };

// ---------- the robot voice ----------

let voices = [];
let voicesHooked = false;
function loadVoices() {
  const s = window.speechSynthesis;
  if (!s) return;
  try { voices = s.getVoices() || []; } catch { voices = []; }
  if (!voicesHooked && s.addEventListener) {
    voicesHooked = true;
    s.addEventListener('voiceschanged', () => { try { voices = s.getVoices() || []; } catch { /* keep */ } });
  }
}
function voiceFor(lang) {
  const norm = (v) => (v.lang || '').replace('_', '-').toLowerCase();
  const exact = lang === 'pt' ? 'pt-br' : 'en-gb';
  const base = lang === 'pt' ? 'pt' : 'en';
  return voices.find((v) => norm(v) === exact) || voices.find((v) => norm(v).startsWith(base)) || null;
}
export const hasVoice = () => { loadVoices(); return !!voiceFor(getLang()); };

// Shout a random line ('win' or 'lose'); false when this device has no voice for the language.
function shout(kind) {
  if (muted || !window.speechSynthesis) return false;
  loadVoices();
  const v = voiceFor(getLang());
  if (!v) return false;
  const lines = t(kind === 'win' ? 'winLines' : 'loseLines');
  const u = new SpeechSynthesisUtterance(lines[Math.floor(Math.random() * lines.length)]);
  u.voice = v;
  u.lang = v.lang;
  u.pitch = kind === 'win' ? 1.7 : 0.3;
  u.rate = kind === 'win' ? 0.95 : 0.7;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { return false; }
  return true;
}

// ---------- silly sounds: happy ones for winners, crazy ones for losers ----------

const funny = {
  airHorn() {
    for (const [at, d] of [[0, 0.32], [0.42, 0.1], [0.58, 0.1], [0.74, 0.75]]) {
      for (const [f, det] of [[415, 0], [415, 9], [622, -5], [830, 4], [207, 0]]) {
        note({ at, dur: d, type: 'sawtooth', f: [[0, f * 1.04], [0.05, f]], vol: 0.035, lp: 3200, detune: det, attack: 0.008, release: 0.04 });
      }
    }
  },
  tada() {
    for (const f of [N.C5, N.E5, N.G5]) note({ dur: 0.12, f, vol: 0.045, lp: [[0, 900], [0.04, 3000]], release: 0.03 });
    for (const f of [N.C5, N.E5, N.G5, N.C6]) note({ at: 0.16, dur: 1, f, vol: 0.045, lp: [[0, 900], [0.06, 3200], [0.95, 1400]], vib: 18, vibHz: 5.5, release: 0.35 });
  },
  cheer() {
    hiss({ dur: 1.9, vol: 0.2, f: 1100, q: 0.6, attack: 0.35, release: 0.9, trem: 0.3, tremHz: 11 });
    hiss({ at: 0.1, dur: 1.7, vol: 0.1, f: 2600, q: 0.8, attack: 0.3, release: 0.8, trem: 0.4, tremHz: 7 });
    note({ at: 0.15, dur: 0.5, type: 'sine', f: [[0, 1300], [0.25, 2300], [0.5, 2000]], vol: 0.05 });
    note({ at: 0.8, dur: 0.6, type: 'sine', f: [[0, 1500], [0.3, 2600], [0.6, 2200]], vol: 0.045, vib: 40, vibHz: 9 });
    for (let i = 0; i < 10; i++) hiss({ at: 0.05 + Math.random() * 1.3, dur: 0.05, vol: 0.14, type: 'highpass', f: 1200, attack: 0.002, release: 0.045 });
  },
  kaching() {
    hiss({ dur: 0.06, vol: 0.18, type: 'highpass', f: 2500, attack: 0.002, release: 0.055 });
    note({ at: 0.07, dur: 0.9, type: 'sine', f: 2093, vol: 0.11, attack: 0.003, release: 0.85 });
    note({ at: 0.07, dur: 0.9, type: 'sine', f: 2637, vol: 0.08, attack: 0.003, release: 0.85 });
    note({ at: 0.07, dur: 0.6, type: 'sine', f: 4186, vol: 0.03, attack: 0.003, release: 0.55 });
    for (let i = 0; i < 7; i++) note({ at: 0.35 + i * 0.07, dur: 0.12, type: 'triangle', f: 1800 + Math.random() * 1600, vol: 0.05, attack: 0.002, release: 0.1 });
  },
  levelUp() {
    [N.C5, N.E5, N.G5, N.C6, 1319, 1568, 2093].forEach((f, i) => note({ at: i * 0.055, dur: 0.09, type: 'square', f, vol: 0.1, release: 0.03 }));
    for (let i = 0; i < 8; i++) note({ at: 0.42 + i * 0.05, dur: 0.06, type: 'square', f: i % 2 ? 2093 : 2637, vol: 0.08, release: 0.02 });
  },
  sadTrombone() {
    for (const [at, d, f] of [[0, 0.42, 293.7], [0.45, 0.42, 277.2], [0.9, 0.42, 261.6], [1.35, 1.3, 246.9]]) {
      const last = d > 1;
      for (const det of [0, 8]) {
        note({ at, dur: d, f: last ? [[0, f], [d, f * 0.97]] : f, vol: 0.055, lp: [[0, 350], [0.12, 1400], [d * 0.9, 500]], q: 4, detune: det, vib: last ? 35 : 0, vibHz: 5, attack: 0.03, release: last ? 0.5 : 0.08 });
      }
    }
  },
  slideDown() {
    note({ dur: 1.15, type: 'sine', f: [[0, 700], [0.25, 1900], [1.1, 300]], vol: 0.12, vib: 25, vibHz: 7, attack: 0.03, release: 0.15 });
    hiss({ dur: 1.15, vol: 0.02, f: 1500, q: 2, attack: 0.05, release: 0.2 });
  },
  boing() {
    note({ dur: 0.9, type: 'triangle', f: [[0, 160], [0.08, 320], [0.9, 260]], vol: 0.18, vib: 500, vibHz: 16, vibDecay: true, attack: 0.005, release: 0.6 });
  },
  buzzer() {
    for (const [at, d] of [[0, 0.3], [0.38, 0.6]]) for (const f of [138, 146]) note({ at, dur: d, type: 'square', f, vol: 0.06, lp: 1800, attack: 0.005, release: 0.03 });
  },
  bonk() {
    note({ dur: 0.18, type: 'sine', f: [[0, 750], [0.15, 110]], vol: 0.28, attack: 0.002, release: 0.15 });
    hiss({ dur: 0.08, vol: 0.14, type: 'lowpass', f: 900, attack: 0.002, release: 0.07 });
    for (let i = 0; i < 4; i++) note({ at: 0.35 + i * 0.16, dur: 0.1, type: 'sine', f: [[0, 2600], [0.1, 3300]], vol: 0.05 });
  },
  raspberry() {
    note({ dur: 0.9, f: [[0, 95], [0.9, 62]], vol: 0.13, lp: 900, q: 2, trem: 0.6, tremHz: 28, attack: 0.02, release: 0.15 });
    note({ dur: 0.9, type: 'square', f: [[0, 48], [0.9, 32]], vol: 0.06, lp: 500, trem: 0.5, tremHz: 21, attack: 0.02, release: 0.15 });
    hiss({ dur: 0.9, vol: 0.05, f: 600, attack: 0.02, release: 0.2, trem: 0.7, tremHz: 25 });
  },
  drama() {
    [[0, 0.2, 110], [0.26, 0.2, 110], [0.55, 1.4, 103.8]].forEach(([at, d, root], i) => {
      for (const f of [root, root * 1.5, root * 2]) {
        note({ at, dur: d, f, vol: 0.05, lp: [[0, 600], [0.04, 2000], [d, 500]], trem: i === 2 ? 0.35 : 0, tremHz: 7, attack: 0.01, release: i === 2 ? 0.6 : 0.06 });
      }
    });
  },
  scratch() {
    for (const [at, a, b] of [[0, 500, 3200], [0.14, 3200, 700], [0.3, 600, 2600]]) {
      hiss({ at, dur: 0.14, vol: 0.3, f: [[0, a], [0.13, b]], q: 3, attack: 0.005, release: 0.03 });
    }
  },
  voiceWin() {
    if (shout('win')) [N.C5, N.E5, N.G5].forEach((f, i) => note({ at: i * 0.07, dur: 0.12, type: 'square', f, vol: 0.04, release: 0.04 }));
    else funny.tada();
  },
  voiceLose() {
    if (shout('lose')) note({ dur: 0.6, f: [[0, 220], [0.6, 150]], vol: 0.05, lp: 700, release: 0.3 });
    else funny.sadTrombone();
  },
};

const SYNTH = {
  win: ['airHorn', 'tada', 'cheer', 'kaching', 'levelUp', 'voiceWin'],
  lose: ['sadTrombone', 'slideDown', 'boing', 'buzzer', 'bonk', 'raspberry', 'drama', 'scratch', 'voiceLose'],
};
const clipKeys = (kind) => Object.keys(CLIPS).filter((k) => CLIPS[k].kind === kind);
// every sound for winners and for losers: the family's clips first, then the made-up ones
export const SILLY = {
  win: [...clipKeys('win'), ...SYNTH.win],
  lose: [...clipKeys('lose'), ...SYNTH.lose],
};
export const isClip = (key) => key in CLIPS;
export const clipLabel = (key) => CLIPS[key]?.label || key;
// play one sound by name (for the sound board): a clip that has not loaded yet plays once it has
export function playSilly(key) {
  if (isClip(key)) { if (!playClip(key)) loadClips().then(() => playClip(key)); return; }
  funny[key]?.();
}

// The same sound never plays twice in a row, and the family's clips together come up about
// as often as all the made-up sounds together.
const last = { win: null, lose: null };
export const _lastSilly = () => ({ ...last }); // for tests
function randomSilly(kind) {
  const pool = SILLY[kind].filter((k) => k !== last[kind]);
  const nClip = pool.filter(isClip).length;
  const weight = (k) => (isClip(k) ? (pool.length - nClip) / nClip : 1);
  let r = Math.random() * pool.reduce((sum, k) => sum + weight(k), 0);
  let k = pool[pool.length - 1];
  for (const key of pool) { r -= weight(key); if (r <= 0) { k = key; break; } }
  last[kind] = k;
  if (!isClip(k)) funny[k]();
  else if (!playClip(k)) funny[SYNTH[kind][Math.floor(Math.random() * SYNTH[kind].length)]]();
}

export const sfx = {
  tap() { tone(660, 0, 0.06, { type: 'triangle', vol: 0.1 }); },
  pick() { tone(520, 0, 0.08, { vol: 0.08 }); tone(780, 0.07, 0.12, { vol: 0.08 }); },
  flip() { noise(0, 0.12, { vol: 0.12, hp: 3000 }); },
  win() { [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => tone(f, i * 0.09, 0.18, { vol: 0.1 })); },
  lose() { tone(330, 0, 0.18, { type: 'sawtooth', vol: 0.06, slide: -120 }); tone(220, 0.18, 0.3, { type: 'sawtooth', vol: 0.06, slide: -90 }); },
  draw() { tone(440, 0, 0.12, { type: 'triangle' }); tone(440, 0.16, 0.12, { type: 'triangle' }); },
  turn() { tone(N.G4, 0, 0.1, { type: 'triangle', vol: 0.12 }); tone(N.C5, 0.1, 0.18, { type: 'triangle', vol: 0.12 }); },
  meme() { [N.C5, N.C5, N.D5, N.E5, N.G5].forEach((f, i) => tone(f, i * 0.08, 0.12, { vol: 0.09 })); },
  count() { tone(880, 0, 0.09, { type: 'triangle', vol: 0.12 }); },
  go() { tone(1320, 0, 0.25, { type: 'triangle', vol: 0.14 }); },
  // a few notes in the spirit of a sing-along
  sing() { [N.G4, N.G4, N.A4, N.G4, N.E4, N.C5].forEach((f, i) => tone(f, i * 0.16, 0.15, { type: 'triangle', vol: 0.1 })); },
  badumtss() { tone(110, 0, 0.12, { type: 'sine', vol: 0.3, slide: -40 }); tone(140, 0.18, 0.12, { type: 'sine', vol: 0.3, slide: -40 }); noise(0.38, 0.5, { vol: 0.12, hp: 6000 }); },
  coin() { tone(988, 0, 0.08, { vol: 0.08 }); tone(1319, 0.08, 0.3, { vol: 0.08 }); },
  join() { tone(N.E5, 0, 0.1, { type: 'triangle' }); tone(N.G5, 0.1, 0.14, { type: 'triangle' }); },
  fanfare() { [N.C5, N.E5, N.G5, N.E5, N.G5, N.C6].forEach((f, i) => tone(f, i * 0.12, i === 5 ? 0.5 : 0.14, { vol: 0.1 })); },
  // after a round: a happy random sound for the winner, a crazy random one for everyone who lost
  roundWin() { randomSilly('win'); },
  roundLose() { randomSilly('lose'); },
};
