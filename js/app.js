// STAT ATTACK! Online: screens and glue between the engine, the network and the page.

import { DATA } from './cards.js';
import * as E from './engine.js';
import { Host, Client, makeCode, cleanCode, available } from './net.js';
import { sfx, unlock, isMuted, setMuted } from './sound.js';

const SERIES = DATA.series;
const HEROES = DATA.cards.filter((c) => c.kind === 'hero');
const AVATARS = DATA.cards.filter((c) => c.kind === 'hero' || c.kind === 'joker').map((c) => c.code);
const MAX_PLAYERS = 6;
const cardSrc = (code, size = 'lg') => `assets/cards/${size}/${code}.webp`;
const avatarSrc = (code) => `assets/avatars/${AVATARS.includes(code) ? code : 'A1'}.webp`;
const STAT_COLORS = ['#E53935', '#1E88E5', '#8E24AA'];
// where the three stat rows sit on a card, as % of the card (cards are 63 x 88 mm)
const ROW = { left: (5 / 63) * 100, width: (53 / 63) * 100, height: (7 / 88) * 100, top: [60.2, 68.4, 76.6].map((v) => (v / 88) * 100) };

// ---------- tiny DOM helper (always textContent, never innerHTML) ----------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const app = document.getElementById('app');
const randomOf = (arr) => arr[Math.floor(Math.random() * arr.length)];
const newId = () => 'u' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
const cleanName = (n) => String(n ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);

// ---------- who I am (kept on this device) ----------

const profile = {
  name: cleanName(localStorage.getItem('sa-name') || ''),
  avatar: AVATARS.includes(localStorage.getItem('sa-avatar')) ? localStorage.getItem('sa-avatar') : randomOf(HEROES).code,
  id: sessionStorage.getItem('sa-id') || newId(),
};
sessionStorage.setItem('sa-id', profile.id);
localStorage.setItem('sa-avatar', profile.avatar);
function saveProfile() {
  localStorage.setItem('sa-name', profile.name);
  localStorage.setItem('sa-avatar', profile.avatar);
}

// ---------- app state ----------

const S = {
  mode: null, // 'solo' | 'host' | 'client'
  code: null,
  net: null,
  lobby: null, // {members, settings, hostId, open}
  game: null, // engine state (solo and host only)
  view: null, // what I can see of the game
  viewAt: 0,
  loop: null,
  screen: null,
};

const defaultSettings = () => ({
  brasil: localStorage.getItem('sa-brasil') !== '0',
  length: ['quick', 'normal', 'epic'].includes(localStorage.getItem('sa-length')) ? localStorage.getItem('sa-length') : 'quick',
});

// ---------- small UI pieces ----------

function toast(text, ms = 2600) {
  const t = h('div', { class: 'toast', role: 'status', text });
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, ms);
}

function modal(content, { onClose, cls = '' } = {}) {
  const back = h('div', { class: 'modal-back ' + cls });
  const box = h('div', { class: 'modal', role: 'dialog' }, content);
  back.append(box);
  const close = () => { back.remove(); onClose?.(); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  return close;
}

function confirmBox(text, yes, onYes) {
  const close = modal([
    h('p', { class: 'modal-text', text }),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-ghost', text: 'No', onclick: () => close() }),
      h('button', { class: 'btn btn-red', text: yes, onclick: () => { close(); onYes(); } })),
  ]);
}

function btn(text, onclick, cls = '') {
  return h('button', { class: 'btn ' + cls, onclick: (e) => { unlock(); sfx.tap(); onclick(e); } }, text);
}

function avatarImg(code, cls = 'avatar') {
  return h('img', { class: cls, src: avatarSrc(code), alt: '', draggable: 'false' });
}

function muteButton() {
  const b = h('button', { class: 'icon-btn', 'aria-label': 'Sound on or off' });
  const draw = () => { b.textContent = isMuted() ? '🔇' : '🔊'; };
  b.addEventListener('click', () => { setMuted(!isMuted()); unlock(); draw(); });
  draw();
  return b;
}

function cardEl(code, { size = 'lg', hl = null, cls = '' } = {}) {
  const c = E.card(code);
  const wrap = h('div', { class: 'card ' + cls },
    h('img', { src: cardSrc(code, size), alt: c ? c.name : 'card', draggable: 'false' }));
  const rows = hl === 'total' ? [0, 1, 2] : hl == null ? [] : [hl];
  for (const r of rows) {
    wrap.append(h('div', { class: 'hl', style: { top: ROW.top[r] + '%', left: ROW.left + '%', width: ROW.width + '%', height: ROW.height + '%' } }));
  }
  return wrap;
}

function show(screenEl, name) {
  const same = S.screen === name;
  const y = window.scrollY;
  if (same) screenEl.classList.add('no-anim');
  app.replaceChildren(screenEl);
  S.screen = name;
  window.scrollTo(0, same ? y : 0);
}

function confetti(ms = 3500) {
  const cv = h('canvas', { class: 'confetti' });
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  const W = (cv.width = innerWidth * devicePixelRatio);
  const H = (cv.height = innerHeight * devicePixelRatio);
  const cols = ['#FFD84D', '#FF5C8A', '#4DD0E1', '#7CFC6A', '#B388FF', '#FF9F43'];
  const bits = Array.from({ length: 160 }, () => ({
    x: Math.random() * W, y: -Math.random() * H * 0.6, r: (4 + Math.random() * 6) * devicePixelRatio,
    vx: (Math.random() - 0.5) * 3, vy: (2 + Math.random() * 4) * devicePixelRatio, a: Math.random() * 6, c: randomOf(cols),
  }));
  const start = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.a += 0.1;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.fillStyle = b.c;
      ctx.fillRect(-b.r, -b.r / 2, b.r * 2, b.r); ctx.restore();
    }
    if (t - start < ms) requestAnimationFrame(frame); else cv.remove();
  })(start);
}

// ---------- HOME ----------

