// STAT ATTACK! game engine. Pure logic: no DOM, no network.
// The host runs it; everyone else only sees the views it makes.

import { DATA } from './cards.js';

export const STAT_NAMES = ['STRENGTH', 'WATE', 'SMART'];
export const BY_CODE = Object.fromEntries(DATA.cards.map((c) => [c.code, c]));
export const card = (code) => BY_CODE[code];
export const isMeme = (code) => BY_CODE[code]?.kind === 'meme';
export const isJoker = (code) => BY_CODE[code]?.kind === 'joker';

export const LENGTHS = {
  quick: { label: 'Quick', rounds: 15 },
  normal: { label: 'Normal', rounds: 30 },
  epic: { label: 'Epic', rounds: 0 }, // 0 = until someone wins every card
};
const EPIC_SAFETY = 400;

export const TIMING = {
  chooseOnline: 45000, // a person has this long to pick a stat in an online game
  chooseAway: 3000, // someone who left the game is played for after this
  botMin: 1300,
  botMax: 2600,
  reveal: 7000,
  memeIntro: 6000,
  canetaCount: 3000,
  canetaGo: 6000,
  cookiePick: 10000,
  joke: 15000,
  memeResult: 4500,
};

export const JOKES = [
  'É pavê ou pacomê? (Is this pudding for looking at, or for eating?)',
  'Why did the cookie go to the doctor? Because it felt crummy!',
  'What do you call a sleeping dinosaur? A dino-snore!',
  'Why can’t a bicycle stand up on its own? It’s two-tired!',
  'What do you call a fish with no eyes? A fsh!',
  'Why did the banana go to the doctor? It wasn’t peeling well!',
  'What do you call cheese that isn’t yours? Nacho cheese!',
  'What do you call a bear with no teeth? A gummy bear!',
  'Why are skeletons so calm? Nothing gets under their skin!',
  'What did the ocean say to the beach? Nothing, it just waved!',
  'Why did the scarecrow win a prize? He was outstanding in his field!',
  'How do you make a tissue dance? Put a little boogie in it!',
  'What’s orange and sounds like a parrot? A carrot!',
  'What do you call a pig that does karate? A pork chop!',
  'Why don’t eggs tell jokes? They’d crack each other up!',
  'What did one toilet say to the other? You look a bit flushed!',
  'What do you call a dog that does magic? A labracadabrador!',
  'Why was the maths book sad? It had too many problems!',
  'What do you call a sleeping bull? A bulldozer!',
  'Why did the golfer wear two pairs of trousers? In case he got a hole in one!',
];

// Bots are characters from the deck.
export const BOTS = [
  ['C6', 'Daddy Bot'], ['G7', 'Capybara King'], ['D7', 'Astro-Nan'], ['F6', 'Grandpa Turtle'],
  ['B7', 'Toasty'], ['E4', 'John Pork'], ['G1', 'Dragon'], ['H7', 'The Foot'],
  ['E5', 'Caramelo'], ['A2', 'Fire Guy'],
];

export function numericStat(code, i) {
  const c = BY_CODE[code];
  if (!c || c.kind !== 'hero') return null;
  const n = parseFloat(c.stats[i]);
  return Number.isFinite(n) ? n + 0 : 0; // n + 0 turns -0 into 0
}

export function totalStat(code) {
  const c = BY_CODE[code];
  if (!c || c.kind !== 'hero') return null;
  return [0, 1, 2].reduce((a, i) => a + numericStat(code, i), 0);
}

// For each stat, all hero values sorted, so a bot can judge how good a number is.
const SORTED = [0, 1, 2].map((i) =>
  DATA.cards.filter((c) => c.kind === 'hero').map((c) => numericStat(c.code, i)).sort((a, b) => a - b));

function percentile(i, v) {
  const arr = SORTED[i];
  let below = 0;
  for (const x of arr) if (x < v) below++; else break;
  const equal = arr.filter((x) => x === v).length;
  return (below + equal / 2) / arr.length;
}

export function bestStat(code, lowest = false, rng = Math.random, sloppy = 0.15) {
  if (!BY_CODE[code] || BY_CODE[code].kind !== 'hero') return Math.floor(rng() * 3);
  if (rng() < sloppy) return Math.floor(rng() * 3);
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < 3; i++) {
    const p = percentile(i, numericStat(code, i));
    const score = lowest ? 1 - p : p;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best;
}

