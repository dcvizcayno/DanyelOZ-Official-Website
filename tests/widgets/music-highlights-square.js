// Playwright test: Music Highlights shows a square (1:1) Bandcamp player as wide as the card, built only from a
// bandcamp.com album or track id. Sheet tabs are mocked; everything else on the network is blocked or stubbed.
//   env -u GITHUB_TOKEN -u GH_TOKEN node tests/widgets/music-highlights-square.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const EMBEDS = process.env.EMBEDS_DIR || 'E:/Projects/danyeloz-embeds';
const URL = 'https://dcvizcayno.github.io/danyeloz-embeds/music-highlights.html';
const HEAD = ['month', 'slot', 'actlabel', 'title', 'subtitle', 'catalogtag', 'bandcamp_embed'];
const code = (kind, id, extra) => '<iframe style="border: 0; width: 350px; height: 470px;" src="https://bandcamp.com/EmbeddedPlayer/' + kind + '=' + id +
  '/size=large/bgcol=ffffff/linkcol=0687f5/tracklist=false/' + (extra || '') + 'transparent=true/" seamless></iframe>';
const csv = rows => [HEAD].concat(rows.map(r => HEAD.map(h => r[h] || ''))).map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [1400, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const rows = [
        { month: '2026-11', slot: 1, actlabel: 'Act I', title: 'One', bandcamp_embed: code('album', '111') },
        { month: '2026-11', slot: 2, actlabel: 'Act II', title: 'Two', bandcamp_embed: code('track', '222', 'artwork=small/') },
        { month: '2026-11', slot: 3, actlabel: 'Act III', title: 'Three', bandcamp_embed: '<iframe src="https://evil.io/EmbeddedPlayer/album=333/"></iframe>' }
      ];
      await page.route('**/*', route => {
        const u = route.request().url();
        if (u.split('?')[0] === URL) return route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(EMBEDS, 'music-highlights.html'), 'utf8') });
        if (/gviz\/tq/.test(u)) return route.fulfill({ status: 200, contentType: 'text/csv', body: /gid=1521214689/.test(u) ? csv(rows) : '"song_title"\n' });
        if (u.startsWith('https://bandcamp.com/EmbeddedPlayer/')) return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>player</p>' });
        return route.abort();
      });
      await page.clock.setFixedTime(new Date('2026-11-29T10:00:00+08:00'));
      await page.goto(URL);
      await page.waitForSelector('.mh-bc', { timeout: 8000 });
      await page.waitForTimeout(300);
      const p = await page.evaluate(() => [...document.querySelectorAll('.mh-bc')].map(f => {
        const r = f.getBoundingClientRect(), card = f.parentNode, pad = parseFloat(getComputedStyle(card).paddingLeft);
        return { src: f.getAttribute('src'), w: Math.round(r.width), h: Math.round(r.height), inner: Math.round(card.clientWidth - 2 * pad) };
      }));
      ok(p.length === 2, width + ': two players, none for the planted host');
      ok(p[0].src === 'https://bandcamp.com/EmbeddedPlayer/album=111/size=large/minimal=true/transparent=true/bgcol=000000/linkcol=e3122a/', width + ': album square src ' + p[0].src);
      ok(p[1].src === 'https://bandcamp.com/EmbeddedPlayer/track=222/size=large/minimal=true/transparent=true/bgcol=000000/linkcol=e3122a/', width + ': track square src ' + p[1].src);
      p.forEach((f, i) => {
        ok(Math.abs(f.w - f.h) <= 1, width + ': player ' + i + ' is square (' + f.w + 'x' + f.h + ')');
        ok(Math.abs(f.w - f.inner) <= 1, width + ': player ' + i + ' fills the card width');
      });
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), width + ': no sideways scroll');
      ok(errors.length === 0, width + ': no script errors ' + errors);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log('music highlights square: PASSED (' + checks + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });
