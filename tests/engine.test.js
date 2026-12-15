import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, act, tick, view, player, numericStat, totalStat, bestStat, buildDeck, TIMING, timing, SPEEDS, JOKE_COUNT, isMeme } from '../js/engine.js';
import { DATA } from '../js/cards.js';

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const people = (n, bots = 0) => Array.from({ length: n }, (_, i) => ({
  id: 'p' + i, name: 'P' + i, avatar: 'A1', bot: i >= n - bots,
}));

const totalCards = (st) => st.players.reduce((a, p) => a + p.pile.length, 0) + st.pot.length;

function setPiles(st, piles) {
  st.players.forEach((p, i) => { p.pile = [...piles[i]]; p.out = false; });
  st.pot = [];
  st.phase = 'choose';
  st.meme = null;
  st.mods = { lowest: false, total: false };
  st.botAt = null;
  st.deadline = null;
}

test('card data: 58 heroes, Joker, 6 memes, and stats parse', () => {
  assert.equal(DATA.cards.filter((c) => c.kind === 'hero').length, 58);
  assert.equal(DATA.cards.filter((c) => c.kind === 'meme').length, 6);
  assert.equal(numericStat('H2', 2), 0); // The Hand's smart is written "-00"
  assert.equal(Object.is(numericStat('H2', 2), -0), false);
  assert.equal(numericStat('D3', 1), 2000);
  assert.equal(numericStat('D5', 2), -50);
  assert.equal(totalStat('E1'), 183);
  assert.equal(numericStat('J', 0), null);
  assert.equal(buildDeck({ brasil: false }).length, 59);
  assert.equal(buildDeck({ brasil: true }).length, 65);
});

test('dealing gives every card out once and no one starts on a meme', () => {
  for (let seed = 1; seed < 30; seed++) {
    const st = newGame(people(4), { brasil: true }, 0, seeded(seed));
    const all = st.players.flatMap((p) => p.pile);
    assert.equal(all.length, 65);
    assert.equal(new Set(all).size, 65);
    for (const p of st.players) assert.ok(!isMeme(p.pile[0]) || p.pile.every(isMeme));
  }
});

test('highest number wins all the top cards', () => {
  const st = newGame(people(3), {}, 0, seeded(2));
  setPiles(st, [['A1', 'A3'], ['D3', 'B1'], ['C1', 'G1']]);
  st.active = 'p0';
  assert.ok(act(st, 'p0', { type: 'pick', stat: 1 }, 0, seeded(3))); // WATE: 91 vs 2000 vs -9
  assert.equal(st.phase, 'reveal');
  assert.deepEqual(st.reveal.winners, ['p1']);
  assert.equal(st.active, 'p1');
  assert.deepEqual(player(st, 'p1').pile, ['B1', 'D3', 'A1', 'C1']);
  assert.equal(player(st, 'p0').pile.length, 1);
});

test('a draw puts the cards in the middle and the next winner takes them', () => {
  const st = newGame(people(2), {}, 0, seeded(4));
  setPiles(st, [['E1', 'A2'], ['G1', 'A1']]); // strength 61 vs 90; wate 61 vs 91 ... use E4 vs E2 for 67 = 67
  st.players[0].pile = ['E4', 'A2'];
  st.players[1].pile = ['E2', 'A1'];
  st.active = 'p0';
  act(st, 'p0', { type: 'pick', stat: 0 }, 0); // 67 vs 67
  assert.equal(st.reveal.draw, true);
  assert.equal(st.pot.length, 2);
  assert.equal(st.active, 'p0'); // same player picks again
  act(st, 'p0', { type: 'next' }, 1);
  act(st, 'p1', { type: 'next' }, 1);
  assert.equal(st.phase, 'choose');
  act(st, 'p0', { type: 'pick', stat: 0 }, 2); // Fire Guy 100 vs Electric Guy 60
  assert.deepEqual(st.reveal.winners, ['p0']);
  assert.equal(st.reveal.won, 4);
  assert.equal(st.phase, 'reveal');
  act(st, 'p0', { type: 'next' }, 3);
  act(st, 'p1', { type: 'next' }, 3);
  assert.equal(st.phase, 'over');
  assert.deepEqual(st.over.winners, ['p0']);
  assert.equal(st.over.reason, 'all');
});

