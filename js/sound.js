// The game's sounds: the family's meme clips (assets/sounds, listed in clips.js) for the big
// moments, and a few tiny made-up clicks and beeps for buttons, cards and countdowns.
//
// Every moment of the game (winning a round, the Joker, a Modo Brasil card...) has its own
// clips, each with how well it fits (3 = perfect, 2 = good, 1 = now and then). They come out of
// a shuffled bag, a clip that fits better going in more times: so every clip of a moment plays
// before the bag is filled again, nothing repeats straight away, and the best ones come up most.

import { getLang } from './i18n.js';
import { CLIPS, MOMENTS } from './clips.js';

let ctx = null;
let master = null;
let noiseBuf = null;
let muted = localStorage.getItem('sa-muted') === '1';

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  localStorage.setItem('sa-muted', m ? '1' : '0');
  if (m) stopClip(0.05);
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
export function _setContext(c) {
  ctx = c; master = null; noiseBuf = null; muted = false; current = null;
  bufs.clear(); decoding.clear(); recent.length = 0;
  for (const m of Object.keys(MOMENTS)) { bags[m] = []; next[m] = null; }
}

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

// Unlock the audio on the first tap (browsers need one) and start loading the clips.
export function unlock() {
  if (!muted) ac();
  loadClips();
}

// ---------- loading the clips ----------

// The small mp3 files are all fetched once; only the clips about to play are decoded,
// because decoded sound takes a lot of memory on phones.
const files = new Map(); // key -> Promise of the mp3 bytes (or null)
const bufs = new Map(); // key -> decoded AudioBuffer, oldest first
const decoding = new Map(); // key -> Promise of the AudioBuffer (or null)
const KEEP = 24;

function fetchClip(key) {
  if (!files.has(key)) {
    files.set(key, fetch(CLIPS[key].file).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
      .then((data) => { if (!data) files.delete(key); return data; }));
  }
  return files.get(key);
}

function decode(key) {
  const a = ac();
  if (!a || !CLIPS[key]) return Promise.resolve(null);
  if (bufs.has(key)) return Promise.resolve(bufs.get(key));
  if (!decoding.has(key)) {
    decoding.set(key, fetchClip(key)
      .then((data) => data && new Promise((ok, fail) => a.decodeAudioData(data.slice(0), ok, fail)))
      .catch(() => null)
      .then((buf) => {
        decoding.delete(key);
        if (buf && ctx === a) {
          bufs.set(key, buf);
          const wanted = new Set(Object.values(next));
          for (const old of bufs.keys()) {
            if (bufs.size <= KEEP) break;
            if (!wanted.has(old)) bufs.delete(old);
          }
        }
        return buf;
      }));
  }
  return decoding.get(key);
}

let loading = null;
export function loadClips() {
  if (!ac()) return Promise.resolve();
  if (!loading) {
    // the next clip of every moment first, then the rest, a few at a time
    for (const m of Object.keys(MOMENTS)) prepare(m);
    const keys = Object.keys(CLIPS);
    loading = Promise.all([0, 1, 2, 3].map(async (lane) => {
      for (let i = lane; i < keys.length; i += 4) await fetchClip(keys[i]);
    })).then(() => { loading = null; });
  }
  return loading;
}

// ---------- playing them ----------

let current = null; // the clip playing now: { src, gain, ends }

function stopClip(fade = 0.12) {
  if (!current || !ctx) { current = null; return; }
  const { src, gain } = current;
  current = null;
  try {
    gain.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    src.stop(ctx.currentTime + fade);
  } catch { /* already stopped */ }
}

export const clipPlaying = () => !!current && !!ctx && ctx.currentTime < current.ends;

// Play a decoded clip; a new clip gently cuts off the one before, so they never pile up.
function playBuffer(buf) {
  const a = ac();
  const dest = out();
  if (!a || !dest || muted || !buf) return 0;
  stopClip();
  const src = a.createBufferSource();
  src.buffer = buf;
  const gain = a.createGain();
  gain.gain.value = 0.6; // the clips are levelled loud; this sits them nicely with the clicks
  src.connect(gain).connect(dest);
  const at = a.currentTime + 0.01;
  src.start(at);
  const mine = { src, gain, ends: at + buf.duration };
  current = mine;
  src.onended = () => { if (current === mine) current = null; };
  return buf.duration;
}

// Play one clip by its name (the sound board); one still loading plays as soon as it is ready.
export function playClip(key) {
  if (muted || !CLIPS[key]) return;
  if (bufs.has(key)) playBuffer(bufs.get(key));
  else decode(key).then((buf) => { if (!muted) playBuffer(buf); });
}

// ---------- which clip, for each moment ----------

const bags = {}; // moment -> clips still to come, shuffled
const next = {}; // moment -> the clip that plays next time (decoded ahead)
const recent = []; // the last few clips played, newest first
for (const m of Object.keys(MOMENTS)) { bags[m] = []; next[m] = null; }

