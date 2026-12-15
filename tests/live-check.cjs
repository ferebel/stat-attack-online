// Checks a deployed copy of the game in a real browser: the page and its files load
// (English and Portuguese cards), the language switch, card stories and the About page work, a game
// against the computer plays, two browsers can meet in an online room, and the anonymous visit
// counter counts visits and game events. The counter's pings are caught here and never sent, so
// checks never show up in the family's visit counts.
//
//   node tests/live-check.cjs [url] [screenshot-folder]
//
// Default url: https://ferebel.github.io/stat-attack-online/
// Needs Playwright with Chromium. Uses HTTPS_PROXY if it is set.

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const URL_ = process.argv[2] || 'https://ferebel.github.io/stat-attack-online/';
const OUT = process.argv[3] || path.join(require('os').tmpdir(), 'stat-attack-live-check');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const ok = (name, detail = '') => { results.push({ name, ok: true, detail }); console.log(`PASS  ${name}${detail ? ': ' + detail : ''}`); };
const bad = (name, detail = '') => { results.push({ name, ok: false, detail }); console.log(`FAIL  ${name}${detail ? ': ' + detail : ''}`); };

(async () => {
  const launch = {};
  if (process.env.HTTPS_PROXY) launch.proxy = { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' };
  const browser = await chromium.launch(launch);
  const problems = [];
  const failed = [];
  const counts = []; // the visit counter's pings, caught before they leave
  const open = async (name, viewport) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'en-GB' });
    await ctx.addInitScript(() => { window.goatcounter = { allow_local: true }; }); // count on a local copy too
    await ctx.route(/goatcounter\.com\/count/, (route) => {
      counts.push({ who: name, ...Object.fromEntries(new URL(route.request().url()).searchParams) });
      return route.fulfill({ status: 204 });
    });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name}: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
    page.on('requestfailed', (r) => failed.push(`failed ${r.url()} ${r.failure()?.errorText || ''}`));
    await page.goto(URL_, { waitUntil: 'networkidle', timeout: 60000 });
    return page;
  };
  const state = (page) => page.evaluate(() => {
    const v = window.__statAttack.S.view;
    return v && { phase: v.phase, active: v.active, me: v.me, stage: v.meme && v.meme.stage, owner: v.meme && v.meme.owner, ans: v.meme && v.meme.myAnswer, ready: v.ready, round: v.round };
  });
  async function step(page) {
    const st = await state(page);
    if (!st) return null;
    const t = { timeout: 2500 };
    if (st.phase === 'choose' && st.active === st.me) await page.locator('.stat-btn').nth(Math.floor(Math.random() * 3)).click({ force: true, ...t }).catch(() => {});
    else if (st.phase === 'reveal' && !st.ready.includes(st.me)) await page.locator('.btn-next').click(t).catch(() => {});
    else if (st.phase === 'meme') {
      if (st.stage === 'intro' && st.owner === st.me) await page.locator('text=GO!').click(t).catch(() => {});
      else if (st.stage === 'go' && st.ans == null) await page.locator('.btn-sing').click({ force: true, ...t }).catch(() => {});
      else if (st.stage === 'pick' && st.ans == null) await page.locator('.cookie').first().click(t).catch(() => {});
      else if (st.stage === 'joke' && st.ans == null && st.owner !== st.me) await page.locator('.vote').first().click(t).catch(() => {});
      else if (st.stage === 'result' && !st.ready.includes(st.me)) await page.locator('.btn-next').click(t).catch(() => {});
    }
    return st;
  }

  try {
    // 1. the page and its files
    const home = await open('home', { width: 390, height: 844 });
    const title = await home.title();
    const hasApp = await home.locator('text=Play with friends').count();
    const fontsOk = await home.evaluate(async () => { await document.fonts.ready; return document.fonts.check('20px Luckiest') && document.fonts.check('20px Lilita'); });
    const peerOk = await home.evaluate(() => typeof window.Peer === 'function');
    await home.screenshot({ path: path.join(OUT, '1-home.png') });
    if (title.includes('STAT ATTACK') && hasApp) ok('page loads', title); else bad('page loads', title);
    if (fontsOk) ok('fonts load'); else bad('fonts load');
    if (peerOk) ok('online library loads'); else bad('online library loads');
    const manifest = await home.evaluate(async () => (await fetch('manifest.webmanifest')).ok);
    if (manifest) ok('app manifest'); else bad('app manifest');
    const imgs = await home.evaluate(async () => {
      const { DATA } = await import('./js/cards.js');
      const codes = DATA.cards.map((c) => c.code).concat(['back', 'rules', 'rules2']);
      const urls = codes.flatMap((c) => ['', 'pt/'].flatMap((l) => [`assets/cards/${l}lg/${c}.webp`, `assets/cards/${l}sm/${c}.webp`]))
        .concat(['assets/flags/gb.svg', 'assets/flags/br.svg'])
        .concat(Object.values((await import('./js/clips.js')).CLIPS).map((c) => c.file));
      const res = await Promise.all(urls.map((u) => fetch(u, { method: 'HEAD' }).then((r) => r.ok).catch(() => false)));
      return { total: urls.length, missing: urls.filter((u, i) => !res[i]) };
    });
    if (!imgs.missing.length) ok('all card images and sounds', `${imgs.total} files, English and Portuguese`); else bad('all card images and sounds', imgs.missing.slice(0, 5).join(', '));

    // the flag button switches to Portuguese and back; a card shows its story
    await home.click('.flag-btn');
    await home.click('.lang-opt >> nth=1');
    await home.waitForSelector('text=Contra o computador', { timeout: 5000 });
    const ptLang = await home.evaluate(() => document.documentElement.lang);
    await home.click('text=Cartas');
    await home.click('.grid-card >> nth=0');
    await home.waitForSelector('.story-text', { timeout: 5000 });
    const ptStory = (await home.textContent('.story-text')).trim();
    await home.waitForTimeout(600);
    await home.screenshot({ path: path.join(OUT, '1b-story-pt.png') });
    await home.click('.zoom');
    await home.click('.flag-btn');
    await home.click('.lang-opt >> nth=0');
    await home.waitForSelector('.screen.collection', { timeout: 5000 });
    await home.click('.grid-card >> nth=0');
    await home.waitForSelector('.story-text', { timeout: 5000 });
    const enStory = (await home.textContent('.story-text')).trim();
    await home.click('.zoom');
    // the About page: the original drawings gallery and the credits
    await home.click('text=Back');
    await home.click('text=About the game');
    await home.waitForFunction(() => { const i = document.querySelector('.drawing'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 });
    await home.click('.gal-btn.next');
    await home.waitForTimeout(800);
    const gal = await home.evaluate(async () => {
      const { DRAWINGS } = await import('./js/drawings.js');
      const res = await Promise.all(DRAWINGS.map(([c]) => fetch(`assets/drawings/${c}.webp`, { method: 'HEAD' }).then((r) => r.ok).catch(() => false)));
      return { n: DRAWINGS.length, missing: DRAWINGS.filter((d, i) => !res[i]).map((d) => d[0]), count: document.querySelector('.gal-count').textContent, credits: document.querySelectorAll('.credit-row').length,
        kofi: [...document.querySelectorAll('a.kofi')].map((a) => a.href.startsWith('https://ko-fi.com/') && a.target === '_blank' && a.rel.includes('noopener')).join() };
    });
    await home.screenshot({ path: path.join(OUT, '1c-about.png') });
    if (gal.n > 0 && !gal.missing.length && gal.count.startsWith('2 /') && gal.credits > 0 && gal.kofi === 'true') ok('about page', `${gal.n} drawings, gallery at ${gal.count}, ${gal.credits} credits, tip link`);
    else bad('about page', JSON.stringify(gal));
    await home.goto(URL_, { waitUntil: 'networkidle', timeout: 60000 });
    const enAgain = await home.locator('text=Play vs computer').count();
    if (ptLang === 'pt-BR' && ptStory && enStory && ptStory !== enStory && enAgain) ok('language switch and card stories', `"${enStory.slice(0, 40)}…"`);
    else bad('language switch and card stories', `lang ${ptLang}, pt "${ptStory.slice(0, 30)}", en "${enStory.slice(0, 30)}", english home ${enAgain}`);

    // 2. a game against the computer
    await home.fill('.name-input', 'Tester');
    await home.click('text=Play vs computer');
    await home.click('text=START!');
    let rounds = 0;
    for (let i = 0; i < 120 && rounds < 4; i++) { const st = await step(home); rounds = st ? st.round - 1 : 0; await home.waitForTimeout(400); }
    await home.screenshot({ path: path.join(OUT, '2-solo.png') });
    if (rounds >= 3) ok('game vs computer', `${rounds} rounds played`); else bad('game vs computer', `only ${rounds} rounds`);

    // 3. an online room on the real matchmaking server
    const host = await open('host', { width: 1024, height: 768 });
    const guest = await open('guest', { width: 390, height: 844 });
    await host.fill('.name-input', 'Host');
    await guest.fill('.name-input', 'Guest');
    await host.click('text=Play with friends');
    await host.click('text=Create a room');
    const t0 = Date.now();
    await host.waitForSelector('.code-big', { timeout: 30000 });
    const code = (await host.textContent('.code-big')).trim();
    ok('create a room', `code ${code} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    await guest.click('text=Play with friends');
    await guest.fill('.code-input', code);
    const t1 = Date.now();
    await guest.click('button:has-text("Join")');
    await host.waitForFunction(() => window.__statAttack.S.lobby.members.length === 2, null, { timeout: 45000 });
    await guest.waitForSelector('text=Waiting for the host', { timeout: 15000 });
    ok('friend joins by code', `${((Date.now() - t1) / 1000).toFixed(1)}s`);
    await host.screenshot({ path: path.join(OUT, '3-lobby.png') });
    await host.click('text=START!');
    await guest.waitForSelector('.screen.game', { timeout: 20000 });
    let r2 = 0;
    for (let i = 0; i < 200 && r2 < 5; i++) {
      await step(host);
      const st = await step(guest);
      r2 = st ? st.round - 1 : 0;
      await host.waitForTimeout(300);
    }
    await host.screenshot({ path: path.join(OUT, '4-online-host.png') });
    await guest.screenshot({ path: path.join(OUT, '5-online-guest.png') });
    const same = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__statAttack.S.view.round)));
    if (r2 >= 4 && Math.abs(same[0] - same[1]) <= 1) ok('online game', `${r2} rounds, both screens in step`); else bad('online game', `rounds ${r2}, host ${same[0]}, guest ${same[1]}`);
    await host.waitForFunction(() => window.__statAttack.S.view.phase === 'choose', null, { timeout: 30000 });
    await host.click('.game-top .icon-btn >> nth=0');
    await host.click('.modal .btn-red');
    await guest.waitForSelector('text=The host closed the room', { timeout: 20000 });
    ok('closing the room tells the guest');

    // 4. the visit counter: a count for every page load and the game events, never the room code
    await host.waitForTimeout(500);
    const visits = counts.filter((c) => !c.e);
    const events = new Set(counts.filter((c) => c.e).map((c) => c.p));
    const want = ['game-vs-computer', 'room-created', 'room-joined', 'game-online'];
    const leaks = counts.filter((c) => /room=/.test(c.q || '') || (!c.e && c.p !== new URL(URL_).pathname));
    if (visits.length >= 3 && want.every((w) => events.has(w)) && !leaks.length) {
      ok('visit counter', `${visits.length} visits and ${counts.length - visits.length} game events counted (caught by this check, not sent)`);
    } else bad('visit counter', JSON.stringify({ visits: visits.length, events: [...events], leaks: leaks.slice(0, 2) }));
  } catch (e) {
    bad('unexpected stop', e.message.split('\n')[0]);
  }

  if (failed.length) bad('no failed downloads', [...new Set(failed)].slice(0, 6).join(' | ')); else ok('no failed downloads');
  if (problems.length) bad('no page errors', [...new Set(problems)].slice(0, 6).join(' | ')); else ok('no page errors');
  await browser.close();
  const fails = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fails}/${results.length} checks passed. Screenshots: ${OUT}`);
  process.exit(fails ? 1 : 0);
})();