test('only the active player may pick, and only a real stat', () => {
  const st = newGame(people(2), {}, 0, seeded(5));
  const other = st.players.find((p) => p.id !== st.active).id;
  assert.equal(act(st, other, { type: 'pick', stat: 0 }, 0), false);
  assert.equal(act(st, st.active, { type: 'pick', stat: 7 }, 0), false);
  assert.equal(act(st, st.active, { type: 'pick', stat: '<b>' }, 0), false);
  assert.equal(act(st, 'nobody', { type: 'pick', stat: 0 }, 0), false);
  assert.equal(st.phase, 'choose');
});

test('Joker: heads wins, tails loses', () => {
  const heads = () => 0.1;
  const tails = () => 0.9;
  for (const [rng, winner] of [[heads, 'p0'], [tails, 'p1']]) {
    const st = newGame(people(2), {}, 0, seeded(6));
    setPiles(st, [['J', 'A1'], ['D3', 'A2']]);
    st.active = 'p1';
    act(st, 'p1', { type: 'pick', stat: 1 }, 0, rng);
    assert.deepEqual(st.reveal.winners, [winner]);
    const j = st.reveal.entries.find((e) => e.joker);
    assert.equal(j.coin, rng === heads ? 'heads' : 'tails');
  }
});

test('Sextou: lowest wins next round; Calculadora: totals', () => {
  const st = newGame(people(2), {}, 0, seeded(7));
  setPiles(st, [['A4', 'A1'], ['A2', 'A3']]);
  st.active = 'p0';
  st.mods.lowest = true;
  act(st, 'p0', { type: 'pick', stat: 0 }, 0); // -1 vs 100, lowest wins
  assert.deepEqual(st.reveal.winners, ['p0']);
  assert.equal(st.mods.lowest, false);

  setPiles(st, [['G1', 'A1'], ['B4', 'A3']]); // totals 273 vs 1001
  st.active = 'p0';
  st.mods.total = true;
  act(st, 'p0', { type: 'pick', stat: 2 }, 0);
  assert.equal(st.reveal.stat, 'total');
  assert.deepEqual(st.reveal.winners, ['p1']);
  assert.equal(st.reveal.entries.find((e) => e.id === 'p1').value, 1001);
});

function memeGame(code, n = 3) {
  const st = newGame(people(n), { brasil: true }, 0, seeded(8));
  const piles = [[code, 'A1', 'A2', 'A3'], ['B1', 'B2', 'B3'], ['C1', 'C2', 'C3'], ['D1', 'D2', 'D4']].slice(0, n);
  setPiles(st, piles);
  st.active = 'p0';
  st.round = 1;
  // restart the round so the meme check runs
  st.phase = 'reveal';
  st.deadline = 0;
  tick(st, 0, seeded(9));
  return st;
}

test('Caneta Azul: the slowest singer gives a card; the owner being slowest costs nobody', () => {
  const st = memeGame('M1');
  assert.equal(st.phase, 'meme');
  assert.equal(st.meme.code, 'M1');
  assert.deepEqual(player(st, 'p0').pile, ['A1', 'A2', 'A3', 'M1']);
  act(st, 'p0', { type: 'memeGo' }, 10);
  assert.equal(st.meme.stage, 'count');
  assert.equal(act(st, 'p1', { type: 'sing', ms: 100 }, 11), false); // too early
  tick(st, 10 + TIMING.canetaCount);
  assert.equal(st.meme.stage, 'go');
  act(st, 'p0', { type: 'sing', ms: 300 }, 4000);
  act(st, 'p1', { type: 'sing', ms: 900 }, 4000);
  act(st, 'p2', { type: 'sing', ms: 500 }, 4000);
  assert.equal(st.meme.stage, 'result');
  assert.deepEqual(st.meme.result.losers, ['p1']);
  assert.deepEqual(player(st, 'p0').pile, ['A1', 'A2', 'A3', 'M1', 'B1']);

  const st2 = memeGame('M1');
  act(st2, 'p0', { type: 'memeGo' }, 10);
  tick(st2, 10 + TIMING.canetaCount);
  act(st2, 'p0', { type: 'sing', ms: 2000 }, 4000);
  act(st2, 'p1', { type: 'sing', ms: 900 }, 4000);
  act(st2, 'p2', { type: 'sing', ms: 500 }, 4000);
  assert.equal(st2.meme.result.gives.length, 0);
});