export function shuffle(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildDeck(settings) {
  const deck = DATA.cards.filter((c) => c.kind === 'hero').map((c) => c.code);
  if (settings.joker !== false) deck.push('J');
  if (settings.brasil) deck.push(...DATA.cards.filter((c) => c.kind === 'meme').map((c) => c.code));
  return deck;
}

// players: [{id, name, avatar, bot}]
export function newGame(players, settings = {}, now = Date.now(), rng = Math.random) {
  const st = {
    settings: { brasil: !!settings.brasil, joker: settings.joker !== false,
      length: LENGTHS[settings.length] ? settings.length : 'quick', online: !!settings.online },
    players: players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, bot: !!p.bot,
      connected: true, pile: [], out: false, outRound: 0 })),
    pot: [],
    active: null,
    round: 1,
    maxRounds: LENGTHS[settings.length]?.rounds ?? 15,
    mods: { lowest: false, total: false },
    memeCount: 0,
    meme: null,
    reveal: null,
    over: null,
    phase: 'choose',
    deadline: null,
    botAt: null,
    ready: {},
    seq: 0,
  };
  const deck = shuffle(buildDeck(st.settings), rng);
  // Memes on the very top of a pile at the start are no fun: push them down a bit.
  deck.forEach((code, i) => st.players[i % st.players.length].pile.push(code));
  for (const p of st.players) {
    let guard = p.pile.length;
    while (isMeme(p.pile[0]) && guard-- > 0) p.pile.push(p.pile.shift());
  }
  st.active = st.players[Math.floor(rng() * st.players.length)].id;
  startRound(st, now, rng);
  return st;
}

export const player = (st, id) => st.players.find((p) => p.id === id);
const alive = (st) => st.players.filter((p) => p.pile.length > 0);
const isAuto = (p) => p.bot || !p.connected;

function seatOrderFrom(st, id) {
  const i = Math.max(0, st.players.findIndex((p) => p.id === id));
  return [...st.players.slice(i), ...st.players.slice(0, i)];
}

function nextAliveAfter(st, id) {
  const order = seatOrderFrom(st, id).slice(1);
  return (order.find((p) => p.pile.length > 0) || alive(st)[0])?.id ?? null;
}

function botDelay(rng) {
  return TIMING.botMin + rng() * (TIMING.botMax - TIMING.botMin);
}

function startRound(st, now, rng) {
  st.reveal = null;
  st.meme = null;
  st.ready = {};
  const act = player(st, st.active);
  if (!act || act.pile.length === 0) st.active = nextAliveAfter(st, st.active);
  if (st.settings.brasil && st.memeCount < 8) {
    for (const p of seatOrderFrom(st, st.active)) {
      if (p.pile.length > 0 && isMeme(p.pile[0])) {
        if (p.pile.every(isMeme)) continue; // nothing else to play: handled in the round
        startMeme(st, p, now, rng);
        return;
      }
    }
  }
  // a meme that wasn't played (too many in a row) just slides to the bottom
  for (const p of st.players) {
    let guard = p.pile.length;
    while (isMeme(p.pile[0]) && guard-- > 0 && !p.pile.every(isMeme)) p.pile.push(p.pile.shift());
  }
  st.memeCount = 0;
  st.phase = 'choose';
  const a = player(st, st.active);
  st.botAt = isAuto(a) ? now + (a.bot ? botDelay(rng) : TIMING.chooseAway) : null;
  st.deadline = !isAuto(a) && st.settings.online ? now + TIMING.chooseOnline : null;
  st.seq++;
}

// ---------- the stat round ----------

function pick(st, stat, now, rng) {
  const chooser = st.active;
  const total = st.mods.total;
  const lowest = st.mods.lowest;
  const entries = [];
  for (const p of seatOrderFrom(st, chooser)) {
    if (p.pile.length === 0) continue;
    // a meme card can't fight: move memes down if there is anything else
    let guard = p.pile.length;
    while (isMeme(p.pile[0]) && guard-- > 0) p.pile.push(p.pile.shift());
    const code = p.pile[0];
    const e = { id: p.id, code, value: null, joker: false, coin: null, meme: isMeme(code) };
    if (isJoker(code)) {
      e.joker = true;
      e.coin = rng() < 0.5 ? 'heads' : 'tails';
    } else if (!e.meme) {
      e.value = total ? totalStat(code) : numericStat(code, stat);
    }
    entries.push(e);
  }
  let winners;
  const heads = entries.filter((e) => e.joker && e.coin === 'heads');
  if (heads.length) winners = heads.map((e) => e.id);
  else {
    const valid = entries.filter((e) => e.value !== null);
    if (!valid.length) winners = [];
    else {
      const vals = valid.map((e) => e.value);
      const best = lowest ? Math.min(...vals) : Math.max(...vals);
      winners = valid.filter((e) => e.value === best).map((e) => e.id);
    }
  }
  const roundCards = entries.map((e) => player(st, e.id).pile.shift());
  let won = 0;
  const potBefore = st.pot.length;
  if (winners.length === 1) {
    const w = player(st, winners[0]);
    const mine = roundCards.splice(roundCards.indexOf(entries.find((e) => e.id === w.id).code), 1);
    const gained = [...mine, ...roundCards, ...st.pot];
    won = gained.length;
    w.pile.push(...gained);
    st.pot = [];
    st.active = w.id;
  } else {
    st.pot.push(...roundCards);
  }
  for (const p of st.players) {
    if (p.pile.length === 0 && !p.out) { p.out = true; p.outRound = st.round; }
  }
  st.reveal = { round: st.round, stat: total ? 'total' : stat, chooser, entries, winners,
    lowest, total, draw: winners.length !== 1, won, fromPot: winners.length === 1 ? potBefore : 0,
    pot: st.pot.length };
  st.mods = { lowest: false, total: false };
  st.round++;
  st.phase = 'reveal';
  st.ready = {};
  st.deadline = now + TIMING.reveal;
  st.botAt = null;
  st.seq++;
}