function homeScreen() {
  leaveRoom(true);
  const nameInput = h('input', { class: 'name-input', maxlength: 14, placeholder: 'Your name', value: profile.name, autocomplete: 'off', 'aria-label': 'Your name' });
  nameInput.addEventListener('input', () => { profile.name = cleanName(nameInput.value); saveProfile(); });
  const av = h('button', { class: 'avatar-btn', 'aria-label': 'Choose your character', onclick: () => avatarPicker((code) => { profile.avatar = code; saveProfile(); av.replaceChildren(avatarImg(code, 'avatar big'), h('span', { class: 'avatar-edit', text: '✎' })); }) },
    avatarImg(profile.avatar, 'avatar big'), h('span', { class: 'avatar-edit', text: '✎' }));

  const needName = (next) => () => {
    if (!profile.name) {
      nameInput.focus();
      nameInput.classList.remove('shake'); void nameInput.offsetWidth; nameInput.classList.add('shake');
      toast('Type your name first!');
      return;
    }
    next();
  };

  const rejoin = cleanCode(sessionStorage.getItem('sa-room') || '');
  const fan = h('div', { class: 'fan' },
    cardEl('C6', { size: 'sm', cls: 'f1' }), cardEl('back', { size: 'sm', cls: 'f2' }), cardEl('E8', { size: 'sm', cls: 'f3' }));

  show(h('div', { class: 'screen home' },
    h('div', { class: 'top-right' }, muteButton()),
    fan,
    h('h1', { class: 'logo' }, 'STAT ATTACK!'),
    h('div', { class: 'logo-sub', text: 'ONLINE' }),
    h('div', { class: 'profile' }, av, nameInput),
    rejoin ? h('div', { class: 'panel rejoin' }, h('p', { text: `You were playing in room ${rejoin}.` }),
      btn(`Rejoin room ${rejoin}`, needName(() => joinRoom(rejoin)), 'btn-green')) : null,
    h('div', { class: 'menu' },
      btn('Play with friends', needName(() => friendsScreen(S.pendingRoom || '')), 'btn-big btn-gold'),
      btn('Play vs computer', needName(soloLobby), 'btn-big btn-blue'),
      h('div', { class: 'row' },
        btn('Cards', collectionScreen, 'btn-pink'),
        btn('How to play', rulesScreen, 'btn-green'))),
    h('div', { class: 'credit', text: 'Cards and characters invented by a very creative 8-year-old.' }),
  ), 'home');
}

function avatarPicker(onPick) {
  const grid = h('div', { class: 'avatar-grid' });
  let close;
  for (const code of AVATARS) {
    grid.append(h('button', { class: 'avatar-pick', 'aria-label': E.card(code).name, onclick: () => { sfx.tap(); onPick(code); close(); } },
      avatarImg(code), h('span', { text: E.card(code).name })));
  }
  close = modal([h('h2', { text: 'Pick your character' }), grid], { cls: 'wide' });
}

// ---------- PLAY WITH FRIENDS ----------