test('Biscoito ou Bolacha: everyone who matches the owner gives a card', () => {
  const st = memeGame('M2', 4);
  act(st, 'p0', { type: 'memeGo' }, 10);
  assert.equal(st.meme.stage, 'pick');
  act(st, 'p0', { type: 'cookie', choice: 'bolacha' }, 20);
  act(st, 'p1', { type: 'cookie', choice: 'bolacha' }, 20);
  act(st, 'p2', { type: 'cookie', choice: 'biscoito' }, 20);
  assert.equal(act(st, 'p3', { type: 'cookie', choice: 'pizza' }, 20), false);
  // the view never leaks other people's picks before the result
  assert.equal(JSON.stringify(view(st, 'p3', 20).meme).includes('bolacha'), false);
  act(st, 'p3', { type: 'cookie', choice: 'bolacha' }, 20);
  assert.equal(st.meme.stage, 'result');
  assert.deepEqual(st.meme.result.gives.map((g) => g.from).sort(), ['p1', 'p3']);
  assert.equal(player(st, 'p0').pile.length, 6);
});

test('O Forninho Caiu: everyone puts their top card in the middle', () => {
  const st = memeGame('M3');
  act(st, 'p0', { type: 'memeGo' }, 10);
  assert.equal(st.meme.stage, 'result');
  assert.equal(st.pot.length, 3);
  assert.equal(totalCards(st), 10);
});

test('Tio do Pavê: a laugh means everyone gives; no laugh means the owner gives', () => {
  const st = memeGame('M4');
  act(st, 'p0', { type: 'memeGo' }, 10);
  assert.equal(st.meme.stage, 'joke');
  assert.ok(Number.isInteger(st.meme.joke) && st.meme.joke >= 0 && st.meme.joke < JOKE_COUNT);
  act(st, 'p1', { type: 'laugh', yes: false }, 20);
  act(st, 'p2', { type: 'laugh', yes: true }, 20);
  assert.equal(player(st, 'p0').pile.length, 6);

  const st2 = memeGame('M4');
  act(st2, 'p0', { type: 'memeGo' }, 10);
  act(st2, 'p1', { type: 'laugh', yes: false }, 20);
  act(st2, 'p2', { type: 'laugh', yes: false }, 20);
  assert.equal(player(st2, 'p0').pile.length, 2);
  assert.equal(player(st2, 'p1').pile.length, 4);
});

test('a meme never takes your last card', () => {
  const st = memeGame('M3');
  player(st, 'p1').pile = ['B1'];
  act(st, 'p0', { type: 'memeGo' }, 10);
  assert.deepEqual(player(st, 'p1').pile, ['B1']);
});

test('Sextou and Calculadora set up the next round', () => {
  const st = memeGame('M5');
  act(st, 'p0', { type: 'memeGo' }, 10);
  assert.equal(st.mods.lowest, true);
  tick(st, 10 + timing(st.settings).memeResult + 1);
  assert.equal(st.phase, 'choose');
  const st2 = memeGame('M6');
  act(st2, 'p0', { type: 'memeGo' }, 10);
  assert.equal(st2.mods.total, true);
});

