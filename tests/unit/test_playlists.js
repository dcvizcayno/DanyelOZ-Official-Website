const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const eq = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), (m || 'mismatch') + ': ' + JSON.stringify(a));
const DIR = process.argv[2] || 'apps-script';

/* ---------- Sheets mock: reads drop one leading apostrophe, like Google Sheets does ---------- */
let unformatted = 0, lockHeld = false, unlockedWrites = 0;
function makeSheet(name, data, maxRows) {
  return { name, data, writes: 0, frozen: 0, maxRows: maxRows || 1000, fmt: new Set(),
    w() { this.writes++; if (this.name === 'playlist_videos' && !lockHeld) unlockedWrites++; },
    getName() { return this.name; }, setFrozenRows(n) { this.w(); this.frozen = n; },
    getMaxRows() { return Math.max(this.maxRows, this.data.length); }, insertRowsAfter(a, n) { this.w(); this.maxRows += n; },
    getLastRow() { let n = this.data.length; while (n && !this.data[n-1].some(v => v !== '' && v != null)) n--; return n; },
    getLastColumn() { return this.data.length ? Math.max(...this.data.map(r => r.length)) : 0; },
    getRange(r, c, nr = 1, nc = 1) { const sh = this; return {
      getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (sh.data[r-1+i] || [])[c-1+j] ?? ''; return typeof v === 'string' ? v.replace(/^'/, '') : v; })); },
      setValues(v) { sh.w(); assert.ok(r - 1 + nr <= sh.getMaxRows(), 'write inside the sheet'); if (r > 1) for (let j = 0; j < nc; j++) if (!sh.fmt.has(c + j)) unformatted++;
        assert.strictEqual(v.length, nr); v.forEach((row, i) => { assert.strictEqual(row.length, nc); while (sh.data.length < r + i) sh.data.push([]); row.forEach((x, j) => { sh.data[r-1+i][c-1+j] = x; }); }); return this; },
      setValue(x) { sh.w(); while (sh.data.length < r) sh.data.push([]); sh.data[r-1][c-1] = x; return this; },
      clearContent() { sh.w(); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.data[r-1+i]) sh.data[r-1+i][c-1+j] = ''; return this; },
      setNumberFormat(f) { sh.w(); if (f === '@') { for (let j = 0; j < nc; j++) sh.fmt.add(c + j); if (r === 1) sh.fmtRows = Math.max(sh.fmtRows || 0, nr); } return this; }, setFontWeight() { return this; } }; } };
}
const book = { sheets: [makeSheet('Sheet1', [['song_id', 'song_title']])],
  getSheets() { return this.sheets; }, getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; },
  insertSheet(n) { const s = makeSheet(n, [], 100); this.sheets.push(s); return s; } };

/* ---------- YouTube mock ---------- */
const OWN = 'UCownchannel0000000000', SEED_ID = 'PLd786SAFI2_utuzmRXPE1-uN2-vQbdAE3';
const calls = { items: [], videos: [] };
const yt = { lists: {}, videos: {}, failPage: {}, failVideo: new Set(), loop: new Set(), channels: () => ({ items: [{ id: OWN }] }) };
const vid = n => 'vid' + String(n).padStart(8, '0');
const item = (id, o = {}) => ({ snippet: { title: o.title || 'Song ' + id, videoOwnerChannelId: o.owner || OWN, resourceId: { videoId: id } },
  contentDetails: { videoId: id, videoPublishedAt: '2025-01-02T03:04:05Z' } });
const video = (id, o = {}) => ({ id, contentDetails: { duration: o.duration || 'PT3M5S' }, statistics: { viewCount: String(o.views ?? 42) },
  status: { privacyStatus: o.privacy || 'public', uploadStatus: 'processed', embeddable: o.embeddable !== false } });
const addVideos = list => list.forEach(v => { yt.videos[v.id] = v; });
const ctx = vm.createContext({ console, logs: [],
  SpreadsheetApp: { getActiveSpreadsheet: () => book, getActive: () => book },
  LockService: { getScriptLock: () => ({ tryLock: () => { if (ctx.busy) return false; lockHeld = true; return true; }, releaseLock() { lockHeld = false; } }) },
  Utilities: { formatDate: (d, tz, f) => { assert.strictEqual(tz, 'UTC'); return '2026-11-22T05:00:00Z'; } },
  Session: { getScriptTimeZone: () => 'Asia/Manila' }, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
  Logger: { log: s => ctx.logs.push(String(s)) },
  ScriptApp: { triggers: [], getProjectTriggers() { return this.triggers.slice(); }, deleteTrigger(t) { this.triggers = this.triggers.filter(x => x !== t); },
    newTrigger(h) { const S = this, spec = { h }; const b = { timeBased() { spec.time = true; return b; }, atHour(n) { spec.hour = n; return b; }, everyDays(n) { spec.days = n; return b; },
      create() { const t = { getHandlerFunction: () => h, spec }; S.triggers.push(t); return t; } }; return b; } },
  YouTube: {
    Channels: { list: (part, q) => { assert.ok(q.mine === true, 'mine:true'); return yt.channels(); } },
    PlaylistItems: { list: (part, q) => {
      calls.items.push({ part, q: Object.assign({}, q) });
      const all = yt.lists[q.playlistId]; if (!all) throw new Error('playlistNotFound ' + q.playlistId);
      const page = q.pageToken ? +q.pageToken.slice(1) : 0;
      if (yt.failPage[q.playlistId] === page) throw new Error('backendError on page ' + page + ' of ' + q.playlistId);
      const out = { items: all.slice(page * 50, page * 50 + 50) };
      if (yt.loop.has(q.playlistId) || (page + 1) * 50 < all.length) out.nextPageToken = 'p' + (page + 1);
      return out; } },
    Videos: { list: (part, q) => {
      const ids = q.id.split(','); calls.videos.push({ part, n: ids.length });
      if (ids.some(i => yt.failVideo.has(i))) throw new Error('quotaExceeded for ' + q.id);
      return { items: ids.map(i => yt.videos[i]).filter(Boolean) }; } } } });