function friendsScreen(prefill = '') {
  const input = h('input', { class: 'code-input', maxlength: 4, placeholder: 'CODE', value: prefill, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Room code' });
  input.addEventListener('input', () => { const v = cleanCode(input.value); if (v !== input.value) input.value = v; });
  const join = () => {
    const code = cleanCode(input.value);
    if (code.length !== 4) { toast('A room code has 4 letters'); input.focus(); return; }
    joinRoom(code);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  show(h('div', { class: 'screen friends' },
    h('div', { class: 'top-bar' }, btn('◀ Back', homeScreen, 'btn-small btn-ghost'), muteButton()),
    h('h2', { class: 'title', text: 'Play with friends' }),
    h('div', { class: 'panel' },
      h('h3', { text: 'Start a new room' }),
      h('p', { text: 'You get a code to send to your friends.' }),
      btn('Create a room', () => createRoom(), 'btn-big btn-gold')),
    h('div', { class: 'or', text: 'or' }),
    h('div', { class: 'panel' },
      h('h3', { text: 'Join a friend' }),
      h('p', { text: 'Type the 4-letter code your friend gave you.' }),
      input,
      btn('Join', join, 'btn-big btn-blue')),
  ), 'friends');
  if (prefill) input.focus();
}

function waitingScreen(text, onCancel) {
  show(h('div', { class: 'screen waiting' },
    h('div', { class: 'spinner' }), h('p', { class: 'big-text', text }),
    btn('Cancel', onCancel, 'btn-ghost')), 'waiting');
}

function errorScreen(title, text, actions) {
  leaveRoom(true);
  show(h('div', { class: 'screen waiting' },
    h('div', { class: 'big-emoji', text: '😬' }),
    h('h2', { class: 'title', text: title }),
    h('p', { class: 'big-text', text }),
    h('div', { class: 'menu' }, actions)), 'error');
}

// ---------- hosting a room ----------

const me = () => ({ id: profile.id, name: profile.name || 'Player', avatar: profile.avatar, bot: false, connected: true });

function createRoom(tries = 0) {
  if (!available()) {
    errorScreen('Online play is not working', 'This browser could not load the online part of the game.', [btn('Play vs computer', soloLobby, 'btn-blue'), btn('Menu', homeScreen, 'btn-ghost')]);
    return;
  }
  leaveRoom(true);
  const code = makeCode();
  S.mode = 'host';
  S.code = code;
  S.lobby = { members: [me()], settings: defaultSettings(), hostId: profile.id, open: false };
  S.game = null;
  S.view = null;
  const host = new Host(code, {
    onOpen: () => { if (S.net !== host) return; S.lobby.open = true; lobbyScreen(); },
    onError: (kind) => {
      if (S.net !== host) return;
      if (kind === 'taken' && tries < 4) { host.close(); S.net = null; createRoom(tries + 1); return; }
      if (!S.lobby.open || kind === 'network') {
        if (S.game) { toast('Lost the internet connection…', 4000); return; }
        errorScreen('Could not open a room', 'The online game service did not answer. Check the internet and try again.',
          [btn('Try again', () => createRoom(), 'btn-gold'), btn('Play vs computer', soloLobby, 'btn-blue'), btn('Menu', homeScreen, 'btn-ghost')]);
      }
    },
    onHello: (id, msg) => hostHello(id, msg),
    onJoined: (id) => { hostSendState(id); if (!S.game) { broadcastLobby(); if (S.screen === 'lobby') lobbyScreen(); } },
    onMessage: (id, msg) => hostMessage(id, msg),
    onLeave: (id) => hostLeave(id),
  });
  S.net = host;
  host.start();
  waitingScreen('Opening your room…', homeScreen);
  startLoop();
}

function hostHello(id, msg) {
  const name = cleanName(msg.name) || 'Player';
  const avatar = AVATARS.includes(msg.avatar) ? msg.avatar : 'A1';
  if (id === profile.id) return 'other';
  if (S.game) {
    const p = E.player(S.game, id);
    if (!p) return 'started';
    E.setConnected(S.game, id, true, Date.now());
    const m = S.lobby.members.find((x) => x.id === id);
    if (m) m.connected = true;
    toast(`${p.name} is back!`);
    sync();
    return true;
  }
  const existing = S.lobby.members.find((x) => x.id === id);
  if (existing) { Object.assign(existing, { name, avatar, connected: true }); return true; }
  if (S.lobby.members.length >= MAX_PLAYERS) return 'full';
  S.lobby.members.push({ id, name, avatar, bot: false, connected: true });
  sfx.join();
  return true;
}

function hostLeave(id) {
  if (S.game) {
    const p = E.player(S.game, id);
    if (p) { E.setConnected(S.game, id, false, Date.now()); toast(`${p.name} left. The computer plays for them.`); sync(); }
    const m = S.lobby.members.find((x) => x.id === id);
    if (m) m.connected = false;
  } else {
    S.lobby.members = S.lobby.members.filter((x) => x.id !== id);
    broadcastLobby();
    if (S.screen === 'lobby') lobbyScreen();
  }
}

function hostMessage(id, msg) {
  if (msg.t === 'act' && S.game && msg.a && typeof msg.a === 'object') {
    if (E.act(S.game, id, msg.a, Date.now())) sync();
  }
}

function publicLobby() {
  return { members: S.lobby.members.map(({ id, name, avatar, bot, connected }) => ({ id, name, avatar, bot, connected })),
    settings: S.lobby.settings, hostId: S.lobby.hostId, code: S.code };
}

function broadcastLobby() {
  if (S.mode !== 'host' || !S.net) return;
  const lobby = publicLobby();
  for (const m of S.lobby.members) if (!m.bot && m.id !== profile.id) S.net.send(m.id, { t: 'lobby', lobby });
}

function hostSendState(id) {
  if (S.game) S.net.send(id, { t: 'view', view: E.view(S.game, id, Date.now()) });
  else S.net.send(id, { t: 'lobby', lobby: publicLobby() });
}

// after any change to the game: send everyone their own view and redraw mine
function sync() {
  if (!S.game) return;
  const now = Date.now();
  if (S.mode === 'host' && S.net) {
    for (const p of S.game.players) if (!p.bot && p.id !== profile.id && p.connected) S.net.send(p.id, { t: 'view', view: E.view(S.game, p.id, now) });
  }
  gotView(E.view(S.game, profile.id, now));
}

function startLoop() {
  clearInterval(S.loop);
  S.loop = setInterval(() => {
    if (S.game && (S.mode === 'host' || S.mode === 'solo') && E.tick(S.game, Date.now())) sync();
  }, 150);
}

function leaveRoom(quiet) {
  if (!quiet) sessionStorage.removeItem('sa-room');
  clearInterval(S.loop);
  S.loop = null;
  if (S.net) { try { S.net.close(); } catch (e) { /* ignore */ } }
  S.net = null;
  S.mode = null;
  S.game = null;
  S.view = null;
  S.lobby = null;
  S.code = null;
  closeOverlays();
  if (!quiet) homeScreen();
}

// ---------- playing against the computer ----------

function soloLobby() {
  leaveRoom(true);
  S.mode = 'solo';
  S.lobby = { members: [me()], settings: defaultSettings(), hostId: profile.id, open: true };
  addBot(); addBot();
  startLoop();
  lobbyScreen();
}

function addBot() {
  const used = new Set(S.lobby.members.map((m) => m.id));
  const faces = new Set(S.lobby.members.map((m) => m.avatar));
  const pick = E.BOTS.find(([code]) => !used.has('bot_' + code) && !faces.has(code)) || E.BOTS.find(([code]) => !used.has('bot_' + code));
  if (!pick || S.lobby.members.length >= MAX_PLAYERS) return;
  S.lobby.members.push({ id: 'bot_' + pick[0], name: pick[1], avatar: pick[0], bot: true, connected: true });
}

// ---------- joining a friend's room ----------

function joinRoom(code) {
  if (!available()) {
    errorScreen('Online play is not working', 'This browser could not load the online part of the game.', [btn('Menu', homeScreen, 'btn-ghost')]);
    return;
  }
  leaveRoom(true);
  S.mode = 'client';
  S.code = code;
  let reconnecting = null;
  const client = new Client(code, { clientId: profile.id, name: profile.name, avatar: profile.avatar }, {
    onMessage: (msg) => {
      if (S.net !== client) return;
      if (msg.t === 'lobby' && msg.lobby) { S.lobby = msg.lobby; S.view = null; closeOverlays(); lobbyScreen(); }
      else if (msg.t === 'view' && msg.view) gotView(msg.view);
      else if (msg.t === 'refused') {
        sessionStorage.removeItem('sa-room');
        const why = { full: 'That room is full (6 players max).', started: 'That game has already started. Ask your friend to start a new one!', kicked: 'The host removed you from the room.' }[msg.why] || 'The room said no.';
        errorScreen('Could not join', why, [btn('Back', () => friendsScreen(), 'btn-gold')]);
      }
    },
    onError: (kind) => {
      if (S.net !== client) return;
      sessionStorage.removeItem('sa-room');
      if (kind === 'noroom') errorScreen('Room not found', `There is no room called ${code}. Check the code with your friend.`, [btn('Try again', () => friendsScreen(code), 'btn-gold'), btn('Menu', homeScreen, 'btn-ghost')]);
      else errorScreen('Could not connect', 'The online game service did not answer. Check the internet and try again.', [btn('Try again', () => joinRoom(code), 'btn-gold'), btn('Menu', homeScreen, 'btn-ghost')]);
    },
    onLost: () => { if (!reconnecting) { reconnecting = h('div', { class: 'reconnect', text: 'Reconnecting…' }); document.body.append(reconnecting); } },
    onBack: () => { reconnecting?.remove(); reconnecting = null; },
    onEnded: (why) => {
      reconnecting?.remove(); reconnecting = null;
      if (S.net !== client) return;
      sessionStorage.removeItem('sa-room');
      errorScreen(why === 'lost' ? 'Lost the game' : 'Game over', why === 'lost' ? 'We lost the connection to the room.' : 'The host closed the room.', [btn('Menu', homeScreen, 'btn-gold')]);
    },
  });
  S.net = client;
  sessionStorage.setItem('sa-room', code);
  client.start();
  waitingScreen(`Joining room ${code}…`, homeScreen);
}

function sendAct(a) {
  unlock();
  if (S.mode === 'client') S.net?.send({ t: 'act', a });
  else if (S.game && E.act(S.game, profile.id, a, Date.now())) sync();
}

// ---------- LOBBY ----------

function lobbyScreen() {
  const L = S.lobby;
  if (!L) return;
  const amHost = S.mode !== 'client';
  const humans = L.members.filter((m) => !m.bot).length;

  const list = h('div', { class: 'players' });
  for (const m of L.members) {
    list.append(h('div', { class: 'player-row' + (m.id === profile.id ? ' me' : '') },
      avatarImg(m.avatar),
      h('span', { class: 'pname', text: m.name + (m.id === profile.id ? ' (you)' : '') }),
      m.id === L.hostId ? h('span', { class: 'tag tag-gold', text: 'HOST' }) : null,
      m.bot ? h('span', { class: 'tag', text: 'COMPUTER' }) : null,
      amHost && m.id !== profile.id ? h('button', { class: 'icon-btn small', 'aria-label': 'Remove ' + m.name, text: '✕', onclick: () => {
        if (!m.bot && S.net) S.net.kick(m.id);
        L.members = L.members.filter((x) => x.id !== m.id);
        broadcastLobby(); lobbyScreen();
      } }) : null));
  }
  for (let i = L.members.length; i < (S.mode === 'solo' ? 2 : 2); i++) {
    list.append(h('div', { class: 'player-row empty', text: S.mode === 'solo' ? 'Add a computer player' : 'Waiting for a friend…' }));
  }

  const setting = (label, key, options) => h('div', { class: 'setting' },
    h('div', { class: 'setting-label', text: label }),
    h('div', { class: 'seg' }, options.map(([val, text]) => h('button', {
      class: 'seg-btn' + (L.settings[key] === val ? ' on' : ''), disabled: !amHost,
      onclick: () => { sfx.tap(); L.settings[key] = val; localStorage.setItem('sa-' + key, typeof val === 'boolean' ? (val ? '1' : '0') : val); broadcastLobby(); lobbyScreen(); },
    }, text))));

  const settings = h('div', { class: 'panel settings' },
    setting('Game length', 'length', [['quick', 'Quick · 15 rounds'], ['normal', 'Normal · 30'], ['epic', 'Epic · win every card']]),
    setting('Modo Brasil meme cards 🇧🇷', 'brasil', [[true, 'On'], [false, 'Off']]));

  let codeBox = null;
  if (S.mode !== 'solo') {
    const link = `${location.origin}${location.pathname}?room=${S.code}`;
    codeBox = h('div', { class: 'panel code-box' },
      h('div', { class: 'code-label', text: 'ROOM CODE' }),
      h('div', { class: 'code-big', text: S.code }),
      h('p', { text: amHost ? 'Your friends open the game, tap “Play with friends” and type this code.' : 'You are in! Waiting for the host to start the game.' }),
      amHost ? btn('Share the link', async () => {
        try {
          if (navigator.share) await navigator.share({ title: 'STAT ATTACK!', text: `Join my STAT ATTACK! game. Room code: ${S.code}`, url: link });
          else { await navigator.clipboard.writeText(link); toast('Link copied! Paste it to your friends.'); }
        } catch (e) { /* they closed the share sheet */ }
      }, 'btn-small btn-blue') : null);
  }

  const canStart = L.members.length >= 2;
  const actions = amHost
    ? h('div', { class: 'menu' },
      L.members.length < MAX_PLAYERS ? btn('+ Add a computer player', () => { addBot(); broadcastLobby(); lobbyScreen(); }, 'btn-ghost') : null,
      h('button', { class: 'btn btn-big btn-gold' + (canStart ? '' : ' disabled'), onclick: () => {
        unlock();
        if (!canStart) { toast(S.mode === 'solo' ? 'Add a computer player first' : 'Wait for a friend, or add a computer player'); return; }
        startGame();
      } }, 'START!'))
    : h('div', { class: 'menu' }, h('div', { class: 'waiting-host' }, h('div', { class: 'spinner small' }), 'Waiting for the host to press START…'));

  show(h('div', { class: 'screen lobby' },
    h('div', { class: 'top-bar' },
      btn(amHost && S.mode === 'host' ? '◀ Close room' : '◀ Leave', () => leaveRoom(false), 'btn-small btn-ghost'),
      muteButton()),
    h('h2', { class: 'title', text: S.mode === 'solo' ? 'Play vs computer' : 'Game room' }),
    codeBox,
    h('div', { class: 'panel' }, h('h3', { text: `Players (${L.members.length}/${MAX_PLAYERS})` }), list),
    settings,
    actions,
    S.mode === 'host' && humans > 1 ? h('p', { class: 'hint', text: 'Keep this screen open while you play: your device runs the game for everyone.' }) : null,
  ), 'lobby');
}

function startGame() {
  const L = S.lobby;
  L.members = L.members.filter((m) => m.bot || m.connected);
  const players = L.members.map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, bot: m.bot }));
  S.game = E.newGame(players, { ...L.settings, online: S.mode === 'host' }, Date.now());
  preload();
  sfx.fanfare();
  sync();
}

let preloaded = false;
function preload() {
  if (preloaded) return;
  preloaded = true;
  const codes = DATA.cards.map((c) => c.code);
  codes.forEach((c) => { new Image().src = cardSrc(c, 'sm'); });
  setTimeout(() => codes.forEach((c) => { new Image().src = cardSrc(c, 'lg'); }), 2500);
}

// ---------- THE GAME ----------

let G = null; // references to the game screen's parts

function gameScreen() {
  const exit = h('button', { class: 'icon-btn', 'aria-label': 'Leave the game', text: '✕', onclick: () => {
    confirmBox(S.mode === 'host' ? 'Leave the game? It ends for everyone.' : 'Leave the game?', 'Leave', () => leaveRoom(false));
  } });
  G = {
    round: h('div', { class: 'round' }),
    code: h('div', { class: 'room-code' }),
    opps: h('div', { class: 'opps' }),
    banner: h('div', { class: 'banner' }),
    mods: h('div', { class: 'mods' }),
    cardBox: h('div', { class: 'mycard-box' }),
    stats: h('div', { class: 'stat-btns' }),
    info: h('div', { class: 'my-info' }),
    timer: h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })),
    overlay: h('div', { class: 'overlay hidden' }),
    overlayKey: null,
    cardCode: null,
  };
  G.root = h('div', { class: 'screen game' },
    h('div', { class: 'game-top' }, exit, G.round, G.code, muteButton()),
    G.opps,
    h('div', { class: 'table' },
      h('div', { class: 'table-card' }, G.cardBox),
      h('div', { class: 'table-side' }, G.banner, G.mods, G.stats, G.info, G.timer)),
    G.overlay);
  show(G.root, 'game');
}

function nameOf(id) {
  if (id === profile.id) return 'You';
  return S.view?.players.find((p) => p.id === id)?.name || '???';
}

let lastPhaseKey = '';
function gotView(v) {
  const prev = S.view;
  S.view = v;
  S.viewAt = performance.now();
  if (S.screen !== 'game' || !G) gameScreen();
  // little sounds for things happening
  const key = `${v.phase}:${v.round}:${v.meme?.stage || ''}:${v.active}`;
  if (key !== lastPhaseKey) {
    lastPhaseKey = key;
    if (v.phase === 'choose' && v.active === profile.id && prev?.active !== profile.id) sfx.turn();
    else if (v.phase === 'choose' && v.active === profile.id && prev?.phase !== 'choose') sfx.turn();
  }
  renderGame(v);
}

function renderGame(v) {
  const myP = v.players.find((p) => p.id === profile.id);
  G.round.textContent = v.maxRounds ? `ROUND ${Math.min(v.round, v.maxRounds)}/${v.maxRounds}` : `ROUND ${v.round}`;
  G.code.textContent = S.mode === 'client' || S.mode === 'host' ? S.code || '' : '';

  // players strip
  G.opps.replaceChildren(...v.players.map((p) => h('div', {
    class: 'opp' + (p.id === v.active && v.phase === 'choose' ? ' active' : '') + (p.out ? ' out' : '') + (p.id === profile.id ? ' me' : '') + (!p.connected ? ' away' : ''),
  }, avatarImg(p.avatar),
  h('div', { class: 'opp-name', text: p.id === profile.id ? 'You' : p.name }),
  h('div', { class: 'opp-count' }, h('span', { class: 'mini-card' }), String(p.count)),
  p.out ? h('div', { class: 'opp-tag', text: 'OUT' }) : !p.connected ? h('div', { class: 'opp-tag', text: 'AWAY' }) : p.bot ? h('div', { class: 'opp-tag bot', text: 'CPU' }) : null)));

  // my card
  const iAmOut = !myP || myP.count === 0;
  const myTurn = v.phase === 'choose' && v.active === profile.id && !iAmOut;
  if (v.myTop && v.myTop !== G.cardCode) {
    G.cardCode = v.myTop;
    G.cardBox.replaceChildren(cardEl(v.myTop, { cls: 'mycard deal' }));
  } else if (!v.myTop && iAmOut && G.cardCode !== 'out') {
    G.cardCode = 'out';
    G.cardBox.replaceChildren(h('div', { class: 'out-box' }, h('div', { class: 'big-emoji', text: '😵' }), h('p', { text: 'You ran out of cards!' }), h('p', { class: 'small', text: 'Watch the others finish the game.' })));
  }
  const cardNode = G.cardBox.querySelector('.card');
  if (cardNode) {
    cardNode.querySelectorAll('.hot').forEach((n) => n.remove());
    cardNode.classList.toggle('my-turn', myTurn);
    if (myTurn && !v.mods.total) {
      [0, 1, 2].forEach((i) => cardNode.append(h('button', { class: 'hot', 'aria-label': E.STAT_NAMES[i],
        style: { top: ROW.top[i] + '%', left: ROW.left + '%', width: ROW.width + '%', height: ROW.height + '%' },
        onclick: () => { sfx.pick(); sendAct({ type: 'pick', stat: i }); } })));
    }
  }

  // banner + modifiers
  const activeName = nameOf(v.active);
  if (iAmOut && v.phase !== 'over') G.banner.textContent = 'You are out. Watching…';
  else if (v.phase === 'choose') G.banner.textContent = myTurn ? (v.mods.total ? 'Your turn! Add them up!' : 'Your turn! Pick a stat') : `${activeName} is picking…`;
  else if (v.phase === 'meme') G.banner.textContent = 'Meme card!';
  else if (v.phase === 'reveal') G.banner.textContent = 'Showdown!';
  else G.banner.textContent = 'Game over';
  G.banner.classList.toggle('mine', myTurn);
  const mods = [];
  if (v.mods.lowest) mods.push(h('div', { class: 'mod mod-lowest' }, '🎉 SEXTOU! The LOWEST number wins this round'));
  if (v.mods.total) mods.push(h('div', { class: 'mod mod-total' }, '🧮 CALCULADORA! Add up all 3 stats this round'));
  if (v.pot > 0) mods.push(h('div', { class: 'mod mod-pot' }, `🃏 ${v.pot} card${v.pot === 1 ? '' : 's'} in the middle for the next winner`));
  G.mods.replaceChildren(...mods);

  // stat buttons (big, for small fingers)
  if (v.myTop && E.card(v.myTop)?.kind === 'hero') {
    const c = E.card(v.myTop);
    if (v.mods.total) {
      G.stats.replaceChildren(h('button', { class: 'stat-btn total', disabled: !myTurn,
        onclick: () => { sfx.pick(); sendAct({ type: 'pick', stat: 0 }); } },
      h('span', { class: 'stat-name', text: 'ADD THEM UP!' }), h('span', { class: 'stat-val', text: String(E.totalStat(v.myTop)) })));
    } else {
      G.stats.replaceChildren(...[0, 1, 2].map((i) => h('button', { class: 'stat-btn', disabled: !myTurn, style: { '--c': STAT_COLORS[i] },
        onclick: () => { sfx.pick(); sendAct({ type: 'pick', stat: i }); } },
      h('span', { class: 'stat-name', text: E.STAT_NAMES[i] }), h('span', { class: 'stat-val', text: c.stats[i] }))));
    }
  } else if (v.myTop && E.isJoker(v.myTop)) {
    G.stats.replaceChildren(...[0, 1, 2].map((i) => h('button', { class: 'stat-btn', disabled: !myTurn, style: { '--c': STAT_COLORS[i] },
      onclick: () => { sfx.pick(); sendAct({ type: 'pick', stat: i }); } },
    h('span', { class: 'stat-name', text: E.STAT_NAMES[i] }), h('span', { class: 'stat-val', text: '???' }))));
  } else G.stats.replaceChildren();
  G.stats.classList.toggle('my-turn', myTurn);
  G.info.textContent = iAmOut ? '' : `You have ${myP.count} card${myP.count === 1 ? '' : 's'}${v.myTop && E.isJoker(v.myTop) ? ' · JOKER! Heads it wins, tails it loses' : ''}`;

  // overlays
  if (v.phase === 'reveal') renderReveal(v);
  else if (v.phase === 'meme') renderMeme(v);
  else if (v.phase === 'over') renderOver(v);
  else closeOverlays();
}

function closeOverlays() {
  if (!G) return;
  G.overlay.classList.add('hidden');
  G.overlay.replaceChildren();
  G.overlayKey = null;
}

function openOverlay(key, build) {
  if (G.overlayKey === key) return false;
  G.overlayKey = key;
  G.overlay.replaceChildren(build());
  G.overlay.classList.remove('hidden');
  G.overlay.scrollTop = 0;
  return true;
}