test('views hide other players’ cards', () => {
  const st = newGame(people(3), { brasil: true }, 0, seeded(10));
  const v = view(st, 'p1', 0);
  const text = JSON.stringify(v);
  assert.equal(v.myTop, player(st, 'p1').pile[0]);
  for (const p of st.players) {
    if (p.id === 'p1') continue;
    for (const code of p.pile.slice(0, 3)) {
      if (code !== v.myTop) assert.equal(text.includes(`"${code}"`), false, code);
    }
  }
  assert.equal('pile' in v.players[0], false);
});

test('bots pick sensible stats', () => {
  const sure = () => 0.99;
  assert.equal(bestStat('D3', false, sure), 1); // Saturn: WATE 2000
  assert.equal(bestStat('C5', false, sure), 2); // Elf on the Shelf: SMART 1000
  assert.equal(bestStat('B4', false, sure), 0); // Sandwich: STRENGTH 1000
});

test('whole games with only bots always finish and never lose a card', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const rng = seeded(seed);
    const n = 2 + (seed % 5);
    const length = ['quick', 'normal', 'epic'][seed % 3];
    const st = newGame(people(n, n), { brasil: seed % 2 === 0, length, online: true }, 0, rng);
    const total = totalCards(st);
    let now = 0;
    let steps = 0;
    while (st.phase !== 'over' && steps < 200000) {
      now += 250;
      tick(st, now, rng);
      assert.equal(totalCards(st), total, `seed ${seed}`);
      steps++;
    }
    assert.equal(st.phase, 'over', `seed ${seed} did not finish`);
    assert.ok(st.over.winners.length >= 1 || st.over.reason === 'draw');
    if (length !== 'epic') assert.ok(st.round <= st.maxRounds + 1);
  }
});

test('someone who leaves is played for, and can come back', async () => {
  const { setConnected } = await import('../js/engine.js');
  const st = newGame(people(2), { online: true }, 0, seeded(11));
  setPiles(st, [['A1', 'A2'], ['B1', 'B2']]);
  st.active = 'p0';
  st.phase = 'choose';
  setConnected(st, 'p0', false, 0);
  tick(st, TIMING.chooseAway + 1, seeded(12));
  assert.equal(st.phase, 'reveal');
  setConnected(st, 'p0', true, 100);
  assert.equal(player(st, 'p0').connected, true);
});

test('online human who waits too long gets a stat picked for them', () => {
  const st = newGame(people(2), { online: true }, 0, seeded(13));
  setPiles(st, [['A1', 'A2'], ['B1', 'B2']]);
  st.active = 'p0';
  st.phase = 'reveal';
  st.deadline = 0;
  tick(st, 0, seeded(14));
  assert.equal(st.phase, 'choose');
  assert.ok(st.deadline > 0);
  tick(st, st.deadline + 1, seeded(14));
  assert.equal(st.phase, 'reveal');
});

test('game speed: slow is slower than normal, normal slower than fast, and the default is normal', () => {
  for (const k of ['botMin', 'botMax', 'reveal', 'memeIntro', 'memeResult']) {
    assert.ok(SPEEDS.slow[k] > SPEEDS.normal[k] && SPEEDS.normal[k] > SPEEDS.fast[k], k);
  }
  assert.equal(newGame(people(2), {}, 0, seeded(1)).settings.speed, 'normal');
  assert.equal(newGame(people(2), { speed: 'warp' }, 0, seeded(1)).settings.speed, 'normal');
  for (const speed of ['slow', 'normal', 'fast']) {
    const st = newGame(people(2, 1), { speed }, 0, seeded(3));
    st.active = 'p1';
    st.botAt = null;
    tick(st, 0, seeded(4));
    const T = timing(st.settings);
    assert.ok(st.botAt >= T.botMin && st.botAt <= T.botMax, `${speed} bot think time ${st.botAt}`);
    st.botAt = 0;
    tick(st, 1, seeded(5));
    assert.equal(st.phase, 'reveal');
    assert.equal(st.deadline, 1 + T.reveal);
  }
});
