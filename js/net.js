// Online rooms over PeerJS (WebRTC). The host's browser runs the game;
// everyone else connects straight to it with a 4-letter room code.

const PREFIX = 'statattack-v1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O, so nobody mixes them up with 1 and 0
const PING_EVERY = 3000;
const LOST_AFTER = 12000;

export function makeCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return s;
}

export function cleanCode(text) {
  return String(text || '').toUpperCase().replace(/[^A-Z]/g, '').replace(/[IO]/g, '').slice(0, 4);
}

function peerOptions() {
  const opts = { debug: 0 };
  // For local testing only: ?peer=localhost:9000 uses a PeerJS server on this machine.
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const p = new URLSearchParams(location.search).get('peer');
  if (local && p) {
    const [host, port] = p.split(':');
    Object.assign(opts, { host, port: Number(port) || 9000, path: '/', secure: false, config: { iceServers: [] } });
  }
  return opts;
}

export const available = () => typeof window !== 'undefined' && typeof window.Peer === 'function';

function safeSend(conn, msg) {
  try { if (conn && conn.open) conn.send(msg); } catch (e) { /* the other side has gone */ }
}

export class Host {
  constructor(code, handlers) {
    this.code = code;
    this.h = handlers; // onOpen(), onError(kind), onHello(conn, msg), onMessage(clientId, msg), onLeave(clientId)
    this.conns = new Map(); // clientId -> conn
    this.seen = new Map(); // clientId -> last time we heard from them
    this.closed = false;
  }

  start() {
    const peer = new window.Peer(PREFIX + this.code, peerOptions());
    this.peer = peer;
    peer.on('open', () => this.h.onOpen?.());
    peer.on('error', (err) => {
      if (this.closed) return;
      const kind = err?.type === 'unavailable-id' ? 'taken'
        : ['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err?.type) ? 'network' : 'other';
      this.h.onError?.(kind, err);
    });
    peer.on('disconnected', () => {
      // lost the matchmaking server; games already running carry on, new joins need it back
      if (!this.closed) setTimeout(() => { try { if (!this.closed && peer.disconnected) peer.reconnect(); } catch (e) { /* ignore */ } }, 2000);
    });
    peer.on('connection', (conn) => this.accept(conn));
    this.timer = setInterval(() => this.heartbeat(), PING_EVERY);
  }

  accept(conn) {
    let id = null;
    conn.on('data', (msg) => {
      if (this.closed || !msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      if (msg.t === 'hello') {
        if (id) return;
        const cid = typeof msg.clientId === 'string' ? msg.clientId.slice(0, 40) : '';
        if (!/^[a-z0-9_]{6,40}$/i.test(cid)) { conn.close(); return; }
        const ok = this.h.onHello?.(cid, msg);
        if (ok !== true) { safeSend(conn, { t: 'refused', why: ok || 'other' }); setTimeout(() => conn.close(), 500); return; }
        id = cid;
        const old = this.conns.get(id);
        if (old && old !== conn) { try { old.close(); } catch (e) { /* ignore */ } }
        this.conns.set(id, conn);
        this.seen.set(id, Date.now());
        this.h.onJoined?.(id);
        return;
      }
      if (!id) return;
      this.seen.set(id, Date.now());
      if (msg.t === 'pong') return;
      if (msg.t === 'bye') { this.drop(id, conn); return; }
      this.h.onMessage?.(id, msg);
    });
    conn.on('close', () => { if (id) this.drop(id, conn); });
    conn.on('error', () => { if (id) this.drop(id, conn); });
  }

  drop(id, conn) {
    if (this.conns.get(id) !== conn) return;
    this.conns.delete(id);
    this.seen.delete(id);
    try { conn.close(); } catch (e) { /* ignore */ }
    if (!this.closed) this.h.onLeave?.(id); // after close() the room is gone: nobody to tell
  }

  heartbeat() {
    const now = Date.now();
    for (const [id, conn] of this.conns) {
      if (now - (this.seen.get(id) || 0) > LOST_AFTER) this.drop(id, conn);
      else safeSend(conn, { t: 'ping' });
    }
  }

  send(id, msg) { safeSend(this.conns.get(id), msg); }

  kick(id, why = 'kicked') {
    const conn = this.conns.get(id);
    if (!conn) return;
    safeSend(conn, { t: 'refused', why });
    setTimeout(() => this.drop(id, conn), 400);
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const conn of this.conns.values()) safeSend(conn, { t: 'bye' });
    setTimeout(() => { try { this.peer?.destroy(); } catch (e) { /* ignore */ } }, 300);
  }
}

export class Client {
  constructor(code, hello, handlers) {
    this.code = code;
    this.hello = hello; // {clientId, name, avatar}
    this.h = handlers; // onOpen(), onMessage(msg), onError(kind), onLost(), onBack()
    this.closed = false;
    this.lastHeard = 0;
    this.tries = 0;
  }

  start() {
    const peer = new window.Peer(undefined, peerOptions());
    this.peer = peer;
    peer.on('open', () => this.connect());
    peer.on('error', (err) => {
      if (this.closed) return;
      if (err?.type === 'peer-unavailable') {
        if (this.everConnected) { this.conn = null; this.retryLater(); }
        else this.h.onError?.('noroom');
        return;
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err?.type)) {
        if (this.everConnected) this.retryLater();
        else this.h.onError?.('network');
        return;
      }
      if (!this.everConnected) this.h.onError?.('other');
    });
    peer.on('disconnected', () => {
      if (!this.closed) setTimeout(() => { try { if (!this.closed && peer.disconnected) peer.reconnect(); } catch (e) { /* ignore */ } }, 2000);
    });
    this.timer = setInterval(() => {
      if (this.conn?.open && this.lastHeard && Date.now() - this.lastHeard > LOST_AFTER) {
        try { this.conn.close(); } catch (e) { /* ignore */ }
      }
    }, 2000);
  }

  connect() {
    if (this.closed) return;
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    this.conn = conn;
    const opening = setTimeout(() => { if (!conn.open && this.conn === conn) { try { conn.close(); } catch (e) { /* ignore */ } this.lost(conn); } }, 15000);
    conn.on('open', () => {
      clearTimeout(opening);
      this.lastHeard = Date.now();
      safeSend(conn, { t: 'hello', ...this.hello });
      if (this.everConnected) this.h.onBack?.();
      this.everConnected = true;
      this.tries = 0;
      this.h.onOpen?.();
    });
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      this.lastHeard = Date.now();
      if (msg.t === 'ping') { safeSend(conn, { t: 'pong' }); return; }
      if (msg.t === 'bye') { this.closed = true; this.h.onEnded?.(); return; }
      this.h.onMessage?.(msg);
    });
    conn.on('close', () => { clearTimeout(opening); this.lost(conn); });
    conn.on('error', () => { clearTimeout(opening); this.lost(conn); });
  }

  lost(conn) {
    if (this.closed || this.conn !== conn) return;
    this.conn = null;
    if (!this.everConnected) { this.h.onError?.('noroom'); return; }
    this.h.onLost?.();
    this.retryLater();
  }

  retryLater() {
    if (this.closed || this.retrying) return;
    this.tries++;
    if (this.tries > 8) { this.closed = true; this.h.onEnded?.('lost'); return; }
    this.retrying = true;
    setTimeout(() => { this.retrying = false; if (!this.closed && !this.conn) this.connect(); }, Math.min(1000 * this.tries, 5000));
  }

  send(msg) { safeSend(this.conn, msg); }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    safeSend(this.conn, { t: 'bye' });
    setTimeout(() => { try { this.peer?.destroy(); } catch (e) { /* ignore */ } }, 300);
  }
}