function afterReveal(st, now, rng) {
  const left = alive(st);
  const limit = st.maxRounds || EPIC_SAFETY;
  if (left.length <= 1 || st.round > limit) return gameOver(st, left);
  if (player(st, st.active).pile.length === 0) st.active = nextAliveAfter(st, st.active);
  startRound(st, now, rng);
}

function gameOver(st, left) {
  let winners;
  let reason;
  if (left.length === 1) {
    winners = [left[0].id];
    left[0].pile.push(...st.pot);
    st.pot = [];
    reason = 'all';
  } else if (left.length === 0) {
    winners = st.reveal ? st.reveal.entries.map((e) => e.id) : [];
    reason = 'draw';
  } else {
    const most = Math.max(...left.map((p) => p.pile.length));
    winners = left.filter((p) => p.pile.length === most).map((p) => p.id);
    reason = 'rounds';
  }
  const ranking = [...st.players].sort((a, b) =>
    (b.pile.length - a.pile.length) || (b.outRound - a.outRound)).map((p) => ({ id: p.id, count: p.pile.length }));
  st.over = { winners, reason, ranking };
  st.phase = 'over';
  st.deadline = null;
  st.botAt = null;
  st.seq++;
}

// ---------- Modo Brasil meme cards ----------

function startMeme(st, owner, now, rng) {
  const code = owner.pile.shift();
  owner.pile.push(code); // read it, then it goes to the bottom
  st.memeCount++;
  st.phase = 'meme';
  st.meme = { code, owner: owner.id, stage: 'intro', resp: {}, plan: {}, result: null, joke: null, goAt: null };
  st.deadline = now + (isAuto(owner) ? TIMING.memeIntro - 2000 : TIMING.memeIntro);
  st.botAt = null;
  st.seq++;
}

const memeKind = (code) => ({ M1: 'caneta', M2: 'cookie', M3: 'forninho', M4: 'pave', M5: 'sextou', M6: 'calc' }[code]);

// Who takes part in a meme: everyone still holding cards.
const memePlayers = (st) => alive(st);

// A meme never takes someone's last card.
function give(st, fromId, toId) {
  const from = player(st, fromId);
  const to = player(st, toId);
  if (!from || !to || from.pile.length <= 1) return 0;
  to.pile.push(from.pile.shift());
  return 1;
}

function memeBegin(st, now, rng) {
  const m = st.meme;
  const kind = memeKind(m.code);
  const people = memePlayers(st);
  if (kind === 'caneta') {
    m.stage = 'count';
    st.deadline = now + TIMING.canetaCount;
  } else if (kind === 'cookie') {
    m.stage = 'pick';
    st.deadline = now + TIMING.cookiePick;
    for (const p of people) if (isAuto(p)) m.plan[p.id] = { at: now + 1200 + rng() * 4000, v: rng() < 0.5 ? 'biscoito' : 'bolacha' };
  } else if (kind === 'pave') {
    m.stage = 'joke';
    m.joke = JOKES[Math.floor(rng() * JOKES.length)];
    st.deadline = now + TIMING.joke;
    for (const p of people) if (p.id !== m.owner && isAuto(p)) m.plan[p.id] = { at: now + 2500 + rng() * 5000, v: rng() < 0.65 };
  } else if (kind === 'forninho') {
    const gives = [];
    for (const p of people) {
      if (p.pile.length > 1) { st.pot.push(p.pile.shift()); gives.push({ from: p.id, to: 'pot', n: 1 }); }
    }
    memeResult(st, now, { gives, pot: st.pot.length });
  } else if (kind === 'sextou') {
    st.mods.lowest = true;
    memeResult(st, now, { gives: [] });
  } else if (kind === 'calc') {
    st.mods.total = true;
    memeResult(st, now, { gives: [] });
  }
  st.seq++;
}

