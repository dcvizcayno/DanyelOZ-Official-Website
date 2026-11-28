// Playwright test for danyeloz-embeds/videos.html (video carousel, run r-20261122-1215-video-playlists T-002, C-2).
//   env -u GITHUB_TOKEN -u GH_TOKEN node tests/widgets/videos.js
// The page is served at its real https URL from the local danyeloz-embeds folder (a real origin for localStorage).
// gviz CSV comes from tests/widgets/fixtures/video_*.csv through mock-sheet.js; a tab left out answers with Sheet1, as
// gviz does. The channel API (CONFIG.apiUrl) is mocked. No network. Runs at 1400 and 390 px.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');
const mock = require('./mock-sheet');

const PAGE = mock.ORIGIN + 'videos.html';
const FILE = path.join(mock.EMBEDS, 'videos.html');
const API = /^https:\/\/script\.google\.com\//;
const GVIZ = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/gviz\/tq\?/;
const TABS = { video_playlists: 'video_playlists.csv', playlist_videos: 'video_playlist_videos.csv' };
const PID = 'PLd786SAFI2_utuzmRXPE1-uN2-vQbdAE3';
const CHANNEL = 'https://www.youtube.com/@danyeloz1554/videos';
const TAGLINE = 'MUSIC VIDEOS <img src=x onerror="window.__pwn=1">';
const LIST_TITLES = ['Pos One', '<img src=x onerror="window.__pwn=2">Planted Two', 'Pos Three', 'Pos Nine', 'Pos Ten | Official Video'];
const LIST_IDS = ['mvPos01xxxx', 'mvPos02xxxx', 'mvPos03xxxx', 'mvPos09xxxx', 'mvPos10xxxx'];
const API_DATA = { videos: [
  { id: 'chAll01xxxx', title: 'Channel One <b onmouseover="window.__pwn=3">x</b>', published: '2026-05-01T00:00:00Z', seconds: 180, views: 12, embeddable: true },
  { id: 'bad id!', title: 'Bad Id', published: '', seconds: 1, views: 1 },
  { id: '"><img src=x onerror=window.__pwn=4>', title: 'Html Id', published: '', seconds: 1, views: 1 },
  { id: 'chAll02xxxx', title: 'Channel Two', published: '2026-04-01T00:00:00Z', seconds: 200, views: 5, embeddable: true }
] };
let checks = 0;
function ok(cond, msg) { assert.ok(cond, msg); checks++; }
function eq(a, b, msg) { assert.deepStrictEqual(a, b, msg); checks++; }

// opts: query, tabs (gviz map), fail (tab names answering 500), api (object or status), cache ({key: value} seeded
// into localStorage before the page runs), ctx (reuse a context).
async function open(browser, width, opts) {
  opts = opts || {};
  const ctx = opts.ctx || await browser.newContext({ viewport: { width, height: 900 } });
  const log = [];
  if (!opts.ctx) {
    ctx._log = log;
    if (opts.cache) await ctx.addInitScript(c => { if (location.hostname === 'dcvizcayno.github.io') for (const k in c) localStorage.setItem(k, JSON.stringify(c[k])); }, opts.cache);
    await ctx.route(/^https?:\/\//, r => {
      const url = r.request().url();
      ctx._log.push(url);
      const cors = { 'Access-Control-Allow-Origin': '*' };
      if (url.split('?')[0] === PAGE) return r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(FILE, 'utf8') });
      if (API.test(url)) {
        const a = ctx._opts.api === undefined ? API_DATA : ctx._opts.api;
        if (typeof a === 'number') return r.fulfill({ status: a, contentType: 'text/plain', body: '', headers: cors });
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(a), headers: cors });
      }
      if (GVIZ.test(url) && (ctx._opts.fail || []).indexOf(new URL(url).searchParams.get('sheet')) >= 0) return r.fulfill({ status: 500, contentType: 'text/plain', body: '', headers: cors });
      const res = mock.resolve(url, ctx._opts.tabs);
      if (!res) return r.abort();
      return r.fulfill({ status: res.status, contentType: res.contentType, body: res.body, headers: cors });
    });
  }
  ctx._opts = opts;
  const start = ctx._log.length;
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(PAGE + (opts.query || ''));
  return { ctx, page, errors, reqs: () => ctx._log.slice(start) };
}

const ready = page => page.waitForSelector('#dzTrack .dz-card:not(.skel), #dzTrack .dz-msg', { timeout: 10000 });
const cardData = page => page.$$eval('#dzTrack .dz-card', cs => cs.map(c => ({ label: c.getAttribute('aria-label'), i: c.dataset.i,
  src: c.querySelector('img').getAttribute('src'), name: c.querySelector('.dz-name').firstChild.textContent })));
const msg = page => page.$eval('#dzTrack .dz-msg', m => ({ text: m.textContent, links: Array.from(m.querySelectorAll('a')).map(a => a.href),
  retry: !!m.querySelector('button.dz-retry') }));

async function common(page, errors, width, L) {
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  eq(w[0], w[1], L + ': scrollWidth equals the viewport ' + w);
  const links = await page.$$eval('a[href]', as => as.map(a => [a.href, a.target, a.rel]));
  for (const [h, t, r] of links) {
    ok(/^https:\/\/www\.youtube\.com\//.test(h), L + ': link on www.youtube.com ' + h);
    eq([t, r], ['_blank', 'noopener noreferrer'], L + ': link opens a new tab without opener or referrer ' + h);
  }
  const imgs = await page.$$eval('img', is => is.map(i => i.getAttribute('src')));
  for (const s of imgs) ok(/^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/(maxresdefault|hqdefault)\.jpg$/.test(s), L + ': thumbnail on i.ytimg.com ' + s);
  eq(await page.evaluate(() => window.__pwn), undefined, L + ': planted HTML never ran');
  eq(errors, [], L + ': no page errors');
}

async function listMode(browser, width) {
  const L = width + ' list';
  const { ctx, page, errors, reqs } = await open(browser, width, { query: '?list=music-videos', tabs: TABS });
  await ready(page);
  await page.hover('#dzTrack');                                   // pauses auto-rotate for the checks below
  const cards = await cardData(page);
  eq(cards.map(c => c.label), LIST_TITLES, L + ': only the playlist videos, in position order, bad ids skipped');
  eq(cards.map(c => c.i), ['0', '1', '2', '3', '4'], L + ': card indexes');
  // Images are aborted in the test, so a card may already have fallen back from maxresdefault to hqdefault.
  eq(cards.map(c => c.src.replace('/hqdefault.jpg', '/maxresdefault.jpg')), LIST_IDS.map(id => 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg'), L + ': thumbnails from the ids');
  eq([cards[1].name, cards[4].name], [LIST_TITLES[1], 'Pos Ten'], L + ': card titles as text, shortened at " | "');
  eq(await page.$eval('#dzBrand small', s => s.textContent), TAGLINE, L + ': tagline from the tab, as text');
  eq(await page.$$eval('#dzBrand *', e => e.map(x => x.tagName)), ['SMALL'], L + ': no element planted in the brand');
  eq(await page.$eval('#dzStage', s => s.getAttribute('aria-label')), 'Danyel OZ Music Videos', L + ': stage label from the tab title');
  eq(await page.$eval('#dzCount', c => c.textContent), '01 / 05', L + ': count');
  eq(await page.$eval('#dzSub', a => a.href), 'https://www.youtube.com/@danyeloz1554?sub_confirmation=1', L + ': subscribe button');
  const r = reqs();
  eq(r.filter(u => API.test(u)), [], L + ': no channel API request in list mode');
  ok(r.some(u => /sheet=video_playlists/.test(u)) && r.some(u => /sheet=playlist_videos/.test(u)), L + ': both tabs read');

  // Interactions: arrows, keyboard, drag.
  await page.click('#dzNext');
  eq(await page.$eval('#dzCount', c => c.textContent), '02 / 05', L + ': next arrow');
  eq(await page.$eval('#dzTitle', t => t.textContent), LIST_TITLES[1], L + ': planted title in the info row stays text');
  await page.click('#dzPrev');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  eq(await page.$eval('#dzCount', c => c.textContent), '03 / 05', L + ': keyboard arrows');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  const box = await page.$eval('#dzStage', s => { const b = s.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.move(box[0], box[1]);
  await page.mouse.down();
  for (let x = 0; x <= 200; x += 20) await page.mouse.move(box[0] - x, box[1]);
  await page.mouse.up();
  ok(await page.$eval('#dzCount', c => c.textContent) !== '01 / 05', L + ': drag moves the carousel');

  // Player: nocookie host, prev and next, non-embeddable opens YouTube instead, Escape closes.
  await page.evaluate(() => { while (document.querySelector('#dzCount b').textContent !== '01') document.getElementById('dzPrev').click(); });
  await page.click('#dzPlay');
  const src = await page.$eval('#dzPlayer iframe', f => f.src);
  const u = new URL(src);
  eq([u.protocol, u.host, u.pathname], ['https:', 'www.youtube-nocookie.com', '/embed/mvPos01xxxx'], L + ': player iframe on youtube-nocookie.com');
  eq(await page.$eval('#dzExt', a => a.href), 'https://www.youtube.com/watch?v=mvPos01xxxx&list=' + PID, L + ': watch link in the playlist');
  await page.click('#dzMNext');
  eq(new URL(await page.$eval('#dzPlayer iframe', f => f.src)).pathname, '/embed/mvPos02xxxx', L + ': player next');
  eq(await page.$eval('#dzNow', n => n.textContent), LIST_TITLES[1], L + ': player title as text');
  await page.click('#dzMPrev');
  eq(new URL(await page.$eval('#dzPlayer iframe', f => f.src)).pathname, '/embed/mvPos01xxxx', L + ': player previous');
  await page.keyboard.press('Escape');
  eq([await page.$eval('#dzModal', m => m.classList.contains('open')), await page.$$eval('#dzPlayer iframe', f => f.length)], [false, 0], L + ': Escape closes and stops the player');
  await page.evaluate(() => { for (let i = 0; i < 3; i++) document.getElementById('dzNext').click(); });   // Pos Nine: not embeddable
  const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('#dzPlay')]);
  await pop.waitForLoadState().catch(() => {});                    // the popup's request is aborted (no network)
  ok(ctx._log.indexOf('https://www.youtube.com/watch?v=mvPos09xxxx&list=' + PID) >= 0, L + ': a non-embeddable video opens on YouTube');
  ok(!(await page.$eval('#dzModal', m => m.classList.contains('open'))), L + ': no player for a non-embeddable video');
  await pop.close();
  await common(page, errors, width, L);

  // A second list in the same browser: its own cache key.
  const b = await open(browser, width, { ctx, query: '?list=shorts', tabs: TABS });
  await ready(b.page);
  eq((await cardData(b.page)).map(c => c.label), ['Short One', 'Short Two'], L + ': second list shows its own videos');
  eq(await b.page.$eval('#dzBrand small', s => s.textContent), 'SHORTS', L + ': second list tagline');
  const keys = await b.page.evaluate(() => Object.keys(localStorage).sort());
  eq(keys, ['dz_carousel_list_music-videos', 'dz_carousel_list_shorts'], L + ': one cache key per list');
  const cached = await b.page.evaluate(() => JSON.parse(localStorage.getItem('dz_carousel_list_music-videos')));
  eq([cached.items.map(v => v.id), cached.meta.playlist_id], [LIST_IDS, PID], L + ': list cache holds its videos and playlist id');
  await common(b.page, b.errors, width, L + ' shorts');

  // A list with a bad playlist_id still plays its videos; the watch link leaves the list out.
  const c = await open(browser, width, { ctx, query: '?list=bad-id-list', tabs: TABS });
  await ready(c.page);
  await c.page.hover('#dzTrack');
  await c.page.click('#dzPlay');
  eq(await c.page.$eval('#dzExt', a => a.href), 'https://www.youtube.com/watch?v=bdPos01xxxx', L + ': bad playlist_id never reaches a link');
  await ctx.close();
}

async function fallbacks(browser, width) {
  const L = width + ' fallback';
  for (const q of ['?list=nope', '?list=hidden-list', '?list=BAD!', '?list=']) {
    const { ctx, page, errors, reqs } = await open(browser, width, { query: q, tabs: TABS });
    await ready(page);
    const m = await msg(page);
    ok(/isn't available/.test(m.text), L + ' ' + q + ': friendly message');
    eq(m.links, [CHANNEL], L + ' ' + q + ': Watch on YouTube links to the channel');
    eq(await page.$$eval('#dzTrack .dz-card', c => c.length), 0, L + ' ' + q + ': no cards');
    eq(reqs().filter(u => API.test(u)), [], L + ' ' + q + ': no channel API request');
    if (q === '?list=BAD!' || q === '?list=') eq(reqs().filter(u => GVIZ.test(u)), [], L + ' ' + q + ': invalid key reads nothing');
    await common(page, errors, width, L + ' ' + q);
    await ctx.close();
  }

  // Missing playlist_videos tab (answers with Sheet1): link to the playlist, never the channel.
  let o = await open(browser, width, { query: '?list=music-videos', tabs: { video_playlists: 'video_playlists.csv' } });
  await ready(o.page);
  let m = await msg(o.page);
  eq([m.links, m.retry], [['https://www.youtube.com/playlist?list=' + PID], true], L + ' missing playlist_videos: playlist link and Try again');
  eq(o.reqs().filter(u => API.test(u)), [], L + ' missing playlist_videos: no channel API request');
  eq(await o.page.$eval('#dzBrand small', s => s.textContent), TAGLINE, L + ' missing playlist_videos: tagline still from the tab');
  await common(o.page, o.errors, width, L + ' missing playlist_videos');
  await o.ctx.close();

  // Missing video_playlists tab: no playlist id is known, so no link at all (never the channel).
  o = await open(browser, width, { query: '?list=music-videos', tabs: { playlist_videos: 'video_playlist_videos.csv' } });
  await ready(o.page);
  m = await msg(o.page);
  eq([m.links, m.retry], [[], true], L + ' missing video_playlists: message and Try again, no link');
  await o.page.click('#dzTrack .dz-retry');
  await ready(o.page);
  eq(o.reqs().filter(u => API.test(u)), [], L + ' missing video_playlists: no channel API request, also after Try again');
  await common(o.page, o.errors, width, L + ' missing video_playlists');
  await o.ctx.close();

  // Failed load with a stale cache: the list's own cache shows.
  const stale = { 'dz_carousel_list_music-videos': { t: 0, items: [{ id: 'cacheVid01x', title: 'Cached One' }, { id: 'bad', title: 'Bad' }],
    meta: { playlist_id: PID, title: 'Music Videos', tagline: 'CACHED TAG' } },
  'dz_carousel_list_shorts': { t: 0, items: [{ id: 'otherList01', title: 'Other List' }], meta: null } };
  o = await open(browser, width, { query: '?list=music-videos', tabs: TABS, fail: ['video_playlists', 'playlist_videos'], cache: stale });
  await ready(o.page);
  await o.page.waitForTimeout(500);
  eq((await cardData(o.page)).map(c => c.label), ['Cached One'], L + ' failed with cache: the list cache shows, bad ids dropped');
  eq(await o.page.$eval('#dzBrand small', s => s.textContent), 'CACHED TAG', L + ' failed with cache: cached tagline');
  ok(o.reqs().some(u => GVIZ.test(u)), L + ' failed with cache: a stale cache still tries the tabs');
  eq(o.reqs().filter(u => API.test(u)), [], L + ' failed with cache: no channel API request');
  await common(o.page, o.errors, width, L + ' failed with cache');
  await o.ctx.close();

  // Failed load without a cache: link to that playlist.
  o = await open(browser, width, { query: '?list=music-videos', tabs: TABS, fail: ['playlist_videos'] });
  await ready(o.page);
  m = await msg(o.page);
  eq(m.links, ['https://www.youtube.com/playlist?list=' + PID], L + ' failed without cache: playlist link');
  eq(o.reqs().filter(u => API.test(u)), [], L + ' failed without cache: no channel API request');
  await common(o.page, o.errors, width, L + ' failed without cache');
  await o.ctx.close();
}

async function channelMode(browser, width) {
  const L = width + ' channel';
  let o = await open(browser, width, { tabs: TABS });
  await ready(o.page);
  eq((await cardData(o.page)).map(c => c.label), ['Channel One <b onmouseover="window.__pwn=3">x</b>', 'Channel Two'], L + ': API videos, bad ids skipped');
  eq(await o.page.$eval('#dzBrand small', s => s.textContent), 'LATEST RELEASES', L + ': settings tagline');
  ok(o.reqs().some(u => API.test(u)), L + ': uses the channel API');
  eq(o.reqs().filter(u => /rss2json|allorigins/.test(u)), [], L + ': no proxies');
  eq(await o.page.evaluate(() => Object.keys(localStorage)), ['dz_carousel_UCQGcyCmSjCwLXNLbuPnGMhg'], L + ': channel cache key');
  await o.page.hover('#dzTrack .dz-card.active');
  await common(o.page, o.errors, width, L);
  await o.ctx.close();

  o = await open(browser, width, { tabs: TABS, api: 500 });
  await ready(o.page);
  const m = await msg(o.page);
  eq([m.links, m.retry], [[CHANNEL], true], L + ' API down: channel link and Try again');
  await common(o.page, o.errors, width, L + ' API down');
  await o.ctx.close();
}

async function sandbox(browser, width) {
  const L = width + ' sandbox';
  const { ctx, page, frame, errors, navs, popups } = await mock.sandboxPage(browser, width, 'videos.html?list=music-videos', { tabs: TABS });
  await frame.waitForSelector('#dzTrack .dz-card:not(.skel)', { timeout: 10000 });
  ok(await frame.evaluate(() => window.top !== window), L + ': runs framed');
  const navBase = navs.length;
  eq((await frame.$$eval('#dzTrack .dz-card', cs => cs.map(c => c.getAttribute('aria-label')))), LIST_TITLES, L + ': playlist in the frame');
  await frame.click('#dzNext');
  await frame.press('#dzNext', 'ArrowRight');
  const stage = await (await frame.$('#dzStage')).boundingBox();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.down();
  for (let x = 0; x <= 200; x += 20) await page.mouse.move(stage.x + stage.width / 2 - x, stage.y + stage.height / 2);
  await page.mouse.up();
  const w = await frame.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  eq(w[0], w[1], L + ': scrollWidth equals the frame width ' + w);
  eq(navs.length, navBase, L + ': no navigation');
  eq(popups.length, 0, L + ': no window opened');
  eq(await frame.evaluate(() => window.__pwn), undefined, L + ': planted HTML never ran');
  eq(errors, [], L + ': no page errors');
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const w of [1400, 390]) {
      await listMode(browser, w); await fallbacks(browser, w); await channelMode(browser, w); await sandbox(browser, w);
      console.log(w + ' px: ok');
    }
  } finally { await browser.close(); }
  console.log('videos: ' + checks + ' checks');
  console.log('PASSED');
})().catch(e => { console.error(e); process.exit(1); });