['Code.gs', 'Singles.gs', 'Playlists.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f }));
const G = n => vm.runInContext(n, ctx);
const tab = n => book.getSheetByName(n);
const rawOf = key => tab('playlist_videos').data.slice(1).filter(r => r[0] === key);   // as stored (with the guard apostrophe)
const rowsOf = key => rawOf(key).map(r => r.map(v => String(v).replace(/^'/, '')));    // as Sheets and gviz show them

/* ---------- the seed playlist: 63 items, 2 pages, every drop reason once ---------- */
const seedItems = [];
for (let n = 1; n <= 5; n++) seedItems.push(item(vid(n)));
seedItems.push(item(vid(90), { title: 'Private video' }), item(vid(91), { title: 'Deleted video' }), item('vid99999999', { owner: 'UCsomeoneelse' }),
  item('abc'), item(vid(1)), item('vid88888888'), item('vid77777777'), item('-startsDash', { title: '=HYPERLINK("x")' }), item(vid(6), { title: 'A\u0007B\r\n  C' }));
for (let n = 7; n <= 55; n++) seedItems.push(item(vid(n)));
yt.lists[SEED_ID] = seedItems;
for (let n = 1; n <= 55; n++) addVideos([video(vid(n), { views: n * 10, embeddable: n % 2 === 0, duration: n === 6 ? 'P0D' : 'PT3M5S' })]);
addVideos([video('vid77777777', { privacy: 'unlisted' }), video('-startsDash', { duration: 'PT1H2M3S', views: 0 }), video('vid99999999')]);

/* refresh before setup: stops, creates nothing */
let r = ctx.plRefresh();
eq([r.ok, /plSetup/.test(r.error), book.sheets.length], [false, true, 1], 'no video_playlists tab: stop, no tabs made');

/* plSetup: makes both tabs, seeds one row, fills the seed playlist */
r = ctx.plSetup();
eq(tab('video_playlists').data, [['key', 'playlist_id', 'title', 'tagline', 'show'], ['music-videos', SEED_ID, 'Music Videos', 'MUSIC VIDEOS', 'TRUE']], 'seed row');
eq(tab('video_playlists').fmtRows, tab('video_playlists').getMaxRows(), 'video_playlists: whole columns text, so rows Daniel adds stay text');
const pv = tab('playlist_videos');
eq(pv.data[0], ['key', 'position', 'video_id', 'title', 'published', 'seconds', 'views', 'embeddable', 'updated'], 'playlist_videos header');
eq([r.ok, r.playlists[0].kept, r.playlists[0].dropped], [true, 56, { private: 1, deleted: 1, 'bad id': 1, duplicate: 1, 'public on another channel': 1, 'private or deleted': 1, unlisted: 1 }], 'drops by reason');
const mv = rowsOf('music-videos');
eq(mv.length, 56);
eq(mv.map(x => x[2]), [1, 2, 3, 4, 5].map(vid).concat(['-startsDash', vid(6)], Array.from({ length: 49 }, (_, i) => vid(i + 7))), 'playlist order kept');
eq(mv.map(x => x[1]), Array.from({ length: 56 }, (_, i) => String(i + 1)), 'position 1..n after drops, text');
eq(mv[0], ['music-videos', '1', vid(1), 'Song ' + vid(1), '2025-01-02T03:04:05Z', '185', '10', '', '2026-11-22T05:00:00Z'], 'row shape');
eq(mv[1][7], 'TRUE', 'embeddable TRUE'); eq(mv[0][7], '', 'not embeddable is blank');
eq([rawOf('music-videos')[5][2], rawOf('music-videos')[5][3], mv[5][5], mv[5][6]], ["'-startsDash", "'=HYPERLINK(\"x\")", '3723', '0'], 'id and title formula-safe; 1h2m3s; 0 views');
eq([mv[6][3], mv[6][5]], ['A B C', '0'], 'control characters cleaned; P0D is 0 s');
assert.ok(pv.data.every(row => row.every(v => typeof v === 'string')), 'every cell is text');
eq(calls.items.map(c => [c.part, c.q.maxResults, c.q.pageToken || '']), [['snippet,contentDetails', 50, ''], ['snippet,contentDetails', 50, 'p1']], 'paged list calls');
eq(calls.videos, [{ part: 'contentDetails,statistics,status', n: 50 }, { part: 'contentDetails,statistics,status', n: 9 }], 'videos in batches of 50');
eq(ctx.logs.length, 1);
assert.ok(/^plSetup: music-videos: 56 kept, left out: .*private 1.*public on another channel 1, private or deleted 1, unlisted 1$/.test(ctx.logs[0]), 'summary: ' + ctx.logs[0]);
const noData = () => { const all = ctx.logs.join('\n'); [SEED_ID, 'vid0', 'startsDash', 'Song ', 'HYPERLINK', 'UC', 'PLlive', 'quota', 'backend'].forEach(s => assert.ok(!all.includes(s), 'log leaks ' + s)); };
noData();

/* Daniel's edits survive a second plSetup; more playlists, every failure kind */
const vp = tab('video_playlists');
vp.data[1][3] = 'MY VIDEOS';
vp.data.push(['shorts', 'PLshorts0000000001', 'Shorts', 'SHORTS', true], ['live', 'PLlive00000000001', 'Live', 'LIVE', 'TRUE'],
  ['bts', 'PLbts000000000001', 'BTS', 'BTS', 'true'], ['big', 'PLbig000000000001', 'Big', 'BIG', 'TRUE'], ['loop', 'PLloop00000000001', 'Loop', '', 'TRUE'],
  ['hidden', 'PLhidden000000001', 'Hidden', '', 'FALSE'], ['Bad Key', 'PLokay00000000001', '', '', 'TRUE'], ['badid', 'XX123', '', '', 'TRUE'],
  ['shorts', 'PLother0000000001', 'Dup', '', 'TRUE']);
const vpBefore = JSON.stringify(vp.data); vp.writes = 0;
yt.lists.PLshorts0000000001 = [item('sho00000001'), item('sho00000002'), item('sho00000003')];
addVideos(['sho00000001', 'sho00000002', 'sho00000003'].map(i => video(i, { duration: 'PT45S' })));
yt.lists.PLlive00000000001 = Array.from({ length: 60 }, (_, i) => item(vid(i + 1))); yt.failPage.PLlive00000000001 = 1;     // page 2 fails
const btsIds = Array.from({ length: 55 }, (_, i) => 'bts' + String(i).padStart(8, '0')); addVideos(btsIds.map(i => video(i)));
yt.lists.PLbts000000000001 = btsIds.map(i => item(i)); yt.failVideo.add(btsIds[52]);             // second videos batch fails
yt.lists.PLbig000000000001 = Array.from({ length: 620 }, (_, i) => item('big' + String(i).padStart(8, '0')));
yt.lists.PLbig000000000001.forEach(x => addVideos([video(x.contentDetails.videoId)]));
yt.lists.PLloop00000000001 = []; yt.loop.add('PLloop00000000001');
pv.data.push(['live', '1', 'oldlive0001', 'Old live', '', '60', '5', 'TRUE', 'x'], ['bts', '1', 'oldbts00001', "'=old", '', '60', '5', '', 'x']);
calls.items = []; ctx.logs = [];
r = ctx.plSetup();
eq(vp.writes, 0, 'second plSetup makes zero writes to video_playlists'); eq(JSON.stringify(vp.data), vpBefore, "Daniel's rows untouched");
const by = {}; r.playlists.forEach(p => { (by[p.key] = by[p.key] || []).push(p); });
eq(Object.keys(by), ['music-videos', 'shorts', 'live', 'bts', 'big', 'loop', '(invalid)', 'badid'], 'show TRUE rows only (hidden skipped)');
eq([by['music-videos'][0].ok, by['music-videos'][0].kept], [true, 56], 'seed playlist refreshed again');
eq([by.shorts[0].kept, by.shorts[1].error, by.live[0].error, by.bts[0].error, by.big[0].kept, by.loop[0].kept, by['(invalid)'][0].error, by.badid[0].error],
  [3, 'duplicate key', 'YouTube error', 'YouTube error', 500, 0, 'bad key', 'bad playlist id'], 'per-playlist results');
assert.ok(!calls.items.some(c => /hidden|okay|XX123|PLother/.test(c.q.playlistId)), 'hidden, invalid and duplicate rows never fetched');
eq(calls.items.filter(c => c.q.playlistId === 'PLbig000000000001').length, 10, '500-item cap: 10 pages');
eq(calls.items.filter(c => c.q.playlistId === 'PLloop00000000001').length, 10, 'endless page tokens stop at 10 pages');
eq([rowsOf('music-videos').length, rowsOf('shorts').length, rowsOf('big').length, rowsOf('loop').length], [56, 3, 500, 0]);
eq(rowsOf('live'), [['live', '1', 'oldlive0001', 'Old live', '', '60', '5', 'TRUE', 'x']], 'failed page 2: old rows kept');
eq(rawOf('bts'), [['bts', '1', 'oldbts00001', "'=old", '', '60', '5', '', 'x']], 'failed videos batch: old rows kept, not double-escaped');
assert.ok(pv.getMaxRows() >= pv.data.length, 'sheet grown before the write');
assert.ok(/live: failed \(YouTube error\), old rows kept/.test(ctx.logs[0]), ctx.logs[0]);
noData();

/* one-key refresh: other keys value-identical; renumbered */
yt.lists.PLshorts0000000001 = [item('sho00000003'), item('sho00000001')];
const others = JSON.stringify(pv.data.filter(x => x[0] !== 'shorts'));
r = ctx.plRefresh('shorts');
eq([r.ok, r.playlists.length], [true, 1]);
eq(JSON.stringify(pv.data.filter(x => x[0] !== 'shorts' && x.some(v => v !== ''))), others, 'other keys untouched by a one-key refresh');
eq(rowsOf('shorts').map(x => x.slice(1, 3)), [['1', 'sho00000003'], ['2', 'sho00000001']], 'new order, renumbered');
eq(pv.data.filter(x => x.every(v => v === '')).length > 0, true, 'shrunk: leftover tail cleared');
eq(ctx.plRefresh('hidden').playlists[0].key, 'hidden', 'explicit key runs even with show FALSE');
eq(ctx.plRefresh('nope'), { ok: false, error: 'unknown key', playlists: [] });

/* busy lock, missing channel: nothing written */
let snap = JSON.stringify(pv.data);
ctx.busy = true; r = ctx.plRefresh('shorts'); ctx.busy = false;
eq([r.playlists[0].error, JSON.stringify(pv.data) === snap], ['write failed', true], 'busy lock: rows unchanged');
pv.writes = 0;
yt.channels = () => { throw new Error('auth'); }; eq(ctx.plRefresh().error, 'channel not found');
yt.channels = () => ({ items: [] }); eq(ctx.plRefresh().error, 'channel not found');
eq([pv.writes, JSON.stringify(pv.data) === snap], [0, true], 'no channel: zero writes');
eq([unformatted, unlockedWrites], [0, 0], 'every data cell @ before writing; every playlist_videos write under the lock');

/* durations */
eq(['PT3M5S', 'PT1H', 'P1DT1S', 'PT45S', 'P0D', 'PT0S', '', 'P', 'PT', 'PT5', 'bad', null].map(x => ctx.plSeconds_(x)),
  ['185', '3600', '86401', '45', '0', '0', '', '', '', '', '', ''], 'ISO 8601 durations');

/* triggers: only its own handler */
const other = { getHandlerFunction: () => 'inboxTick' }; ctx.ScriptApp.triggers.push(other);
ctx.plInstallTrigger(); eq(ctx.plInstallTrigger(), 1, 'installing twice leaves one');
const mine = ctx.ScriptApp.triggers.filter(t => t.getHandlerFunction() === 'plDailyRefresh');
eq([mine.length, mine[0].spec.time, mine[0].spec.days, ctx.ScriptApp.triggers.includes(other)], [1, true, 1, true], 'daily, foreign trigger kept');
eq(ctx.plRemoveTrigger(), 1); eq(ctx.ScriptApp.triggers, [other], 'remove touches only its own');
ctx.logs = []; yt.channels = () => ({ items: [{ id: OWN }] }); ctx.plDailyRefresh();
assert.ok(/^plDailyRefresh: music-videos: 56 kept/.test(ctx.logs[0]), ctx.logs[0]); noData();
eq(G('PL_KEY_RE').test('music-videos') && !G('PL_KEY_RE').test('a'.repeat(41)) && G('PL_ID_RE').test(SEED_ID) && !G('PL_ID_RE').test('PL<script>xx12'), true, 'key and id patterns');

/* no name clashes across the Apps Script project */
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.gs')).map(f => path.join(DIR, f))
  .concat(fs.existsSync('tools') ? fs.readdirSync('tools').filter(f => f.endsWith('.gs')).map(f => path.join('tools', f)) : []);
const seen = {};
files.forEach(f => [...fs.readFileSync(f, 'utf8').matchAll(/^(?:function|const|let|var)\s+([A-Za-z0-9_$]+)/gm)].forEach(m => { (seen[m[1]] = seen[m[1]] || []).push(path.basename(f)); }));
const SRC = fs.readFileSync(path.join(DIR, 'Playlists.gs'), 'utf8');
const names = [...SRC.matchAll(/^(?:function|const)\s+([A-Za-z0-9_$]+)/gm)].map(m => m[1]);
eq(names.filter(n => !/^(pl|PL_)/.test(n)), [], 'pl/PL_ prefix only');
eq(names.filter(n => seen[n].length > 1).map(n => n + ' in ' + seen[n].join(',')), [], 'Playlists.gs names unique in the project');

console.log('test_playlists: PASSED (' + files.length + ' .gs files checked for clashes)');
