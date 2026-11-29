// Playwright test: pre-save link and QR on upcoming-details.html, pre-save link and small Bandcamp player on
// in-progress.html (Behind the Scenes). Pages are served at their real https URLs from the local danyeloz-embeds
// folder; the Song Database CSV is mocked per case (planted bad data included); everything else on the network is
// blocked or stubbed. Clock fixed at Nov 29, 2026 (Manila). Runs at 1400 and 390 px.
//   env -u GITHUB_TOKEN -u GH_TOKEN node tests/widgets/presave.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const EMBEDS = process.env.EMBEDS_DIR || 'E:/Projects/danyeloz-embeds';
const ORIGIN = 'https://dcvizcayno.github.io/danyeloz-embeds/';
const GVIZ = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/gviz\/tq\?/;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const DK = 'https://distrokid.com/hyperfollow/danyeloz/victoria';
const QR_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const QR = 'https://drive.google.com/file/d/' + QR_ID + '/view';
const EMBED = '<iframe style="border: 0; width: 100%; height: 120px;" src="https://bandcamp.com/EmbeddedPlayer/track=1234567890/size=large/bgcol=ffffff/linkcol=0687f5/tracklist=false/artwork=small/transparent=true/" seamless><a href="https://danyeloz.bandcamp.com/track/victoria">Victoria by Danyel OZ</a></iframe>';
const HEAD = ['song_id', 'song_title', 'release_date', 'release_type', 'song_genre', 'song_description', 'song_ISRC', 'song_qr',
  'song_upc', 'record_label', 'yt_video_link', 'spotify_link', 'appl_music_link', 'amazon_link', 'bandcamp_embed', 'song_arts',
  'distro_kid_presave_url', 'presave_qr'];

function csv(rows) {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  return [HEAD].concat(rows.map(r => HEAD.map(h => r[h] || ''))).map(r => r.map(q).join(',')).join('\n');
}
const victoria = o => Object.assign({ song_title: 'Victoria', release_date: '2026-11-30', release_type: 'Single', song_genre: 'Pop/Alt R&B',
  song_description: 'Dream love.\n\nStory.', bandcamp_embed: EMBED, distro_kid_presave_url: DK, presave_qr: QR }, o);
const later = { song_title: 'Dahlia', release_date: '2026-12-07', release_type: 'Single', distro_kid_presave_url: 'https://distrokid.com/hyperfollow/danyeloz/dahlia' };
const released = { song_title: 'Carmen', release_date: '2026-11-02', release_type: 'Single', distro_kid_presave_url: 'https://distrokid.com/hyperfollow/danyeloz/carmen' };

let checks = 0;
function ok(c, m) { assert.ok(c, m); checks++; }
function eq(a, b, m) { assert.deepStrictEqual(a, b, m); checks++; }