function fillBag(moment) {
  const bag = [];
  for (const [key, weight] of Object.entries(MOMENTS[moment])) for (let i = 0; i < weight; i++) bag.push(key);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

// The next clip out of the moment's bag, skipping any heard in the last few sounds.
function draw(moment, fresh = false) {
  if (!bags[moment].length) bags[moment] = fillBag(moment);
  const bag = bags[moment];
  // skip the clips heard in the last few sounds (fewer for a moment with few clips, or the
  // weights would stop mattering)
  const avoid = recent.slice(0, Math.max(1, Math.min(4, Math.floor((Object.keys(MOMENTS[moment]).length - 1) / 2))));
  const i = bag.findIndex((k) => !avoid.includes(k));
  if (i < 0 && !fresh) {
    // everything left in the bag was heard just now: start a fresh bag
    bags[moment] = fillBag(moment);
    return draw(moment, true);
  }
  return bag.splice(Math.max(i, 0), 1)[0];
}

function prepare(moment) {
  if (!next[moment]) next[moment] = draw(moment);
  decode(next[moment]);
}

// Play a clip for a moment of the game; returns how long it lasts (0 if nothing plays).
function moment(name) {
  if (muted || !MOMENTS[name] || !ac()) return 0;
  let key = next[name];
  next[name] = null;
  // the clip waiting for this moment may have just played for another moment (the Joker, then a win)
  if (key && recent.slice(0, 2).includes(key) && Object.keys(MOMENTS[name]).length > 2) { bags[name].push(key); key = null; }
  if (!key) key = draw(name);
  recent.unshift(key);
  recent.length = Math.min(recent.length, 6);
  let dur;
  if (bufs.has(key)) dur = playBuffer(bufs.get(key));
  else {
    const asked = performance.now();
    // not decoded yet (the very first sounds): play it if it is ready quickly, otherwise skip it
    decode(key).then((buf) => { if (buf && !muted && performance.now() - asked < 1500) playBuffer(buf); });
    dur = CLIPS[key].dur;
  }
  prepare(name);
  return dur;
}
export const _recent = () => [...recent]; // for tests

// ---------- the sound board ----------

export const clipLabel = (key) => (getLang() === 'pt' && CLIPS[key]?.labelPt) || CLIPS[key]?.label || key;
export const isBrazilian = (key) => !!CLIPS[key]?.br;
// every moment with its clips, each clip shown once, under the moment it fits best
export function soundBoard() {
  const home = {};
  for (const [m, fits] of Object.entries(MOMENTS)) {
    for (const [key, w] of Object.entries(fits)) if (!home[key] || w > MOMENTS[home[key]][key]) home[key] = m;
  }
  return Object.keys(MOMENTS).map((m) => ({ moment: m, clips: Object.keys(MOMENTS[m]).filter((k) => home[k] === m) }))
    .filter((g) => g.clips.length);
}

// ---------- the tiny made-up sounds for buttons and cards ----------

function tone(freq, at, dur, { type = 'square', vol = 0.12, slide = 0 } = {}) {
  const a = ac();
  const dest = out();
  if (!a || !dest || muted) return;
  const t0 = a.currentTime + 0.01 + at;
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(dest);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(at, dur, { vol = 0.15, hp = 2000 } = {}) {
  const a = ac();
  const dest = out();
  if (!a || !dest || muted) return;
  if (!noiseBuf || noiseBuf.sampleRate !== a.sampleRate) {
    noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + 0.01 + at;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  const f = a.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = a.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(t0);
  src.stop(t0 + dur + 0.05);
}

export const sfx = {
  // clicks and beeps
  tap() { tone(660, 0, 0.06, { type: 'triangle', vol: 0.1 }); },
  pick() { tone(520, 0, 0.08, { vol: 0.08 }); tone(780, 0.07, 0.12, { vol: 0.08 }); },
  flip() { noise(0, 0.12, { vol: 0.12, hp: 3000 }); },
  count() { tone(880, 0, 0.09, { type: 'triangle', vol: 0.12 }); },
  go() { tone(1320, 0, 0.25, { type: 'triangle', vol: 0.14 }); },
  // your turn: often a clip, but only a little chime while another clip is still playing
  turn() {
    if (!clipPlaying() && Math.random() < 0.6 && moment('turn')) return;
    tone(392, 0, 0.1, { type: 'triangle', vol: 0.12 });
    tone(523, 0.1, 0.18, { type: 'triangle', vol: 0.12 });
  },
  // the meme clips for a moment: start, join, win, lose, draw, joker, memeIntro, forninho,
  // sextou, calc, paveLaugh, paveFlop, gameWin or gameLose (see clips.js)
  moment,
};