function memeResult(st, now, result) {
  st.meme.stage = 'result';
  st.meme.result = result;
  st.deadline = now + TIMING.memeResult;
  st.seq++;
}

function memeResolve(st, now, rng) {
  const m = st.meme;
  const kind = memeKind(m.code);
  const people = memePlayers(st);
  const gives = [];
  if (kind === 'caneta') {
    // slowest singer (or everyone who never sang) gives the owner a card; if that is the owner, nobody does
    const silent = people.filter((p) => m.resp[p.id] == null);
    let losers;
    if (silent.length) losers = silent;
    else {
      const slow = Math.max(...people.map((p) => m.resp[p.id]));
      losers = people.filter((p) => m.resp[p.id] === slow);
    }
    for (const p of losers) {
      if (p.id === m.owner) continue;
      if (give(st, p.id, m.owner)) gives.push({ from: p.id, to: m.owner, n: 1 });
    }
    memeResult(st, now, { gives, losers: losers.map((p) => p.id), times: { ...m.resp } });
  } else if (kind === 'cookie') {
    for (const p of people) if (!m.resp[p.id]) m.resp[p.id] = rng() < 0.5 ? 'biscoito' : 'bolacha';
    const mine = m.resp[m.owner];
    for (const p of people) {
      if (p.id !== m.owner && m.resp[p.id] === mine && give(st, p.id, m.owner)) gives.push({ from: p.id, to: m.owner, n: 1 });
    }
    memeResult(st, now, { gives, picks: { ...m.resp } });
  } else if (kind === 'pave') {
    const laughed = people.some((p) => p.id !== m.owner && m.resp[p.id] === true);
    for (const p of people) {
      if (p.id === m.owner) continue;
      if (laughed) { if (give(st, p.id, m.owner)) gives.push({ from: p.id, to: m.owner, n: 1 }); }
      else if (give(st, m.owner, p.id)) gives.push({ from: m.owner, to: p.id, n: 1 });
    }
    memeResult(st, now, { gives, laughed, votes: { ...m.resp } });
  }
}

function memeEveryoneAnswered(st) {
  const m = st.meme;
  const kind = memeKind(m.code);
  const people = memePlayers(st);
  if (kind === 'caneta' || kind === 'cookie') return people.every((p) => m.resp[p.id] != null);
  if (kind === 'pave') return people.every((p) => p.id === m.owner || m.resp[p.id] != null);
  return false;
}

// ---------- actions from players ----------

export function act(st, id, a, now = Date.now(), rng = Math.random) {
  const p = player(st, id);
  if (!p || !a || typeof a !== 'object') return false;
  if (st.phase === 'choose' && a.type === 'pick' && id === st.active) {
    const stat = st.mods.total ? 0 : Number(a.stat);
    if (![0, 1, 2].includes(stat)) return false;
    pick(st, stat, now, rng);
    return true;
  }
  if (st.phase === 'reveal' && a.type === 'next') {
    st.ready[id] = true;
    const humans = st.players.filter((q) => !q.bot && q.connected && !q.out);
    if (humans.every((q) => st.ready[q.id])) afterReveal(st, now, rng);
    else st.seq++;
    return true;
  }
  if (st.phase === 'meme' && st.meme) {
    const m = st.meme;
    const kind = memeKind(m.code);
    if (a.type === 'memeGo' && m.stage === 'intro' && id === m.owner) { memeBegin(st, now, rng); return true; }
    if (a.type === 'memeDone' && m.stage === 'result') {
      st.ready[id] = true;
      const humans = st.players.filter((q) => !q.bot && q.connected && !q.out);
      if (humans.every((q) => st.ready[q.id])) { st.meme = null; startRound(st, now, rng); }
      else st.seq++;
      return true;
    }
    if (p.pile.length === 0) return false;
    if (kind === 'caneta' && m.stage === 'go' && a.type === 'sing' && m.resp[id] == null) {
      const ms = Math.max(0, Math.min(10000, Number(a.ms) || 0));
      m.resp[id] = Math.round(ms);
      st.seq++;
      if (memeEveryoneAnswered(st)) memeResolve(st, now, rng);
      return true;
    }
    if (kind === 'cookie' && m.stage === 'pick' && a.type === 'cookie' && !m.resp[id]
      && (a.choice === 'biscoito' || a.choice === 'bolacha')) {
      m.resp[id] = a.choice;
      st.seq++;
      if (memeEveryoneAnswered(st)) memeResolve(st, now, rng);
      return true;
    }
    if (kind === 'pave' && m.stage === 'joke' && a.type === 'laugh' && id !== m.owner && m.resp[id] == null) {
      m.resp[id] = !!a.yes;
      st.seq++;
      if (memeEveryoneAnswered(st)) memeResolve(st, now, rng);
      return true;
    }
  }
  return false;
}

