// Little sound effects made on the fly with Web Audio (no sound files).

let ctx = null;
let muted = localStorage.getItem('sa-muted') === '1';

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  localStorage.setItem('sa-muted', m ? '1' : '0');
}

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Browsers only allow sound after a tap: wake the audio on the first one.
export function unlock() { if (!muted) ac(); }

function tone(freq, start, dur, { type = 'square', vol = 0.12, slide = 0 } = {}) {
  const a = ac();
  if (!a || muted) return;
  const t = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(start, dur, { vol = 0.15, hp = 2000 } = {}) {
  const a = ac();
  if (!a || muted) return;
  const t = a.currentTime + start;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const N = { C4: 262, D4: 294, E4: 330, F4: 349, G4: 392, A4: 440, B4: 494, C5: 523, D5: 587, E5: 659, G5: 784, C6: 1047 };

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
};