async function open(browser, width, file, rows, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Asia/Manila' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-11-29T10:00:00+08:00'));
  const errors = [], seen = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    seen.push(url);
    if (url.split('?')[0] === ORIGIN + file) return route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(EMBEDS, file), 'utf8') });
    if (GVIZ.test(url)) return route.fulfill({ status: 200, contentType: 'text/csv', body: csv(rows) });
    if (url.startsWith('https://drive.google.com/thumbnail')) return opts.qrFails ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (url.startsWith('https://bandcamp.com/EmbeddedPlayer/')) return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>player</p>' });
    return route.abort();
  });
  await page.goto(ORIGIN + file);
  return { ctx, page, errors, seen };
}
async function settle(page, sel) { await page.waitForSelector(sel, { timeout: 5000 }); await page.waitForTimeout(150); }
async function noSideScroll(page, m) { ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), m + ': no sideways scroll'); }

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1400, 390]) {
      /* ---------- upcoming-details.html ---------- */
      let t = await open(browser, width, 'upcoming-details.html', [victoria(), later, released]);
      await settle(t.page, '.ozd-presave');
      let d = await t.page.evaluate(() => {
        const a = document.querySelector('.ozd-pre'), img = document.querySelector('.ozd-qr img');
        return { title: document.querySelector('.ozd-title').textContent, href: a && a.getAttribute('href'), target: a && a.target, rel: a && a.rel,
          text: a && a.textContent, img: img && img.getAttribute('src'), alt: img && img.alt, cap: (document.querySelector('.ozd-qr figcaption') || {}).textContent,
          loaded: img && img.complete && img.naturalWidth > 0 };
      });
      eq(d.title, 'Victoria', width + ' details: next song');
      eq([d.href, d.target, d.rel, d.text], [DK, '_blank', 'noopener', 'Pre-save on Spotify'], width + ' details: pre-save button');
      eq(d.img, 'https://drive.google.com/thumbnail?id=' + QR_ID + '&sz=w400', width + ' details: QR from Drive');
      ok(d.loaded, width + ' details: QR shows');
      ok(/Spotify Pre-Save QR/.test(d.cap) && /Victoria/.test(d.alt), width + ' details: QR caption and alt');
      await noSideScroll(t.page, width + ' details');
      eq(t.errors, [], width + ' details: no script errors');
      await t.ctx.close();

      // QR image fails to load: the QR block goes, the button stays
      t = await open(browser, width, 'upcoming-details.html', [victoria()], { qrFails: true });
      await settle(t.page, '.ozd-pre');
      await t.page.waitForFunction(() => !document.querySelector('.ozd-qr'), null, { timeout: 5000 });
      ok(true, width + ' details: broken QR image removed');
      await t.ctx.close();

      // Planted bad data: no button for a non-DistroKid link, no QR from another host, markup stays text
      for (const bad of ['javascript:alert(1)', 'https://distrokid.com.evil.io/hyperfollow/a/b', 'http://distrokid.com/hyperfollow/a/b',
        'https://evil.io/?u=https://distrokid.com/hyperfollow/a/b', 'https://distrokid.com/hyperfollow/a/b"><img src=x onerror=window.__pwn=1>']) {
        t = await open(browser, width, 'upcoming-details.html', [victoria({ distro_kid_presave_url: bad })]);
        await settle(t.page, '.ozd-title');
        eq(await t.page.evaluate(() => [!!document.querySelector('.ozd-presave'), window.__pwn || 0]), [false, 0], width + ' details: refuses ' + bad.slice(0, 40));
        await t.ctx.close();
      }
      t = await open(browser, width, 'upcoming-details.html', [victoria({ song_title: 'Vic<img src=x onerror=window.__pwn=2>', presave_qr: 'https://evil.io/qr.png' })]);
      await settle(t.page, '.ozd-pre');
      d = await t.page.evaluate(() => ({ qr: !!document.querySelector('.ozd-qr'), pwn: window.__pwn || 0, imgs: document.querySelectorAll('#ozd img').length,
        label: document.querySelector('.ozd-pre').getAttribute('aria-label') }));
      eq([d.qr, d.pwn, d.imgs], [false, 0, 0], width + ' details: QR only from Drive; title markup stays text');
      ok(/Vic<img/.test(d.label), width + ' details: label is plain text');
      ok(!t.seen.some(u => u.includes('evil.io')), width + ' details: never fetches the planted QR host');
      await t.ctx.close();

      // No pre-save link: nothing extra (and no empty box)
      t = await open(browser, width, 'upcoming-details.html', [victoria({ distro_kid_presave_url: '', presave_qr: '' })]);
      await settle(t.page, '.ozd-title');
      eq(await t.page.evaluate(() => !!document.querySelector('.ozd-presave')), false, width + ' details: no link, no block');
      await t.ctx.close();

      /* ---------- in-progress.html ---------- */
      t = await open(browser, width, 'in-progress.html', [victoria(), later, released]);
      await settle(t.page, '.ip-next .ip-btn');
      d = await t.page.evaluate(() => {
        const b = document.querySelector('.ip-next .ip-btn'), bc = document.querySelector('.ip-bc'), fr = bc && bc.querySelector('iframe');
        return { name: document.querySelector('.ip-name').textContent, href: b.getAttribute('href'), target: b.target,
          label: bc && bc.querySelector('.ip-label').textContent, src: fr && fr.getAttribute('src'), title: fr && fr.title,
          order: [...document.getElementById('ip').children].slice(0, 2).map(e => e.className) };
      });
      eq(d.name, 'Victoria', width + ' in-progress: coming next');
      eq([d.href, d.target], [DK, '_blank'], width + ' in-progress: Pre-save opens the DistroKid link');
      eq(d.label, 'Listen on Bandcamp', width + ' in-progress: Bandcamp label');
      eq(d.src, 'https://bandcamp.com/EmbeddedPlayer/track=1234567890/size=small/bgcol=333333/linkcol=f26b6b/transparent=true/', width + ' in-progress: small player');
      ok(/Victoria/.test(d.title), width + ' in-progress: player title');
      eq(d.order, ['ip-card ip-next', 'ip-card ip-bc'], width + ' in-progress: player right under Coming next');
      await noSideScroll(t.page, width + ' in-progress');
      eq(t.errors, [], width + ' in-progress: no script errors');
      await t.ctx.close();

      // No DistroKid link: falls back to the Bandcamp page, as before
      t = await open(browser, width, 'in-progress.html', [victoria({ distro_kid_presave_url: 'https://evil.io/hyperfollow/x/y' })]);
      await settle(t.page, '.ip-next .ip-btn');
      eq(await t.page.evaluate(() => document.querySelector('.ip-next .ip-btn').getAttribute('href')), 'https://danyeloz.bandcamp.com/track/victoria', width + ' in-progress: bad link falls back to Bandcamp');
      await t.ctx.close();

      // Bandcamp code from another host, or none: no player
      for (const code of ['<iframe src="https://evil.io/EmbeddedPlayer/track=1/"></iframe>', '<iframe src="https://bandcamp.com.evil.io/EmbeddedPlayer/track=1/"></iframe>', '']) {
        t = await open(browser, width, 'in-progress.html', [victoria({ bandcamp_embed: code })]);
        await settle(t.page, '.ip-next');
        eq(await t.page.evaluate(() => !!document.querySelector('.ip-bc iframe')), false, width + ' in-progress: no player for ' + (code ? code.slice(13, 40) : 'blank'));
        await t.ctx.close();
      }

      // Nothing coming: no player card
      t = await open(browser, width, 'in-progress.html', [released]);
      await settle(t.page, '.ip-next .ip-msg');
      eq(await t.page.evaluate(() => !!document.querySelector('.ip-bc')), false, width + ' in-progress: nothing coming, no player');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log('presave widgets: PASSED (' + checks + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });
