// STAT ATTACK! Online: screens and glue between the engine, the network and the page.

import { DATA } from './cards.js';
import * as E from './engine.js';
import { Host, Client, makeCode, cleanCode, available } from './net.js';
import { sfx, unlock, isMuted, setMuted, playClip, clipLabel, isBrazilian, soundBoard } from './sound.js';
import { LANGS, getLang, setLang, t, statName, cardName, seriesName, memeAction, botName, joke } from './i18n.js';
import { LORE } from './lore.js';
import { DRAWINGS } from './drawings.js';
import { track } from './stats.js';

const SERIES = DATA.series;
const HEROES = DATA.cards.filter((c) => c.kind === 'hero');
const AVATARS = DATA.cards.filter((c) => c.kind === 'hero' || c.kind === 'joker').map((c) => c.code);
const MAX_PLAYERS = 6;
const cardSrc = (code, size = 'lg') => `assets/cards/${getLang() === 'pt' ? 'pt/' : ''}${size}/${code}.webp`;
const avatarSrc = (code) => `assets/avatars/${AVATARS.includes(code) ? code : 'A1'}.webp`;
const flagSrc = (lang) => `assets/flags/${lang === 'pt' ? 'br' : 'gb'}.svg`;
const STAT_COLORS = ['#E53935', '#1E88E5', '#8E24AA'];
const SPEEDS = ['slow', 'normal', 'fast'];
// Eduardo's tip page: entirely optional, and the payment happens on Ko-fi, never in the game
const KOFI = 'https://ko-fi.com/eduardofr';
const penLink = (cls) => h('a', { class: cls, href: KOFI, target: '_blank', rel: 'noopener noreferrer',
  onclick: () => { sfx.tap(); track('buy-pen-click', 'Tapped “Buy Eduardo a pen”'); } }, t('buyPen'));
const MOOD = { start: 'win', join: 'win', turn: 'win', win: 'win', sextou: 'win', paveLaugh: 'win', gameWin: 'win',
  lose: 'lose', forninho: 'lose', paveFlop: 'lose', gameLose: 'lose' }; // the others are purple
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
  redraw: null, // draws the current screen again (after a language change)
};

const defaultSettings = () => ({
  brasil: localStorage.getItem('sa-brasil') !== '0',
  length: ['quick', 'normal', 'epic'].includes(localStorage.getItem('sa-length')) ? localStorage.getItem('sa-length') : 'quick',
  speed: SPEEDS.includes(localStorage.getItem('sa-speed')) ? localStorage.getItem('sa-speed') : 'normal',
});

// Computer players are named after their card, in each player's own language.
const displayName = (p) => (p?.bot && String(p.id).startsWith('bot_') ? botName(p.id.slice(4)) : p?.name ?? '?');

// ---------- small UI pieces ----------

function toast(text, ms = 2600) {
  const el = h('div', { class: 'toast', role: 'status', text });
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, ms);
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
      h('button', { class: 'btn btn-ghost', text: t('no'), onclick: () => close() }),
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
  const b = h('button', { class: 'icon-btn', 'aria-label': t('sound') });
  const draw = () => { b.textContent = isMuted() ? '🔇' : '🔊'; };
  b.addEventListener('click', () => { setMuted(!isMuted()); unlock(); draw(); });
  draw();
  return b;
}

function flagImg(lang, cls = 'flag') {
  return h('img', { class: cls, src: flagSrc(lang), alt: '', draggable: 'false' });
}

// the flag button: choose English (UK) or Português (BR)
function langButton() {
  return h('button', { class: 'icon-btn flag-btn', 'aria-label': `${t('language')}: ${LANGS[getLang()].label}`, onclick: () => {
    unlock(); sfx.tap();
    const close = modal([
      h('h2', { text: t('language') }),
      h('div', { class: 'lang-list' }, Object.entries(LANGS).map(([code, L]) => h('button', {
        class: 'btn lang-opt' + (code === getLang() ? ' on' : ''),
        onclick: () => { sfx.tap(); close(); if (code !== getLang()) { setLang(code); redrawAll(); } },
      }, flagImg(code, 'flag big'), h('span', { text: L.label })))),
    ]);
  } }, flagImg(getLang()));
}

const topIcons = () => h('div', { class: 'top-icons' }, langButton(), muteButton());

let quiet = false; // true while redrawing for a language change: no sounds, no confetti
function redrawAll() {
  preload(true);
  if (S.screen === 'game' && S.view) {
    quiet = true;
    G = null;
    gotView(S.view);
    quiet = false;
  } else S.redraw?.();
}

function cardEl(code, { size = 'lg', hl = null, cls = '' } = {}) {
  const c = E.card(code);
  const wrap = h('div', { class: 'card ' + cls },
    h('img', { src: cardSrc(code, size), alt: c ? cardName(c) : 'card', draggable: 'false' }));
  const rows = hl === 'total' ? [0, 1, 2] : hl == null ? [] : [hl];
  for (const r of rows) {
    wrap.append(h('div', { class: 'hl', style: { top: ROW.top[r] + '%', left: ROW.left + '%', width: ROW.width + '%', height: ROW.height + '%' } }));
  }
  return wrap;
}

// A big card with its silly story underneath (tap anywhere to close).
function showCardStory(code) {
  const c = E.card(code);
  const story = LORE[code]?.[getLang()];
  sfx.flip();
  let close;
  const series = c && SERIES[c.series];
  const box = c && story ? h('div', { class: 'story-box', style: { '--c': series?.base || '#C2185B' } },
    h('div', { class: 'story-name', text: cardName(c) }),
    h('div', { class: 'story-series', text: seriesName(series) + (c.num ? ` · ${c.num}/${DATA.heroCount}` : '') }),
    h('p', { class: 'story-text', text: story }),
    h('div', { class: 'story-close', text: t('tapToClose') })) : null;
  close = modal(h('div', { class: 'zoom' + (box ? ' story' : ''), onclick: () => close() }, cardEl(code, { size: 'lg' }), box), { cls: 'zoom-back' });
}

function show(screenEl, name, redraw = null) {
  const same = S.screen === name;
  const y = window.scrollY;
  if (same) screenEl.classList.add('no-anim');
  app.replaceChildren(screenEl);
  S.screen = name;
  S.redraw = redraw;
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
  (function frame(tm) {
    ctx.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.a += 0.1;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.fillStyle = b.c;
      ctx.fillRect(-b.r, -b.r / 2, b.r * 2, b.r); ctx.restore();
    }
    if (tm - start < ms) requestAnimationFrame(frame); else cv.remove();
  })(start);
}

// ---------- HOME ----------

function homeScreen() {
  leaveRoom(true);
  const nameInput = h('input', { class: 'name-input', maxlength: 14, placeholder: t('yourName'), value: profile.name, autocomplete: 'off', 'aria-label': t('yourName') });
  nameInput.addEventListener('input', () => { profile.name = cleanName(nameInput.value); saveProfile(); });
  const av = h('button', { class: 'avatar-btn', 'aria-label': t('chooseCharacter'), onclick: () => avatarPicker((code) => { profile.avatar = code; saveProfile(); av.replaceChildren(avatarImg(code, 'avatar big'), h('span', { class: 'avatar-edit', text: '✎' })); }) },
    avatarImg(profile.avatar, 'avatar big'), h('span', { class: 'avatar-edit', text: '✎' }));

  const needName = (next) => () => {
    if (!profile.name) {
      nameInput.focus();
      nameInput.classList.remove('shake'); void nameInput.offsetWidth; nameInput.classList.add('shake');
      toast(t('typeNameFirst'));
      return;
    }
    next();
  };

  const rejoin = cleanCode(sessionStorage.getItem('sa-room') || '');
  const fan = h('div', { class: 'fan' },
    cardEl('C6', { size: 'sm', cls: 'f1' }), cardEl('back', { size: 'sm', cls: 'f2' }), cardEl('E8', { size: 'sm', cls: 'f3' }));

  show(h('div', { class: 'screen home' },
    h('div', { class: 'top-right' }, topIcons()),
    fan,
    h('h1', { class: 'logo' }, 'STAT ATTACK!'),
    h('div', { class: 'logo-sub', text: 'ONLINE' }),
    h('div', { class: 'profile' }, av, nameInput),
    rejoin ? h('div', { class: 'panel rejoin' }, h('p', { text: t('wereInRoom', rejoin) }),
      btn(t('rejoinRoom', rejoin), needName(() => joinRoom(rejoin)), 'btn-green')) : null,
    h('div', { class: 'menu' },
      btn(t('playFriends'), needName(() => friendsScreen(S.pendingRoom || '')), 'btn-big btn-gold'),
      btn(t('playComputer'), needName(soloLobby), 'btn-big btn-blue'),
      h('div', { class: 'row' },
        btn(t('cards'), () => collectionScreen(), 'btn-pink'),
        btn(t('howToPlay'), rulesScreen, 'btn-green')),
      btn(t('about'), () => aboutScreen(), 'btn-purple')),
    h('button', { class: 'credit', onclick: () => { unlock(); sfx.tap(); aboutScreen(); } },
      t('createdBy') + ' ', h('b', { text: CREATOR })),
    penLink('pen-link'),
  ), 'home', homeScreen);
}

function avatarPicker(onPick) {
  const grid = h('div', { class: 'avatar-grid' });
  let close;
  for (const code of AVATARS) {
    const name = cardName(E.card(code));
    grid.append(h('button', { class: 'avatar-pick', 'aria-label': name, onclick: () => { sfx.tap(); onPick(code); close(); } },
      avatarImg(code), h('span', { text: name })));
  }
  close = modal([h('h2', { text: t('pickCharacter') }), grid], { cls: 'wide' });
}

// ---------- PLAY WITH FRIENDS ----------

function friendsScreen(prefill = '') {
  const input = h('input', { class: 'code-input', maxlength: 4, placeholder: t('codePlaceholder'), value: prefill, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': t('roomCodeAria') });
  input.addEventListener('input', () => { const v = cleanCode(input.value); if (v !== input.value) input.value = v; });
  const join = () => {
    const code = cleanCode(input.value);
    if (code.length !== 4) { toast(t('codeHas4')); input.focus(); return; }
    joinRoom(code);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  show(h('div', { class: 'screen friends' },
    h('div', { class: 'top-bar' }, btn(t('back'), homeScreen, 'btn-small btn-ghost'), topIcons()),
    h('h2', { class: 'title', text: t('playFriends') }),
    h('div', { class: 'panel' },
      h('h3', { text: t('startNewRoom') }),
      h('p', { text: t('youGetCode') }),
      btn(t('createRoom'), () => createRoom(), 'btn-big btn-gold')),
    h('div', { class: 'or', text: t('or') }),
    h('div', { class: 'panel' },
      h('h3', { text: t('joinFriend') }),
      h('p', { text: t('typeCode') }),
      input,
      btn(t('join'), join, 'btn-big btn-blue')),
  ), 'friends', () => friendsScreen(input.value));
  if (prefill) input.focus();
}

function waitingScreen(text, onCancel) {
  show(h('div', { class: 'screen waiting' },
    h('div', { class: 'spinner' }), h('p', { class: 'big-text', text }),
    btn(t('cancel'), onCancel, 'btn-ghost')), 'waiting');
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
    errorScreen(t('onlineNotWorking'), t('browserCannot'), [btn(t('playComputer'), soloLobby, 'btn-blue'), btn(t('menu'), homeScreen, 'btn-ghost')]);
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
    onOpen: () => {
      if (S.net !== host) return;
      if (!S.lobby.open) track('room-created', 'Online room created');
      S.lobby.open = true; lobbyScreen();
    },
    onError: (kind) => {
      if (S.net !== host) return;
      if (kind === 'taken' && tries < 4) { host.close(); S.net = null; createRoom(tries + 1); return; }
      if (!S.lobby.open || kind === 'network') {
        if (S.game) { toast(t('lostInternet'), 4000); return; }
        errorScreen(t('couldNotOpen'), t('serviceNoAnswer'),
          [btn(t('tryAgain'), () => createRoom(), 'btn-gold'), btn(t('playComputer'), soloLobby, 'btn-blue'), btn(t('menu'), homeScreen, 'btn-ghost')]);
      }
    },
    onHello: (id, msg) => hostHello(id, msg),
    onJoined: (id) => { hostSendState(id); if (!S.game) { broadcastLobby(); if (S.screen === 'lobby') lobbyScreen(); } },
    onMessage: (id, msg) => hostMessage(id, msg),
    onLeave: (id) => hostLeave(id),
  });
  S.net = host;
  host.start();
  waitingScreen(t('openingRoom'), homeScreen);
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
    toast(t('isBack', p.name));
    sync();
    return true;
  }
  const existing = S.lobby.members.find((x) => x.id === id);
  if (existing) { Object.assign(existing, { name, avatar, connected: true }); return true; }
  if (S.lobby.members.length >= MAX_PLAYERS) return 'full';
  S.lobby.members.push({ id, name, avatar, bot: false, connected: true });
  sfx.moment('join');
  return true;
}

function hostLeave(id) {
  if (S.game) {
    const p = E.player(S.game, id);
    if (p) { E.setConnected(S.game, id, false, Date.now()); toast(t('leftCpu', p.name)); sync(); }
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

function leaveRoom(isQuiet) {
  if (!isQuiet) sessionStorage.removeItem('sa-room');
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
  if (!isQuiet) homeScreen();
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
    errorScreen(t('onlineNotWorking'), t('browserCannot'), [btn(t('menu'), homeScreen, 'btn-ghost')]);
    return;
  }
  leaveRoom(true);
  S.mode = 'client';
  S.code = code;
  let reconnecting = null;
  let counted = false;
  const client = new Client(code, { clientId: profile.id, name: profile.name, avatar: profile.avatar }, {
    onMessage: (msg) => {
      if (S.net !== client) return;
      if (msg.t === 'lobby' && msg.lobby) {
        if (!counted) { counted = true; track('room-joined', 'Joined a friend’s room'); }
        const people = (l) => (l?.members || []).filter((x) => !x.bot).length;
        if (S.screen === 'lobby' && people(msg.lobby) > people(S.lobby)) sfx.moment('join');
        S.lobby = msg.lobby; S.view = null; closeOverlays(); lobbyScreen();
      }
      else if (msg.t === 'view' && msg.view) gotView(msg.view);
      else if (msg.t === 'refused') {
        sessionStorage.removeItem('sa-room');
        const why = { full: t('roomFull'), started: t('roomStarted'), kicked: t('kicked') }[msg.why] || t('roomSaidNo');
        errorScreen(t('couldNotJoin'), why, [btn(t('backBtn'), () => friendsScreen(), 'btn-gold')]);
      }
    },
    onError: (kind) => {
      if (S.net !== client) return;
      sessionStorage.removeItem('sa-room');
      if (kind === 'noroom') errorScreen(t('roomNotFound'), t('noRoomCalled', code), [btn(t('tryAgain'), () => friendsScreen(code), 'btn-gold'), btn(t('menu'), homeScreen, 'btn-ghost')]);
      else errorScreen(t('couldNotConnect'), t('serviceNoAnswer'), [btn(t('tryAgain'), () => joinRoom(code), 'btn-gold'), btn(t('menu'), homeScreen, 'btn-ghost')]);
    },
    onLost: () => { if (!reconnecting) { reconnecting = h('div', { class: 'reconnect', text: t('reconnecting') }); document.body.append(reconnecting); } },
    onBack: () => { reconnecting?.remove(); reconnecting = null; },
    onEnded: (why) => {
      reconnecting?.remove(); reconnecting = null;
      if (S.net !== client) return;
      sessionStorage.removeItem('sa-room');
      errorScreen(why === 'lost' ? t('connectionLost') : t('gameOver'), why === 'lost' ? t('lostConnection') : t('hostClosed'), [btn(t('menu'), homeScreen, 'btn-gold')]);
    },
  });
  S.net = client;
  sessionStorage.setItem('sa-room', code);
  client.start();
  waitingScreen(t('joiningRoom', code), homeScreen);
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
    const name = displayName(m);
    list.append(h('div', { class: 'player-row' + (m.id === profile.id ? ' me' : '') },
      avatarImg(m.avatar),
      h('span', { class: 'pname', text: name + (m.id === profile.id ? t('youTag') : '') }),
      m.id === L.hostId ? h('span', { class: 'tag tag-gold', text: t('hostTag') }) : null,
      m.bot ? h('span', { class: 'tag', text: t('computerTag') }) : null,
      amHost && m.id !== profile.id ? h('button', { class: 'icon-btn small', 'aria-label': t('remove', name), text: '✕', onclick: () => {
        if (!m.bot && S.net) S.net.kick(m.id);
        L.members = L.members.filter((x) => x.id !== m.id);
        broadcastLobby(); lobbyScreen();
      } }) : null));
  }
  for (let i = L.members.length; i < 2; i++) {
    list.append(h('div', { class: 'player-row empty', text: S.mode === 'solo' ? t('addComputerSlot') : t('waitingFriend') }));
  }

  const setting = (label, key, options) => h('div', { class: 'setting' },
    h('div', { class: 'setting-label' }, label),
    h('div', { class: 'seg' }, options.map(([val, text]) => h('button', {
      class: 'seg-btn' + ((L.settings[key] ?? 'normal') === val ? ' on' : ''), disabled: !amHost,
      onclick: () => { sfx.tap(); L.settings[key] = val; localStorage.setItem('sa-' + key, typeof val === 'boolean' ? (val ? '1' : '0') : val); broadcastLobby(); lobbyScreen(); },
    }, text))));

  const settings = h('div', { class: 'panel settings' },
    setting(t('speed'), 'speed', [['slow', t('slow')], ['normal', t('normalSpeed')], ['fast', t('fast')]]),
    setting(t('gameLength'), 'length', [['quick', t('quick')], ['normal', t('normal')], ['epic', t('epic')]]),
    setting([t('memeCards'), ' ', flagImg('pt', 'flag inline')], 'brasil', [[true, t('on')], [false, t('off')]]));

  let codeBox = null;
  if (S.mode !== 'solo') {
    const link = `${location.origin}${location.pathname}?room=${S.code}`;
    codeBox = h('div', { class: 'panel code-box' },
      h('div', { class: 'code-label', text: t('roomCode') }),
      h('div', { class: 'code-big', text: S.code }),
      h('p', { text: amHost ? t('friendsOpen') : t('youAreIn') }),
      amHost ? btn(t('shareLink'), async () => {
        try {
          if (navigator.share) await navigator.share({ title: 'STAT ATTACK!', text: t('shareText', S.code), url: link });
          else { await navigator.clipboard.writeText(link); toast(t('linkCopied')); }
        } catch (e) { /* they closed the share sheet */ }
      }, 'btn-small btn-blue') : null);
  }

  const canStart = L.members.length >= 2;
  const actions = amHost
    ? h('div', { class: 'menu' },
      L.members.length < MAX_PLAYERS ? btn(t('addBot'), () => { addBot(); broadcastLobby(); lobbyScreen(); }, 'btn-ghost') : null,
      h('button', { class: 'btn btn-big btn-gold btn-start' + (canStart ? '' : ' disabled'), onclick: () => {
        unlock();
        if (!canStart) { toast(S.mode === 'solo' ? t('addBotFirst') : t('waitFriendOrBot')); return; }
        startGame();
      } }, t('start')))
    : h('div', { class: 'menu' }, h('div', { class: 'waiting-host' }, h('div', { class: 'spinner small' }), t('waitingHostStart')));

  show(h('div', { class: 'screen lobby' },
    h('div', { class: 'top-bar' },
      btn(amHost && S.mode === 'host' ? t('closeRoom') : t('leaveRoom'), () => leaveRoom(false), 'btn-small btn-ghost'),
      topIcons()),
    h('h2', { class: 'title', text: S.mode === 'solo' ? t('vsComputer') : t('gameRoom') }),
    codeBox,
    h('div', { class: 'panel' }, h('h3', { text: t('players', L.members.length, MAX_PLAYERS) }), list),
    settings,
    actions,
    S.mode === 'host' && humans > 1 ? h('p', { class: 'hint', text: t('keepOpen') }) : null,
  ), 'lobby', lobbyScreen);
}

function startGame() {
  const L = S.lobby;
  L.members = L.members.filter((m) => m.bot || m.connected);
  const players = L.members.map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, bot: m.bot }));
  S.game = E.newGame(players, { ...L.settings, online: S.mode === 'host' }, Date.now());
  if (S.mode === 'host') track('game-online', 'Online game started');
  else track('game-vs-computer', 'Game vs computer started');
  preload();
  sync();
}

const preloaded = new Set();
function preload(force = false) {
  const lang = getLang();
  if (preloaded.has(lang) || (force && !S.game)) return;
  preloaded.add(lang);
  const codes = DATA.cards.map((c) => c.code);
  codes.forEach((c) => { new Image().src = cardSrc(c, 'sm'); });
  setTimeout(() => codes.forEach((c) => { new Image().src = cardSrc(c, 'lg'); }), 2500);
}

// ---------- THE GAME ----------

let G = null; // references to the game screen's parts

function gameScreen() {
  const exit = h('button', { class: 'icon-btn', 'aria-label': t('leaveGameAria'), text: '✕', onclick: () => {
    confirmBox(S.mode === 'host' ? t('leaveEndsAll') : t('leaveGameQ'), t('leave'), () => leaveRoom(false));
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
    h('div', { class: 'game-top' }, exit, G.round, G.code, topIcons()),
    G.opps,
    h('div', { class: 'table' },
      h('div', { class: 'table-card' }, G.cardBox),
      h('div', { class: 'table-side' }, G.banner, G.mods, G.stats, G.info, G.timer)),
    G.overlay);
  show(G.root, 'game');
}

function nameOf(id) {
  if (id === profile.id) return t('you');
  const p = S.view?.players.find((x) => x.id === id);
  return p ? displayName(p) : '???';
}

let lastPhaseKey = '';
function gotView(v) {
  const prev = S.view;
  S.view = v;
  S.viewAt = performance.now();
  if (S.screen !== 'game' || !G) {
    gameScreen();
    if (v.round === 1 && v.phase === 'choose') sfx.moment('start');
  }
  // sounds for things happening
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
  G.round.textContent = v.maxRounds ? t('roundOf', Math.min(v.round, v.maxRounds), v.maxRounds) : t('round', v.round);
  G.code.textContent = S.mode === 'client' || S.mode === 'host' ? S.code || '' : '';

  // players strip
  G.opps.replaceChildren(...v.players.map((p) => h('div', {
    class: 'opp' + (p.id === v.active && v.phase === 'choose' ? ' active' : '') + (p.out ? ' out' : '') + (p.id === profile.id ? ' me' : '') + (!p.connected ? ' away' : ''),
  }, avatarImg(p.avatar),
  h('div', { class: 'opp-name', text: p.id === profile.id ? t('you') : displayName(p) }),
  h('div', { class: 'opp-count' }, h('span', { class: 'mini-card' }), String(p.count)),
  p.out ? h('div', { class: 'opp-tag', text: t('outTag') }) : !p.connected ? h('div', { class: 'opp-tag', text: t('awayTag') }) : p.bot ? h('div', { class: 'opp-tag bot', text: t('cpuTag') }) : null)));

  // my card: tap it to read its story, tap a stat row to play it
  const iAmOut = !myP || myP.count === 0;
  const myTurn = v.phase === 'choose' && v.active === profile.id && !iAmOut;
  if (v.myTop && v.myTop !== G.cardCode) {
    G.cardCode = v.myTop;
    const code = v.myTop;
    const el = cardEl(code, { cls: 'mycard deal tappable' });
    el.addEventListener('click', () => showCardStory(code));
    el.append(h('span', { class: 'story-dot', 'aria-hidden': 'true', text: '📖' }));
    G.cardBox.replaceChildren(el);
  } else if (!v.myTop && iAmOut && G.cardCode !== 'out') {
    G.cardCode = 'out';
    G.cardBox.replaceChildren(h('div', { class: 'out-box' }, h('div', { class: 'big-emoji', text: '😵' }), h('p', { text: t('ranOut') }), h('p', { class: 'small', text: t('watchOthers') })));
  }
  const cardNode = G.cardBox.querySelector('.card');
  if (cardNode) {
    cardNode.querySelectorAll('.hot').forEach((n) => n.remove());
    cardNode.classList.toggle('my-turn', myTurn);
    if (myTurn && !v.mods.total) {
      [0, 1, 2].forEach((i) => cardNode.append(h('button', { class: 'hot', 'aria-label': statName(i),
        style: { top: ROW.top[i] + '%', left: ROW.left + '%', width: ROW.width + '%', height: ROW.height + '%' },
        onclick: (e) => { e.stopPropagation(); sfx.pick(); sendAct({ type: 'pick', stat: i }); } })));
    }
  }

  // banner + modifiers
  if (iAmOut && v.phase !== 'over') G.banner.textContent = t('youAreOut');
  else if (v.phase === 'choose') G.banner.textContent = myTurn ? (v.mods.total ? t('yourTurnAdd') : t('yourTurnPick')) : t('isPicking', nameOf(v.active));
  else if (v.phase === 'meme') G.banner.textContent = t('memeCard');
  else if (v.phase === 'reveal') G.banner.textContent = t('showdown');
  else G.banner.textContent = t('gameOver');
  G.banner.classList.toggle('mine', myTurn);
  const mods = [];
  if (v.mods.lowest) mods.push(h('div', { class: 'mod mod-lowest' }, t('modLowest')));
  if (v.mods.total) mods.push(h('div', { class: 'mod mod-total' }, t('modTotal')));
  if (v.pot > 0) mods.push(h('div', { class: 'mod mod-pot' }, t('pot', v.pot)));
  G.mods.replaceChildren(...mods);

  // stat buttons (big, for small fingers)
  const statBtn = (i, value) => h('button', { class: 'stat-btn' + (statName(i).length > 8 ? ' long' : ''), disabled: !myTurn, style: { '--c': STAT_COLORS[i] },
    onclick: () => { sfx.pick(); sendAct({ type: 'pick', stat: i }); } },
  h('span', { class: 'stat-name', text: statName(i) }), h('span', { class: 'stat-val', text: value }));
  if (v.myTop && E.card(v.myTop)?.kind === 'hero') {
    const c = E.card(v.myTop);
    if (v.mods.total) {
      G.stats.replaceChildren(h('button', { class: 'stat-btn total', disabled: !myTurn,
        onclick: () => { sfx.pick(); sendAct({ type: 'pick', stat: 0 }); } },
      h('span', { class: 'stat-name', text: t('addThemUp') }), h('span', { class: 'stat-val', text: String(E.totalStat(v.myTop)) })));
    } else G.stats.replaceChildren(...[0, 1, 2].map((i) => statBtn(i, c.stats[i])));
  } else if (v.myTop && E.isJoker(v.myTop)) {
    G.stats.replaceChildren(...[0, 1, 2].map((i) => statBtn(i, '???')));
  } else G.stats.replaceChildren();
  G.stats.classList.toggle('my-turn', myTurn);
  G.info.textContent = iAmOut ? '' : t('youHave', myP.count) + (v.myTop && E.isJoker(v.myTop) ? t('jokerInfo') : '');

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
    const statTitle = r.total ? t('addThemUp') : statName(r.stat);
    const cards = h('div', { class: 'rv-cards n' + r.entries.length });
    r.entries.forEach((e, idx) => {
      const p = v.players.find((x) => x.id === e.id);
      const win = r.winners.includes(e.id) && !r.draw;
      const c = E.card(e.code);
      let val;
      if (e.joker) val = h('div', { class: 'rv-val coin ' + e.coin }, e.coin === 'heads' ? t('heads') : t('tails'));
      else if (e.meme) val = h('div', { class: 'rv-val', text: '—' });
      else val = h('div', { class: 'rv-val', text: r.total ? String(e.value) : c.stats[r.stat] });
      const cardNode = cardEl(e.code, { size: 'sm', hl: e.joker || e.meme ? null : r.total ? 'total' : r.stat, cls: 'tappable' });
      cardNode.addEventListener('click', () => showCardStory(e.code));
      cards.append(h('div', { class: 'rv-card' + (win ? ' win' : '') + (r.draw && r.winners.includes(e.id) ? ' tie' : ''), style: { '--d': idx * 0.18 + 's' } },
        h('div', { class: 'rv-name' }, avatarImg(p?.avatar), h('span', { text: e.id === profile.id ? t('you') : displayName(p) })),
        cardNode,
        val,
        win ? h('div', { class: 'crown', text: '👑' }) : null));
    });
    let result;
    if (r.draw) result = r.winners.length ? t('drawPot', r.pot) : t('nobodyWins', r.pot);
    else {
      const w = r.winners[0];
      result = w === profile.id ? t('youWinCards', r.won) : t('winsCards', nameOf(w), r.won);
    }
    const jokerEntry = r.entries.find((e) => e.joker);
    const nextBtn = h('button', { class: 'btn btn-gold btn-next', onclick: () => { sfx.tap(); nextBtn.disabled = true; nextBtn.textContent = t('waiting'); sendAct({ type: 'next' }); } }, t('next'));
    return h('div', { class: 'reveal' },
      h('div', { class: 'rv-head' },
        h('div', { class: 'rv-who', text: t('picked', nameOf(r.chooser)) }),
        h('div', { class: 'rv-stat', text: statTitle }),
        r.lowest ? h('div', { class: 'rv-flag', text: t('lowestWins') }) : null),
      cards,
      jokerEntry ? h('div', { class: 'rv-joker', text: jokerEntry.coin === 'heads' ? t('jokerHeads') : t('jokerTails') }) : null,
      h('div', { class: 'rv-result' + (r.draw ? ' draw' : r.winners[0] === profile.id ? ' mine' : '') }, result,
        !r.draw && r.fromPot ? h('small', { text: t('withPot', r.fromPot) }) : null),
      h('div', { class: 'rv-foot' }, nextBtn, h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })),
        h('div', { class: 'rv-tip', text: t('tapCard') })));
  });
  if (fresh && !quiet) {
    sfx.flip();
    // a Joker clip first when someone played the Joker, then a clip for how the round went for me
    const key = lastPhaseKey;
    const mine = r.draw ? 'draw' : r.winners[0] === profile.id ? 'win' : r.entries.some((e) => e.id === profile.id) ? 'lose' : null;
    setTimeout(() => {
      if (lastPhaseKey !== key) return;
      const joker = r.entries.some((e) => e.joker) ? sfx.moment('joker') : 0;
      if (!joker) { if (mine) sfx.moment(mine); return; }
      if (mine) setTimeout(() => { if (lastPhaseKey === key) sfx.moment(mine); }, Math.min(joker, 3) * 1000 + 150);
    }, 500 + r.entries.length * 180);
  }
  const btnNext = G.overlay.querySelector('.btn-next');
  if (btnNext && v.ready.includes(profile.id)) {
    btnNext.disabled = true;
    const waitingFor = v.players.filter((p) => !p.bot && p.connected && !p.out && !v.ready.includes(p.id)).length;
    btnNext.textContent = waitingFor ? t('waitingFor', waitingFor) : t('waiting');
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
    h('div', { class: 'ans' + (m.answered.includes(p.id) ? ' done' : '') }, avatarImg(p.avatar), h('span', { text: p.id === profile.id ? t('you') : displayName(p) }))));

  const fresh = openOverlay(key, () => {
    const head = h('div', { class: 'meme-head' },
      h('div', { class: 'meme-flag' }, 'MODO BRASIL ', flagImg('pt', 'flag inline')),
      h('div', { class: 'meme-title', text: cardName(c) }),
      h('div', { class: 'meme-who', text: mine ? t('youFoundMeme') : t('foundMeme', ownerName) }));
    const body = h('div', { class: 'meme-body' });
    const memeCard = cardEl(m.code, { size: 'lg', cls: 'tappable' });
    memeCard.addEventListener('click', () => showCardStory(m.code));
    const side = h('div', { class: 'meme-card' }, memeCard);
    const panel = h('div', { class: 'meme-panel' });
    body.append(side, panel);

    if (m.stage === 'intro') {
      panel.append(h('p', { class: 'meme-action', text: memeAction(c) }),
        mine ? btn(t('go'), () => sendAct({ type: 'memeGo' }), 'btn-big btn-gold') : h('p', { class: 'meme-wait', text: t('getReady') }),
        h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    } else if (m.stage === 'count') {
      panel.append(h('p', { class: 'meme-action', text: t('getReadySing') }), h('div', { class: 'countdown', text: '3' }));
    } else if (m.stage === 'go') {
      const goShown = performance.now();
      if (playing) {
        const b = h('button', { class: 'btn btn-big btn-sing', onclick: () => {
          const ms = performance.now() - goShown;
          b.disabled = true;
          b.textContent = t('sangIn', (ms / 1000).toFixed(2));
          sfx.pick();
          sendAct({ type: 'sing', ms });
        } }, t('sing'));
        if (m.myAnswer != null) { b.disabled = true; b.textContent = t('sangIn', (m.myAnswer / 1000).toFixed(2)); }
        panel.append(b);
      } else panel.append(h('p', { class: 'meme-action', text: t('everyoneSinging') }));
      panel.append(h('p', { class: 'small', text: t('slowestGives') }), answeredRow());
    } else if (m.stage === 'pick') {
      if (playing) {
        const choose = (choice) => () => { sfx.pick(); panel.querySelectorAll('.cookie').forEach((b) => { b.disabled = true; }); sendAct({ type: 'cookie', choice }); };
        panel.append(h('p', { class: 'meme-action', text: t('pickOne') }),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-big cookie biscoito', disabled: m.myAnswer != null, onclick: choose('biscoito') }, '🍪 BISCOITO!'),
            h('button', { class: 'btn btn-big cookie bolacha', disabled: m.myAnswer != null, onclick: choose('bolacha') }, '🍪 BOLACHA!')));
      } else panel.append(h('p', { class: 'meme-action', text: t('everyoneChoosing') }));
      panel.append(h('p', { class: 'small', text: mine ? t('sameAsYou') : t('sameAsOwner', ownerName) }),
        answeredRow(), h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    } else if (m.stage === 'joke') {
      panel.append(h('div', { class: 'bubble' }, h('div', { class: 'bubble-who' }, avatarImg(v.players.find((p) => p.id === owner)?.avatar), mine ? t('readAloud') : t('says', ownerName)), h('p', { text: joke(m.joke) })));
      if (mine) panel.append(h('p', { class: 'small', text: t('ownJoke') }));
      else if (playing) {
        const vote = (yes) => () => { sfx.tap(); panel.querySelectorAll('.vote').forEach((b) => { b.disabled = true; }); sendAct({ type: 'laugh', yes }); };
        panel.append(h('p', { class: 'meme-action', text: t('didLaugh') }),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-big vote btn-gold', disabled: m.myAnswer != null, onclick: vote(true) }, t('haha')),
            h('button', { class: 'btn btn-big vote btn-ghost', disabled: m.myAnswer != null, onclick: vote(false) }, t('meh'))));
      }
      panel.append(answeredRow(), h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    } else if (m.stage === 'result') {
      panel.append(...memeResultView(v, m));
      const ok = h('button', { class: 'btn btn-gold btn-next', onclick: () => { sfx.tap(); ok.disabled = true; ok.textContent = t('waiting'); sendAct({ type: 'memeDone' }); } }, t('ok'));
      if (v.ready.includes(profile.id)) { ok.disabled = true; ok.textContent = t('waiting'); }
      panel.append(ok, h('div', { class: 'timer' }, h('div', { class: 'timer-fill' })));
    }
    return h('div', { class: 'meme' }, head, body);
  });

  if (fresh && !quiet) {
    if (m.stage === 'intro') sfx.moment('memeIntro');
    if (m.stage === 'go') sfx.go();
    if (m.stage === 'result') {
      const got = (m.result?.gives || []).filter((g) => g.to === profile.id).length;
      const lost = (m.result?.gives || []).filter((g) => g.from === profile.id).length;
      if (m.kind === 'pave') sfx.moment(m.result?.laughed ? 'paveLaugh' : 'paveFlop');
      else if (['forninho', 'sextou', 'calc'].includes(m.kind)) sfx.moment(m.kind);
      else sfx.moment(got > lost ? 'win' : lost > got ? 'lose' : 'draw');
    }
  } else if (!fresh) {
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
    h('span', { text: g.from === profile.id ? t('you') : nameOf(g.from) }), ' ➜ ',
    h('span', { text: g.to === 'pot' ? t('theMiddle') : g.to === profile.id ? t('youLower') : nameOf(g.to) }), ' 🃏');
  const ownerIsMe = m.owner === profile.id;
  const owner = nameOf(m.owner);
  if (m.kind === 'caneta') {
    const times = Object.entries(r.times || {}).sort((a, b) => a[1] - b[1]);
    const slowOwner = (r.losers || []).includes(m.owner);
    out.push(h('p', { class: 'meme-action', text: gives.length ? t('slowestGives')
      : slowOwner ? (ownerIsMe ? t('youSlowest') : t('ownerSlowest', owner)) : t('noSpare') }));
    out.push(h('div', { class: 'times' }, times.map(([id, ms]) => h('div', { class: 'time' }, h('span', { text: nameOf(id) }), h('b', { text: (ms / 1000).toFixed(2) + 's' })))));
  } else if (m.kind === 'cookie') {
    out.push(h('div', { class: 'picks' }, Object.entries(r.picks || {}).map(([id, p]) => h('div', { class: 'pick ' + p }, h('span', { text: nameOf(id) }), h('b', { text: p.toUpperCase() })))));
    out.push(h('p', { class: 'meme-action', text: gives.length ? (ownerIsMe ? t('sameAsYouResult') : t('sameAsOwnerResult', owner)) : t('nobodyMatched') }));
  } else if (m.kind === 'pave') {
    const text = r.laughed ? (ownerIsMe ? t('laughedYou') : t('laughedOwner', owner)) : (ownerIsMe ? t('noLaughYou') : t('noLaughOwner', owner));
    out.push(h('p', { class: 'meme-action', text }));
  } else if (m.kind === 'forninho') {
    out.push(h('p', { class: 'meme-action', text: t('ovenFell', r.pot ?? '') }));
  } else if (m.kind === 'sextou') {
    out.push(h('p', { class: 'meme-action', text: t('sextouResult') }));
  } else if (m.kind === 'calc') {
    out.push(h('p', { class: 'meme-action', text: t('calcResult') }));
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
    if (o.winners.length === 1) title = iWon ? t('youWin') : t('wins', nameOf(o.winners[0]));
    else title = iWon ? t('youWinTied') : t('tie');
    const why = { all: t('whyAll'), rounds: t('whyRounds', v.maxRounds), draw: t('whyDraw') }[o.reason];
    const rank = h('div', { class: 'ranking' }, o.ranking.map((r, i) => {
      const p = v.players.find((x) => x.id === r.id);
      return h('div', { class: 'rank' + (o.winners.includes(r.id) ? ' win' : '') + (r.id === profile.id ? ' me' : '') },
        h('b', { text: o.winners.includes(r.id) ? '🏆' : String(i + 1) }), avatarImg(p?.avatar), h('span', { text: r.id === profile.id ? t('you') : displayName(p) }),
        h('em', { text: t('cardCount', r.count) }));
    }));
    const winnerAvatar = v.players.find((p) => p.id === o.winners[0])?.avatar;
    const actions = S.mode === 'client'
      ? h('div', { class: 'menu' }, h('div', { class: 'waiting-host' }, t('waitingHost')), btn(t('leave'), () => leaveRoom(false), 'btn-ghost'))
      : h('div', { class: 'menu' }, btn(t('playAgain'), playAgain, 'btn-big btn-gold'), btn(t('menu'), () => leaveRoom(false), 'btn-ghost'));
    return h('div', { class: 'over' },
      winnerAvatar ? avatarImg(winnerAvatar, 'avatar huge') : null,
      h('h2', { class: 'over-title', text: title }),
      h('p', { class: 'over-why', text: why }),
      rank, actions);
  });
  if (fresh && !quiet) {
    confetti();
    sfx.moment(o.winners.includes(profile.id) ? 'gameWin' : 'gameLose');
    if (S.mode !== 'client') track('game-finished', 'Game played to the end');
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
    document.querySelectorAll('.game .timer').forEach((tm) => {
      const on = left != null && total;
      tm.classList.toggle('on', !!on);
      if (on) tm.firstChild.style.width = Math.min(100, (left / total) * 100) + '%';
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
  const T = E.timing(v.settings);
  if (v.phase === 'choose') return v.settings.online ? T.chooseOnline : null;
  if (v.phase === 'reveal') return T.reveal;
  if (v.phase === 'meme') return { intro: T.memeIntro, count: T.canetaCount, go: T.canetaGo, pick: T.cookiePick, joke: T.joke, result: T.memeResult }[v.meme?.stage];
  return null;
}

// ---------- CARD COLLECTION ----------

function collectionScreen(start = 'A') {
  const groups = [...Object.keys(SERIES).filter((k) => k.length === 1 && k >= 'A' && k <= 'H'), 'X'];
  const tabs = h('div', { class: 'tabs' });
  const grid = h('div', { class: 'grid' });
  let current = groups.includes(start) ? start : 'A';
  const showGroup = (g) => {
    current = g;
    tabs.querySelectorAll('.tab').forEach((tb) => tb.classList.toggle('on', tb.dataset.g === g));
    const cards = g === 'X' ? DATA.cards.filter((c) => c.kind !== 'hero') : HEROES.filter((c) => c.series === g);
    grid.replaceChildren(...cards.map((c) => h('button', { class: 'grid-card', 'aria-label': cardName(c), onclick: () => showCardStory(c.code) },
      cardEl(c.code, { size: 'sm' }))));
  };
  for (const g of groups) {
    const s = g === 'X' ? { name: t('special'), base: '#C2185B' } : SERIES[g];
    tabs.append(h('button', { class: 'tab', 'data-g': g, style: { '--c': s.base }, onclick: () => { sfx.tap(); showGroup(g); } }, g === 'X' ? s.name : seriesName(s)));
  }
  show(h('div', { class: 'screen collection' },
    h('div', { class: 'top-bar' }, btn(t('back'), homeScreen, 'btn-small btn-ghost'), topIcons()),
    h('h2', { class: 'title', text: t('allCards', DATA.cards.length) }),
    h('p', { class: 'hint', text: t('tapCard') }),
    tabs, grid), 'collection', () => collectionScreen(current));
  showGroup(current);
}

// ---------- HOW TO PLAY ----------

function rulesScreen() {
  const zoom = (code) => () => showCardStory(code);
  show(h('div', { class: 'screen rules' },
    h('div', { class: 'top-bar' }, btn(t('back'), homeScreen, 'btn-small btn-ghost'), topIcons()),
    h('h2', { class: 'title', text: t('howToPlay') }),
    h('div', { class: 'rules-cards' },
      h('button', { class: 'grid-card', onclick: zoom('rules') }, cardEl('rules', { size: 'lg' })),
      h('button', { class: 'grid-card', onclick: zoom('rules2') }, cardEl('rules2', { size: 'lg' }))),
    h('div', { class: 'panel rules-text' },
      h('h3', { text: t('playingOnline') }),
      h('ul', {}, t('rules').map((line) => h('li', { text: line })))),
    h('div', { class: 'panel silly' },
      h('h3', { text: '🔊 ' + t('sillySounds') }),
      h('p', { class: 'small', text: t('sillyHint') }),
      soundBoard().map(({ moment, clips }) => h('details', { class: 'silly-group' },
        h('summary', { class: 'silly-label' }, t('moments')[moment], h('small', { text: ' · ' + clips.length })),
        h('div', { class: 'silly-grid' }, clips.map((key) => h('button', { class: 'btn btn-small silly-btn ' + (MOOD[moment] || ''),
          onclick: () => { unlock(); if (isMuted()) { toast(t('soundIsOff')); return; } playClip(key); } },
          isBrazilian(key) ? ['🇧🇷 ', clipLabel(key)] : clipLabel(key)))))))
  ), 'rules', rulesScreen);
}

// ---------- about ----------

const CREATOR = 'Eduardo FR';

// The story of the game, his original drawings (swipe through them) and the credits.
function aboutScreen(start = 0) {
  const n = DRAWINGS.length;
  let idx = Math.min(Math.max(start, 0), n - 1);
  const track = h('div', { class: 'gallery-track', tabindex: 0, 'aria-label': t('drawingsTitle') });
  const imgs = [];
  for (const [i, [code, w, ht]] of DRAWINGS.entries()) {
    const c = E.card(code);
    const img = h('img', { class: 'drawing', alt: t('drawingAlt', cardName(c)), width: w, height: ht, draggable: 'false', decoding: 'async' });
    img.dataset.src = `assets/drawings/${code}.webp`;
    imgs.push(img);
    track.append(h('figure', { class: 'slide' },
      h('div', { class: 'slide-pic' }, img,
        h('button', { class: 'became', 'aria-label': cardName(c), onclick: () => showCardStory(code) },
          h('span', { class: 'became-tag', text: t('became') + '…' }), cardEl(code, { size: 'sm' }))),
      h('figcaption', {}, h('b', { text: cardName(c) }), h('span', { text: t('drawingOf', i + 1, n) }))));
  }
  const counter = h('div', { class: 'gal-count' });
  const go = (d) => () => { sfx.tap(); track.scrollTo({ left: (idx + d) * track.clientWidth, behavior: 'smooth' }); };
  const prev = h('button', { class: 'gal-btn prev', 'aria-label': t('prevDrawing'), onclick: go(-1) }, '◀');
  const next = h('button', { class: 'gal-btn next', 'aria-label': t('nextDrawing'), onclick: go(1) }, '▶');
  const update = () => {
    idx = Math.min(Math.max(Math.round(track.scrollLeft / (track.clientWidth || 1)), 0), n - 1);
    for (let i = idx - 1; i <= idx + 2; i++) { const im = imgs[i]; if (im && !im.src) im.src = im.dataset.src; }
    counter.textContent = `${idx + 1} / ${n}`;
    prev.disabled = idx === 0;
    next.disabled = idx === n - 1;
  };
  let pending = false;
  track.addEventListener('scroll', () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; update(); }); } }, { passive: true });

  const credits = t('credits').map(([role, who, note]) => h('div', { class: 'credit-row' },
    h('div', { class: 'role', text: role }), h('div', { class: 'who', text: who }), note ? h('div', { class: 'note', text: note }) : null));

  show(h('div', { class: 'screen about' },
    h('div', { class: 'top-bar' }, btn(t('back'), homeScreen, 'btn-small btn-ghost'), topIcons()),
    h('h2', { class: 'title', text: t('about') }),
    h('div', { class: 'maker' }, h('div', { class: 'maker-by', text: t('createdBy') }), h('div', { class: 'maker-name', text: CREATOR })),
    h('div', { class: 'panel about-intro' }, t('aboutIntro').map((para) => h('p', { text: para }))),
    h('div', { class: 'panel support' },
      h('h3', { text: t('supportTitle') }),
      h('p', { text: t('supportText') }),
      penLink('btn btn-gold kofi'),
      h('p', { class: 'small', text: t('kofiNote') })),
    h('h3', { class: 'about-h', text: t('drawingsTitle') }),
    h('p', { class: 'hint', text: t('drawingsHint') }),
    h('div', { class: 'gallery' }, track),
    h('div', { class: 'gal-nav' }, prev, counter, next),
    h('h3', { class: 'about-h', text: t('creditsTitle') }),
    h('div', { class: 'panel credits' }, credits),
    h('p', { class: 'small about-foot', text: t('aboutFoot') }),
    h('p', { class: 'small about-foot', text: t('countNote') }),
  ), 'about', () => aboutScreen(idx));
  track.scrollLeft = idx * track.clientWidth;
  update();
}

// ---------- start ----------

window.addEventListener('beforeunload', (e) => {
  if (S.mode === 'host' && S.game && S.game.phase !== 'over') { e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('pointerdown', unlock, { once: true });

const roomParam = cleanCode(new URLSearchParams(location.search).get('room') || '');
if (roomParam.length === 4) {
  track('invite-link', 'Opened an invite link');
  history.replaceState(null, '', location.pathname + location.search.replace(/([?&])room=[^&]*&?/, '$1').replace(/[?&]$/, ''));
  if (profile.name) friendsScreen(roomParam);
  else { homeScreen(); toast(getLang() === 'pt' ? 'Escreva seu nome e toque em “Jogar com amigos”' : 'Type your name, then tap “Play with friends”', 4000); S.pendingRoom = roomParam; }
} else homeScreen();
requestAnimationFrame(frame);

// for automated tests
window.__statAttack = { S, E, profile, sync, setLang, redrawAll };