// ---------- the clock: bots, timeouts and moving on ----------

export function tick(st, now = Date.now(), rng = Math.random) {
  const before = st.seq;
  if (st.phase === 'choose') {
    const a = player(st, st.active);
    if (isAuto(a) && st.botAt == null) st.botAt = now + (a.bot ? botDelay(rng) : TIMING.chooseAway);
    if (!isAuto(a) && st.botAt != null) st.botAt = null;
    if ((st.botAt != null && now >= st.botAt) || (st.deadline != null && now >= st.deadline)) {
      pick(st, st.mods.total ? 0 : bestStat(a.pile[0], st.mods.lowest, rng), now, rng);
    }
  } else if (st.phase === 'reveal') {
    if (now >= st.deadline) afterReveal(st, now, rng);
  } else if (st.phase === 'meme' && st.meme) {
    const m = st.meme;
    const kind = memeKind(m.code);
    if (m.stage === 'intro' && now >= st.deadline) memeBegin(st, now, rng);
    else if (m.stage === 'count' && now >= st.deadline) {
      m.stage = 'go';
      m.goAt = now;
      st.deadline = now + TIMING.canetaGo;
      for (const p of memePlayers(st)) if (isAuto(p)) m.plan[p.id] = { at: now + 350 + rng() * 1600, v: null };
      st.seq++;
    } else if (['go', 'pick', 'joke'].includes(m.stage)) {
      for (const [pid, plan] of Object.entries(m.plan)) {
        if (plan.done || now < plan.at) continue;
        plan.done = true;
        if (m.resp[pid] != null) continue;
        if (kind === 'caneta') m.resp[pid] = Math.round(plan.at - m.goAt);
        else m.resp[pid] = plan.v;
        st.seq++;
      }
      if (memeEveryoneAnswered(st) || now >= st.deadline) memeResolve(st, now, rng);
    } else if (m.stage === 'result' && now >= st.deadline) {
      st.meme = null;
      startRound(st, now, rng);
    }
  }
  return st.seq !== before;
}

// ---------- people coming and going ----------

export function setConnected(st, id, connected, now = Date.now()) {
  const p = player(st, id);
  if (!p || p.bot || p.connected === connected) return false;
  p.connected = connected;
  if (st.phase === 'choose' && st.active === id) {
    st.botAt = connected ? null : now + TIMING.chooseAway;
    st.deadline = connected && st.settings.online ? now + TIMING.chooseOnline : null;
  }
  if (!connected && st.phase === 'meme' && st.meme && ['go', 'pick', 'joke'].includes(st.meme.stage) && st.meme.resp[id] == null) {
    st.meme.plan[id] = { at: now + 500, v: st.meme.stage === 'pick' ? 'biscoito' : false };
  }
  st.seq++;
  return true;
}

// ---------- what each person is allowed to see ----------

export function view(st, me, now = Date.now()) {
  const mine = player(st, me);
  const m = st.meme;
  let meme = null;
  if (m) {
    const kind = memeKind(m.code);
    meme = { code: m.code, kind, owner: m.owner, stage: m.stage, joke: m.joke, result: m.result,
      answered: Object.keys(m.resp), myAnswer: m.resp[me] ?? null };
  }
  return {
    me,
    seq: st.seq,
    phase: st.phase,
    round: st.round,
    maxRounds: st.maxRounds,
    settings: st.settings,
    active: st.active,
    mods: st.mods,
    pot: st.pot.length,
    deadlineIn: st.deadline != null ? Math.max(0, st.deadline - now) : null,
    players: st.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, bot: p.bot,
      connected: p.connected, count: p.pile.length, out: p.out })),
    myTop: mine && mine.pile.length && st.phase !== 'reveal' && st.phase !== 'over' ? mine.pile[0] : null,
    myCount: mine ? mine.pile.length : 0,
    ready: Object.keys(st.ready),
    meme,
    reveal: st.reveal,
    over: st.over,
  };
}
