// Pre-save link + automatic pre-save QR (Code.gs saveSong + QRCodeGenerator.gs), and the shared onOpen menus.
// Run: node tests/unit/test_presave.js apps-script
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const DIR = process.argv[2] || 'apps-script';

function makeSheet(data) {
  return {
    data, bold: [], fmt: [],
    getName() { return 'Sheet1'; },
    getLastRow() { return this.data.length; },
    getLastColumn() { return this.data[0].length; },
    getMaxColumns() { return this.data[0].length; },
    getMaxRows() { return this.data.length + 100; },
    insertColumnsAfter(after, n) { this.data.forEach(r => { for (let i = 0; i < n; i++) r.push(''); }); },
    getDataRange() { return this.getRange(1, 1, this.data.length, this.data[0].length); },
    getRange(r, c, nr = 1, nc = 1) {
      const sh = this;
      return {
        getValues() { return sh.data.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)); },
        getValue() { return sh.data[r - 1][c - 1]; },
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { sh.data[r - 1 + i][c - 1 + j] = x; })); return this; },
        setValue(x) { sh.data[r - 1][c - 1] = x; return this; },
        setFontWeight(w) { sh.bold.push([r, c, nc, w]); return this; },
        setNumberFormat(f) { sh.fmt.push([r, c, nc, f]); return this; },
        getNumberFormats() { return Array.from({ length: nr }, () => new Array(nc).fill('')); },
        setNumberFormats() { return this; },
        copyTo() { return this; },
      };
    },
    insertRowsAfter(after, n) { const w = this.data[0].length; for (let i = 0; i < n; i++) this.data.splice(after, 0, new Array(w).fill('')); },
  };
}

const head = ['song_id', 'song_title', 'release_date', 'release_type', 'song_genre', 'song_description', 'song_ISRC', 'song_qr',
  'song_upc', 'record_label', 'yt_video_link', 'spotify_link', 'appl_music_link', 'amazon_link', 'bandcamp_embed', 'song_arts'];
const C = Object.fromEntries(head.map((h, i) => [h, i]));
function row(o) { const r = new Array(head.length).fill(''); Object.entries(o).forEach(([k, v]) => { r[C[k]] = v; }); return r; }

function setup(files) {
  const sheet = makeSheet([head.slice(),
    row({ song_title: 'Victoria', release_date: new Date(2026, 10, 30), release_type: 'Single', song_genre: 'Pop/Alt R&B' }),
    row({ song_title: 'Carmen', release_date: new Date(2026, 10, 2), release_type: 'Single', spotify_link: 'https://open.spotify.com/track/c' })]);
  const t = { sheet, files: [], fetches: [], menus: [], failQr: false };
  const folder = { getName: () => 'Song QR Codes', getId: () => 'FOLDER',
    createFile(blob) {
      const f = { id: 'QR' + (t.files.length + 1), name: blob.name, shared: false, desc: '' };
      t.files.push(f);
      return { getId: () => f.id, setDescription(d) { f.desc = d; }, setSharing() { f.shared = true; } };
    } };
  const ctx = vm.createContext({ console, Buffer,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheets: () => [sheet], getSheetByName: () => sheet, getActiveSheet: () => sheet }),
      getActiveSheet: () => sheet, flush() {},
      getUi: () => ({ alert() {}, ButtonSet: { OK: 1 },
        createMenu(name) { const m = { addItem: () => m, addSeparator: () => m, addToUi() { t.menus.push(name); } }; return m; } }),
      CopyPasteType: { PASTE_FORMAT: 'f' } },
    Session: { getScriptTimeZone: () => 'Asia/Manila', getActiveUser: () => ({ getEmail: () => '' }) },
    Utilities: { formatDate: () => '2026-11-29', sleep() {}, base64Decode: b => Buffer.from(b, 'base64'), newBlob: (b, m, n) => ({ name: n }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
    Logger: { log() {} },
    DriveApp: { Access: { ANYONE_WITH_LINK: 'a' }, Permission: { VIEW: 'v' },
      getFoldersByName: () => ({ hasNext: () => false }), createFolder: () => folder, getFileById() { throw new Error('none'); } },
    UrlFetchApp: { fetch(url, opt) {
      t.fetches.push({ url, data: opt && opt.payload ? JSON.parse(opt.payload).data : decodeURIComponent((url.match(/text=([^&]+)/) || [])[1] || '') });
      const ok = !t.failQr;
      return { getResponseCode: () => (ok ? 200 : 500), getHeaders: () => ({ 'Content-Type': 'image/png' }),
        getBlob: () => ({ getBytes: () => new Array(600), setName(n) { return { name: n }; } }) };
    } },
  });
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f }));
  t.ctx = ctx;
  t.col = name => sheet.data[0].indexOf(name);
  t.cell = (r, name) => sheet.data[r - 1][t.col(name)];
  return t;
}

const DK = 'https://distrokid.com/hyperfollow/danyeloz/victoria';
const save = (t, extra) => t.ctx.saveSong(Object.assign({ row: 2, original_title: 'Victoria', song_title: 'Victoria',
  release_date: '2026-11-30', release_type: 'Single', song_genre: 'Pop/Alt R&B' }, extra));

/* 1. A link that isn't DistroKid HyperFollow is refused; nothing changes */
let t = setup(['Code.gs', 'QRCodeGenerator.gs']);
const before = JSON.stringify(t.sheet.data);
['http://distrokid.com/hyperfollow/danyeloz/victoria', 'https://distrokid.com.evil.io/hyperfollow/a/b',
  'https://evil.com/?https://distrokid.com/hyperfollow/a/b', 'https://distrokid.com/dashboard', 'javascript:alert(1)',
  'https://distrokid.com/hyperfollow/danyeloz/victoria"><img']
  .forEach(u => assert.throws(() => save(t, { distro_kid_presave_url: u }), /DistroKid HyperFollow/, u));
assert.strictEqual(JSON.stringify(t.sheet.data), before, 'refused links change nothing');
assert.strictEqual(t.col('presave_qr'), -1);

/* 2. Saving without a pre-save link never adds the columns */
save(t, {});
assert.strictEqual(t.col('distro_kid_presave_url'), -1, 'no link, no new columns');

/* 3. First pre-save link: columns added at the end, link saved, QR made and written */
let r = save(t, { distro_kid_presave_url: DK });
assert.deepStrictEqual(t.sheet.data[0].slice(-2), ['distro_kid_presave_url', 'presave_qr'], 'columns added at the end');
assert.strictEqual(t.cell(2, 'distro_kid_presave_url'), DK);
assert.strictEqual(t.cell(2, 'presave_qr'), 'https://drive.google.com/file/d/QR1/view');
assert.strictEqual(r.presave_qr, 'https://drive.google.com/file/d/QR1/view');
assert.ok(!r.warning, 'no warning: ' + r.warning);
assert.ok(!('presaveJob' in r), 'internal job not returned to the page');
assert.deepStrictEqual([t.files[0].name, t.files[0].shared], ['Victoria_PreSave_QR.png', true]);
assert.ok(/pre-save/i.test(t.files[0].desc));
assert.strictEqual(t.fetches[0].data, DK, 'QR encodes the DistroKid link');
assert.strictEqual(t.cell(3, 'presave_qr'), '', 'other rows untouched');
assert.ok(t.sheet.fmt.some(f => f[0] === 1 && f[3] === '@'), 'new columns are text');

/* 4. Same link again: QR kept, nothing new made */
r = save(t, { distro_kid_presave_url: DK, presave_qr: 'https://evil.example/x' });
assert.strictEqual(t.files.length, 1, 'no second QR');
assert.strictEqual(t.cell(2, 'presave_qr'), 'https://drive.google.com/file/d/QR1/view', 'client can\'t overwrite presave_qr');

/* 5. Changed link: new QR */
const DK2 = 'https://www.distrokid.com/hyperfollow/danyeloz/victoria-2/';
save(t, { distro_kid_presave_url: DK2 });
assert.strictEqual(t.files.length, 2);
assert.strictEqual(t.cell(2, 'presave_qr'), 'https://drive.google.com/file/d/QR2/view');
assert.strictEqual(t.fetches[t.fetches.length - 1].data, DK2);

/* 6. Link removed: QR cleared */
save(t, { distro_kid_presave_url: '' });
assert.deepStrictEqual([t.cell(2, 'distro_kid_presave_url'), t.cell(2, 'presave_qr')], ['', '']);

/* 7. QR services down: row still saved, clear warning, QR left empty */
t.failQr = true;
r = save(t, { distro_kid_presave_url: DK });
assert.strictEqual(t.cell(2, 'distro_kid_presave_url'), DK);
assert.strictEqual(t.cell(2, 'presave_qr'), '');
assert.ok(/couldn.t be made/.test(r.warning) && /Generate Missing Pre-save QR Codes/.test(r.warning), r.warning);

/* 8. Menu batch fills what's missing and skips bad links typed into the sheet */
t.failQr = false;
t.sheet.data[2][t.col('distro_kid_presave_url')] = 'https://example.com/not-dk';
const n = t.files.length;
t.ctx.generateMissingPresaveQRs();
assert.strictEqual(t.files.length, n + 1, 'one QR made');
assert.ok(/^https:\/\/drive\.google\.com\/file\/d\/QR\d+\/view$/.test(t.cell(2, 'presave_qr')));
assert.strictEqual(t.cell(3, 'presave_qr'), '', 'bad link skipped');

/* 9. QRCodeGenerator.gs not pasted yet: saved, with a warning */
t = setup(['Code.gs']);
r = save(t, { distro_kid_presave_url: DK });
assert.strictEqual(t.cell(2, 'distro_kid_presave_url'), DK);
assert.ok(/QRCodeGenerator\.gs/.test(r.warning), r.warning);

/* 11. The live sheet: a "distro_kid_presave_URL" column (capital URL) already exists, no presave_qr yet */
const withLiveColumn = () => {
  const s = setup(['Code.gs', 'QRCodeGenerator.gs']);
  s.sheet.data[0].push('amazon_music_preview', 'distro_kid_presave_URL');
  s.sheet.data[1].push('', DK);
  s.sheet.data[2].push('', '');
  return s;
};
t = withLiveColumn();
r = save(t, { distro_kid_presave_url: DK });
assert.deepStrictEqual(t.sheet.data[0].slice(-3), ['amazon_music_preview', 'distro_kid_presave_URL', 'presave_qr'], 'only presave_qr added, the existing column reused');
assert.strictEqual(t.sheet.data[1][t.sheet.data[0].indexOf('distro_kid_presave_URL')], DK);
assert.strictEqual(t.cell(2, 'presave_qr'), 'https://drive.google.com/file/d/QR1/view', 'QR made on first save of an existing link');
assert.ok(!r.warning, r.warning);
// The sheet menu on the same live layout adds presave_qr itself and fills it
t = withLiveColumn();
t.ctx.generateMissingPresaveQRs();
assert.strictEqual(t.sheet.data[0][t.sheet.data[0].length - 1], 'presave_qr', 'menu adds presave_qr');
assert.strictEqual(t.cell(2, 'presave_qr'), 'https://drive.google.com/file/d/QR1/view', 'menu fills Victoria');
assert.strictEqual(t.cell(3, 'presave_qr'), '', 'no link, no QR');

/* 10. One onOpen shows all three menus */
t = setup(['Code.gs', 'QRCodeGenerator.gs', 'BackfillAmazonLinks.gs']);
t.ctx.onOpen();
assert.deepStrictEqual(t.menus, ['Danyel OZ', 'Song QR Tools', 'Amazon Back-Fill']);

console.log('test_presave: PASSED');