// ---------- showdown ----------

function renderReveal(v) {
  const r = v.reveal;
  const fresh = openOverlay('reveal-' + r.round, () => {
    const statTitle = r.total ? 'ADD THEM UP!' : E.STAT_NAMES[r.stat];
    const cards = h('div', { class: 'rv-cards n' + r.entries.length });
    r.entries.forEach((e, idx) => {
      const p = v.players.find((x) => x.id === e.id);
      const win = r.winners.includes(e.id) && !r.draw;
      const c = E.card(e.code);
      let val;
      if (e.joker) val = h('div', { class: 'rv-val coin ' + e.coin }, e.coin === 'heads' ? 'HEADS! 🎉' : 'TAILS 😭');
      else if (e.meme) val = h('div', { class: 'rv-val', text: '—' });
      else val = h('div', { class: 'rv-val', text: r.total ? String(e.value) : c.stats[r.stat] });
      cards.append(h('div', { class: 'rv-card' + (win ? ' win' : '') + (r.draw && r.winners.includes(e.id) ? ' tie' : ''), style: { '--d': idx * 0.18 + 's' } },
        h('div', { class: 'rv-name' }, avatarImg(p?.avatar), h('span', { text: e.id === profile.id ? 'You' : p?.name || '?' })),
        cardEl(e.code, { size: 'sm', hl: e.joker || e.meme ? null : r.total ? 'total' : r.stat }),
        val,
        win ? h('div', { class: 'crown', text: '👑' }) : null));
    });
    let result;
    if (r.draw) result = r.winners.length ? `DRAW! ${r.pot} cards go in the middle` : `Nobody wins! ${r.pot} cards go in the middle`;
    else {
      const w = r.winners[0];
      result = `${w === profile.id ? 'YOU WIN' : nameOf(w).toUpperCase() + ' WINS'} ${r.won} CARDS!`;
    }
    const joker = r.entries.find((e) => e.joker);
    const nextBtn = h('button', { class: 'btn btn-gold btn-next', onclick: () => { sfx.tap(); nextBtn.disabled = true; nextBtn.textContent = 'Waiting…'; sendAct({ type: 'next' }); } }, 'NEXT ▶');
    return h('div', { class: 'reveal' },
      h('div', { class: 'rv-head' },
        h('div', { class: 'rv-who', text: `${nameOf(r.chooser)} picked` }),
        h('div', { class: 'rv-stat', text: statTitle }),
        r.lowest ? h('div', { class: 'rv-flag', text: 'SEXTOU! LOWEST WINS' }) : null),
      cards,
      joker ? h('div', { class: 'rv-joker', text: `The Joker flipped a coin: ${joker.coin === 'heads' ? 'HEADS, the Joker wins!' : 'TAILS, the Joker loses!'}` }) : null,
      h('div', { class: 'rv-result' + (r.draw ? ' draw' : r.winners[0] === profile.id ? ' mine' : '') }, result,
        !r.draw && r.fromPot ? h('small', { text: ` (with ${r.fromPot} from the middle)` }) : null),
      h('div', { class: 'rv-foot' }, nextBtn, h('div', { class: 'timer' }, h('div', { class: 'timer-fill' }))));
  });
  if (fresh) {
    sfx.flip();
    setTimeout(() => {
      if (r.entries.some((e) => e.joker)) sfx.coin();
      if (r.draw) sfx.draw();
      else if (r.winners[0] === profile.id) sfx.win();
      else if (r.entries.some((e) => e.id === profile.id)) sfx.lose();
    }, 500 + r.entries.length * 180);
  }
  const btnNext = G.overlay.querySelector('.btn-next');
  if (btnNext && v.ready.includes(profile.id)) {
    btnNext.disabled = true;
    const waitingFor = v.players.filter((p) => !p.bot && p.connected && !p.out && !v.ready.includes(p.id)).length;
    btnNext.textContent = waitingFor ? `Waiting for ${waitingFor} more…` : 'Waiting…';
  }
}

// ---------- meme cards ----------

function renderMeme(v) {
  const m = v.meme;
  const owner = m.owner;
  const ownerName = nameOf(owner);
  const mine = owner === profile.id;
  const myP = v.players.find((p) => p.id === profile.id);
  const playing = myP && myP.count > 0;
  const c = E.card(m.code);
  const key = `meme-${m.code}-${owner}-${m.stage}-${v.round}`;
  const answeredRow = () => h('div', { class: 'answered' }, v.players.filter((p) => p.count > 0 && (m.kind !== 'pave' || p.id !== owner)).map((p) =>
    h('div', { class: 'ans' + (m.answered.includes(p.id) ? ' done' : '') }, avatarImg(p.avatar), h('span', { text: p.id === profile.id ? 'You' : p.name }))));

  const fresh = openOverlay(key, () => {
    const head = h('div', { class: 'meme-head' },
      h('div', { class: 'meme-flag', text: 'MODO BRASIL 🇧🇷' }),
      h('div', { class: 'meme-title', text: c.name }),
      h('div', { class: 'meme-who', text: mine ? 'You found a meme card!' : `${ownerName} found a meme card!` }));
    const body = h('div', { class: 'meme-body' });
    const side = h('div', { class: 'meme-card' }, cardEl(m.code, { size: 'lg' }));
    const panel = h('div', { class: 'meme-panel' });
    body.append(side, panel);

    if (m.stage === 'intro') {
      panel.append(h('p', { class: 'meme-action', text: c.action }),
        mine ? btn('GO!', () => sendAct({ type: 'memeGo' }), 'btn-big btn-gold') : h('p', { class: 'meme-wait', text: 'Get ready…' }),
        h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    } else if (m.stage === 'count') {
      panel.append(h('p', { class: 'meme-action', text: 'Get ready to sing!' }), h('div', { class: 'countdown', text: '3' }));
    } else if (m.stage === 'go') {
      const goShown = performance.now();
      if (playing) {
        const b = h('button', { class: 'btn btn-big btn-sing', onclick: () => {
          const ms = performance.now() - goShown;
          b.disabled = true;
          b.textContent = `You sang in ${(ms / 1000).toFixed(2)}s!`;
          sfx.sing();
          sendAct({ type: 'sing', ms });
        } }, '🎤 SING! Caneta azul, azul caneta!');
        panel.append(b);
      } else panel.append(h('p', { class: 'meme-action', text: 'Everyone is singing!' }));
      panel.append(h('p', { class: 'small', text: 'The slowest singer gives a card!' }), answeredRow());
    } else if (m.stage === 'pick') {
      if (playing) {
        const choose = (choice) => () => { sfx.pick(); panel.querySelectorAll('.cookie').forEach((b) => { b.disabled = true; }); sendAct({ type: 'cookie', choice }); };
        panel.append(h('p', { class: 'meme-action', text: 'BISCOITO or BOLACHA? Pick one!' }),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-big cookie biscoito', onclick: choose('biscoito') }, '🍪 BISCOITO!'),
            h('button', { class: 'btn btn-big cookie bolacha', onclick: choose('bolacha') }, '🍪 BOLACHA!')));
      } else panel.append(h('p', { class: 'meme-action', text: 'Everyone is choosing…' }));
      panel.append(h('p', { class: 'small', text: mine ? 'Everyone who picks the same as you gives you a card!' : `Pick the same as ${ownerName} and you give them a card!` }),
        answeredRow(), h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    } else if (m.stage === 'joke') {
      panel.append(h('div', { class: 'bubble' }, h('div', { class: 'bubble-who' }, avatarImg(v.players.find((p) => p.id === owner)?.avatar), mine ? 'Read it out loud!' : `${ownerName} says:`), h('p', { text: m.joke })));
      if (mine) panel.append(h('p', { class: 'small', text: 'Or tell your own joke! If anyone laughs, everyone gives you a card.' }));
      else if (playing) {
        const vote = (yes) => () => { yes ? sfx.badumtss() : sfx.tap(); panel.querySelectorAll('.vote').forEach((b) => { b.disabled = true; }); sendAct({ type: 'laugh', yes }); };
        panel.append(h('p', { class: 'meme-action', text: 'Did it make you laugh?' }),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-big vote btn-gold', onclick: vote(true) }, '😂 HAHA!'),
            h('button', { class: 'btn btn-big vote btn-ghost', onclick: vote(false) }, '😐 Meh')));
      }
      panel.append(answeredRow(), h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    } else if (m.stage === 'result') {
      panel.append(...memeResultView(v, m));
      const ok = h('button', { class: 'btn btn-gold btn-next', onclick: () => { sfx.tap(); ok.disabled = true; ok.textContent = 'Waiting…'; sendAct({ type: 'memeDone' }); } }, 'OK!');
      panel.append(ok, h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    }
    return h('div', { class: 'meme' }, head, body);
  });

  if (fresh) {
    if (m.stage === 'intro') sfx.meme();
    if (m.stage === 'go') sfx.go();
    if (m.stage === 'result') {
      const got = (m.result?.gives || []).filter((g) => g.to === profile.id).length;
      const lost = (m.result?.gives || []).filter((g) => g.from === profile.id).length;
      if (m.kind === 'pave' && m.result?.laughed) sfx.badumtss();
      else if (got > lost) sfx.win(); else if (lost > got) sfx.lose(); else sfx.draw();
    }
  } else {
    // only the "who has answered" chips change
    const old = G.overlay.querySelector('.answered');
    if (old) old.replaceWith(answeredRow());
  }
}

function memeResultView(v, m) {
  const r = m.result || { gives: [] };
  const out = [];
  const gives = r.gives || [];
  const line = (g) => h('div', { class: 'give' },
    h('span', { text: g.from === profile.id ? 'You' : nameOf(g.from) }), ' ➜ ',
    h('span', { text: g.to === 'pot' ? 'the middle' : g.to === profile.id ? 'you' : nameOf(g.to) }), ' 🃏');
  const owner = nameOf(m.owner);
  if (m.kind === 'caneta') {
    const times = Object.entries(r.times || {}).sort((a, b) => a[1] - b[1]);
    const slowOwner = (r.losers || []).includes(m.owner);
    out.push(h('p', { class: 'meme-action', text: gives.length ? 'The slowest singer gives a card!'
      : slowOwner ? `${owner === 'You' ? 'You were' : owner + ' was'} the slowest, so nobody gives a card!` : 'Nobody had a card to spare!' }));
    out.push(h('div', { class: 'times' }, times.map(([id, ms]) => h('div', { class: 'time' }, h('span', { text: nameOf(id) }), h('b', { text: (ms / 1000).toFixed(2) + 's' })))));
  } else if (m.kind === 'cookie') {
    out.push(h('div', { class: 'picks' }, Object.entries(r.picks || {}).map(([id, p]) => h('div', { class: 'pick ' + p }, h('span', { text: nameOf(id) }), h('b', { text: p.toUpperCase() })))));
    out.push(h('p', { class: 'meme-action', text: gives.length ? `They said the same as ${owner === 'You' ? 'you' : owner}!` : 'Nobody matched!' }));
  } else if (m.kind === 'pave') {
    out.push(h('p', { class: 'meme-action', text: r.laughed ? `Somebody laughed! Everyone gives ${owner === 'You' ? 'you' : owner} a card!` : `Nobody laughed… ${owner} ${owner === 'You' ? 'give' : 'gives'} everyone a card!` }));
  } else if (m.kind === 'forninho') {
    out.push(h('p', { class: 'meme-action', text: `Eita! The oven fell! Everyone put a card in the middle. The next winner takes all ${r.pot ?? ''}!` }));
  } else if (m.kind === 'sextou') {
    out.push(h('p', { class: 'meme-action', text: 'SEXTOU! It’s Friday! In the next round the LOWEST number wins!' }));
  } else if (m.kind === 'calc') {
    out.push(h('p', { class: 'meme-action', text: 'Confusion! In the next round add up all three stats. The highest total wins!' }));
  }
  if (gives.length && m.kind !== 'forninho') out.push(h('div', { class: 'gives' }, gives.map(line)));
  return out;
}

// ---------- game over ----------

function renderOver(v) {
  const o = v.over;
  const fresh = openOverlay('over', () => {
    const iWon = o.winners.includes(profile.id);
    let title;
    if (o.winners.length === 1) title = iWon ? 'YOU WIN!' : `${nameOf(o.winners[0]).toUpperCase()} WINS!`;
    else title = iWon ? 'YOU WIN (TIED)!' : "IT'S A TIE!";
    const why = { all: 'Won every single card!', rounds: `Most cards after ${v.maxRounds} rounds`, draw: 'Everybody ran out at the same time!' }[o.reason];
    const rank = h('div', { class: 'ranking' }, o.ranking.map((r, i) => {
      const p = v.players.find((x) => x.id === r.id);
      return h('div', { class: 'rank' + (o.winners.includes(r.id) ? ' win' : '') + (r.id === profile.id ? ' me' : '') },
        h('b', { text: o.winners.includes(r.id) ? '🏆' : String(i + 1) }), avatarImg(p?.avatar), h('span', { text: r.id === profile.id ? 'You' : p?.name }),
        h('em', { text: `${r.count} card${r.count === 1 ? '' : 's'}` }));
    }));
    const winnerAvatar = v.players.find((p) => p.id === o.winners[0])?.avatar;
    const actions = S.mode === 'client'
      ? h('div', { class: 'menu' }, h('div', { class: 'waiting-host' }, 'Waiting for the host…'), btn('Leave', () => leaveRoom(false), 'btn-ghost'))
      : h('div', { class: 'menu' }, btn('Play again', playAgain, 'btn-big btn-gold'), btn('Menu', () => leaveRoom(false), 'btn-ghost'));
    return h('div', { class: 'over' },
      winnerAvatar ? avatarImg(winnerAvatar, 'avatar huge') : null,
      h('h2', { class: 'over-title', text: title }),
      h('p', { class: 'over-why', text: why }),
      rank, actions);
  });
  if (fresh) {
    sfx.fanfare();
    confetti();
  }
}

function playAgain() {
  S.game = null;
  S.view = null;
  G = null;
  S.lobby.members = S.lobby.members.filter((m) => m.bot || m.connected);
  broadcastLobby();
  lobbyScreen();
}

// ---------- the clock: timer bars and the 3-2-1 ----------

function frame() {
  const v = S.view;
  if (v && G && S.screen === 'game') {
    const left = v.deadlineIn == null ? null : Math.max(0, v.deadlineIn - (performance.now() - S.viewAt));
    const total = timerTotal(v);
    document.querySelectorAll('.game .timer').forEach((t) => {
      const show = left != null && total;
      t.classList.toggle('on', !!show);
      if (show) t.firstChild.style.width = Math.min(100, (left / total) * 100) + '%';
    });
    const cd = document.querySelector('.countdown');
    if (cd && left != null) {
      const n = String(Math.max(1, Math.ceil(left / 1000)));
      if (cd.textContent !== n) { cd.textContent = n; sfx.count(); cd.classList.remove('pop'); void cd.offsetWidth; cd.classList.add('pop'); }
    }
  }
  requestAnimationFrame(frame);
}

function timerTotal(v) {
  const T = E.TIMING;
  if (v.phase === 'choose') return v.settings.online ? T.chooseOnline : null;
  if (v.phase === 'reveal') return T.reveal;
  if (v.phase === 'meme') return { intro: T.memeIntro, count: T.canetaCount, go: T.canetaGo, pick: T.cookiePick, joke: T.joke, result: T.memeResult }[v.meme?.stage];
  return null;
}

// ---------- CARD COLLECTION ----------

function collectionScreen() {
  const groups = [...Object.keys(SERIES).filter((k) => k.length === 1 && k >= 'A' && k <= 'H'), 'X'];
  const tabs = h('div', { class: 'tabs' });
  const grid = h('div', { class: 'grid' });
  const showGroup = (g) => {
    tabs.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.g === g));
    const cards = g === 'X' ? DATA.cards.filter((c) => c.kind !== 'hero') : HEROES.filter((c) => c.series === g);
    grid.replaceChildren(...cards.map((c) => h('button', { class: 'grid-card', 'aria-label': c.name, onclick: () => {
      sfx.flip();
      const close = modal(h('div', { class: 'zoom', onclick: () => close() }, cardEl(c.code, { size: 'lg' })), { cls: 'zoom-back' });
    } }, cardEl(c.code, { size: 'sm' }))));
  };
  for (const g of groups) {
    const s = g === 'X' ? { name: 'SPECIAL', base: '#C2185B' } : SERIES[g];
    tabs.append(h('button', { class: 'tab', 'data-g': g, style: { '--c': s.base }, onclick: () => { sfx.tap(); showGroup(g); } }, s.name));
  }
  show(h('div', { class: 'screen collection' },
    h('div', { class: 'top-bar' }, btn('◀ Back', homeScreen, 'btn-small btn-ghost'), muteButton()),
    h('h2', { class: 'title', text: `All the cards (${DATA.cards.length})` }),
    tabs, grid), 'collection');
  showGroup('A');
}

// ---------- HOW TO PLAY ----------

function rulesScreen() {
  const zoom = (code) => () => { const close = modal(h('div', { class: 'zoom', onclick: () => close() }, cardEl(code)), { cls: 'zoom-back' }); };
  show(h('div', { class: 'screen rules' },
    h('div', { class: 'top-bar' }, btn('◀ Back', homeScreen, 'btn-small btn-ghost'), muteButton()),
    h('h2', { class: 'title', text: 'How to play' }),
    h('div', { class: 'rules-cards' },
      h('button', { class: 'grid-card', onclick: zoom('rules') }, cardEl('rules', { size: 'lg' })),
      h('button', { class: 'grid-card', onclick: zoom('rules2') }, cardEl('rules2', { size: 'lg' }))),
    h('div', { class: 'panel rules-text' },
      h('h3', { text: 'Playing online' }),
      h('ul', {},
        h('li', { text: 'One person taps “Create a room” and sends the 4-letter code to friends. Up to 6 players.' }),
        h('li', { text: 'No friends online? Add computer players. They are characters from the cards!' }),
        h('li', { text: 'When it is your turn, tap STRENGTH, WATE or SMART on your card.' }),
        h('li', { text: 'Quick game: after 15 rounds, whoever has the most cards wins. Epic game: play until someone has every card.' }),
        h('li', { text: 'Modo Brasil: when a green meme card turns up, everybody plays its mini-game on screen: sing, pick biscoito or bolacha, laugh at a joke…' }),
        h('li', { text: 'A meme card never takes your very last card.' }),
        h('li', { text: 'If someone leaves, the computer plays for them until they come back.' }),
        h('li', { text: 'The person who made the room should keep the game open on screen, because their device runs the game.' })))
  ), 'rules');
}

// ---------- start ----------

window.addEventListener('beforeunload', (e) => {
  if (S.mode === 'host' && S.game && S.game.phase !== 'over') { e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('pointerdown', unlock, { once: true });

const roomParam = cleanCode(new URLSearchParams(location.search).get('room') || '');
if (roomParam.length === 4) {
  history.replaceState(null, '', location.pathname + location.search.replace(/([?&])room=[^&]*&?/, '$1').replace(/[?&]$/, ''));
  if (profile.name) friendsScreen(roomParam);
  else { homeScreen(); toast('Type your name, then tap “Play with friends”', 4000); S.pendingRoom = roomParam; }
} else homeScreen();
requestAnimationFrame(frame);

// for automated tests
window.__statAttack = { S, E, profile, sync };
