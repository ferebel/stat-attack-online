// Anonymous counts for the family's GoatCounter page (https://statattack.goatcounter.com):
// one count per visit, plus a few game events (a game started, a room created...).
// GoatCounter uses no cookies and gets no names, room codes or anything personal.
// Its small script is vendor/goatcounter-count.js, loaded after this one by index.html.

// Count every visit as the plain page, whatever is in the address (an invite link's room
// code is taken out by app.js before the counter runs anyway).
window.goatcounter = Object.assign(window.goatcounter || {}, { path: () => location.pathname });

const waiting = [];

// Count one event, e.g. track('game-vs-computer', 'Game vs computer started').
// Nothing happens if the counter is blocked (some ad blockers do).
export function track(name, title) {
  const gc = window.goatcounter;
  if (gc && typeof gc.count === 'function') {
    try { gc.count({ path: name, title: title || name, event: true }); } catch { /* never break the game */ }
  } else if (document.readyState !== 'complete') waiting.push([name, title]);
}

// events from before the counter script had loaded
window.addEventListener('load', () => { for (const [name, title] of waiting.splice(0)) track(name, title); });
