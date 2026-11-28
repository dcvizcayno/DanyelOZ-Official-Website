/* Video playlists: copies public YouTube playlists of the channel into the public tab playlist_videos,
   so the website's video carousel can show one playlist at a time.
   Daniel edits video_playlists (key, playlist_id, title, tagline, show); this file writes playlist_videos only.
   Run plSetup() once from the editor, then plInstallTrigger() for a daily refresh.
   Needs: Code.gs (lock_, safeText_), Singles.gs (namedTab_), the YouTube advanced service. */

const PL_LIST_TAB = 'video_playlists';
const PL_LIST_COLUMNS = ['key', 'playlist_id', 'title', 'tagline', 'show'];
const PL_SEED = ['music-videos', 'PLd786SAFI2_utuzmRXPE1-uN2-vQbdAE3', 'Music Videos', 'MUSIC VIDEOS', 'TRUE'];
const PL_VIDEOS_TAB = 'playlist_videos';
const PL_VIDEO_COLUMNS = ['key', 'position', 'video_id', 'title', 'published', 'seconds', 'views', 'embeddable', 'updated'];
const PL_KEY_RE = /^[a-z0-9-]{1,40}$/;
const PL_ID_RE = /^PL[\w-]{10,64}$/;
const PL_VIDEO_ID_RE = /^[\w-]{11}$/;
const PL_MAX_ITEMS = 500;
const PL_MAX_PAGES = 10;
const PL_HANDLER = 'plDailyRefresh';

/* Run once from the editor: creates the tabs if missing (never touches existing rows), fills playlist_videos, logs counts. */
function plSetup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book.getSheetByName(PL_LIST_TAB)) {
    const lock = lock_();
    try {
      if (!book.getSheetByName(PL_LIST_TAB)) {
        const sh = book.insertSheet(PL_LIST_TAB);
        sh.getRange(1, 1, sh.getMaxRows(), PL_LIST_COLUMNS.length).setNumberFormat('@');   // rows Daniel adds stay text (gviz drops mixed types)
        sh.getRange(1, 1, 1, PL_LIST_COLUMNS.length).setValues([PL_LIST_COLUMNS]).setFontWeight('bold');
        sh.getRange(2, 1, 1, PL_SEED.length).setValues([PL_SEED.map(safeText_)]);
        sh.setFrozenRows(1);
      }
    } finally {
      lock.releaseLock();
    }
  }
  if (!book.getSheetByName(PL_VIDEOS_TAB)) {
    const lock = lock_();
    try { plVideosTab_().sh.setFrozenRows(1); } finally { lock.releaseLock(); }
  }
  const out = plRefresh();
  Logger.log('plSetup: ' + plSummary_(out));
  return out;
}

/* Refreshes every row with show TRUE, or only the given key (even if its show is off). */
function plRefresh(key) {
  const out = { ok: true, error: '', playlists: [] };
  const rows = plRows_();
  if (!rows) return { ok: false, error: 'no ' + PL_LIST_TAB + ' tab: run plSetup', playlists: [] };
  let todo;
  if (key != null && key !== '') {
    const k = String(key).trim();
    todo = rows.filter(function (r) { return r.key === k; });
    if (!todo.length) return { ok: false, error: 'unknown key', playlists: [] };
    todo = todo.slice(0, 1);
  } else {
    todo = rows.filter(function (r) { return r.show; });
  }

  let own = '';
  try {
    const ch = YouTube.Channels.list('id', { mine: true });
    own = ch && ch.items && ch.items.length ? String(ch.items[0].id || '') : '';
  } catch (e) { own = ''; }
  if (!own) return { ok: false, error: 'channel not found', playlists: [] };

  const seen = {};
  todo.forEach(function (r) {
    const res = { key: PL_KEY_RE.test(r.key) ? r.key : '(invalid)', ok: false, error: '', kept: 0, dropped: {} };
    out.playlists.push(res);
    if (!PL_KEY_RE.test(r.key)) { res.error = 'bad key'; return; }
    if (seen[r.key]) { res.error = 'duplicate key'; return; }
    seen[r.key] = true;
    if (!PL_ID_RE.test(r.playlist_id)) { res.error = 'bad playlist id'; return; }
    let videos;
    try {
      videos = plFetch_(r.playlist_id, own, res.dropped);
    } catch (e) { res.error = 'YouTube error'; return; }
    try {
      plWrite_(r.key, videos);
    } catch (e) { res.error = 'write failed'; return; }
    res.ok = true; res.kept = videos.length;
  });
  out.ok = out.playlists.every(function (p) { return p.ok; });
  return out;
}

/* Trigger handler: daily refresh, logs counts only. */
function plDailyRefresh() {
  Logger.log('plDailyRefresh: ' + plSummary_(plRefresh()));
}

/* Safe to run again: removes only this file's trigger, then makes exactly one. */
function plInstallTrigger() {
  plRemoveTrigger();
  ScriptApp.newTrigger(PL_HANDLER).timeBased().atHour(5).everyDays(1).create();
  Logger.log('plInstallTrigger: 1 daily trigger');
  return plTriggerCount_();
}

function plRemoveTrigger() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === PL_HANDLER) { ScriptApp.deleteTrigger(t); n++; }
  });
  return n;
}

function plTriggerCount_() {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === PL_HANDLER; }).length;
}

/* video_playlists rows, or null when the tab is missing. Read only, never creates or edits the tab. */
function plRows_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PL_LIST_TAB);
  if (!sh) return null;
  const last = sh.getLastRow(), width = sh.getLastColumn();
  if (last < 2 || !width) return [];
  const vals = sh.getRange(1, 1, last, width).getValues();
  const head = vals[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const col = {};
  PL_LIST_COLUMNS.forEach(function (c) { col[c] = head.indexOf(c); });
  const cell = function (r, c) { return col[c] < 0 ? '' : String(r[col[c]] == null ? '' : r[col[c]]).trim(); };
  return vals.slice(1).map(function (r) {
    return { key: cell(r, 'key'), playlist_id: cell(r, 'playlist_id'), show: cell(r, 'show').toUpperCase() === 'TRUE' };
  }).filter(function (r) { return r.key || r.playlist_id; });
}

/* Reads one playlist in order, drops what the site must not show, returns rows ready to write. Throws on any YouTube error. */
function plFetch_(playlistId, own, dropped) {
  const drop = function (why) { dropped[why] = (dropped[why] || 0) + 1; };
  const items = [];
  let token = '', pages = 0;
  do {
    const q = { playlistId: playlistId, maxResults: 50 };
    if (token) q.pageToken = token;
    const r = YouTube.PlaylistItems.list('snippet,contentDetails', q);
    (r.items || []).forEach(function (it) { if (items.length < PL_MAX_ITEMS) items.push(it); });
    token = r.nextPageToken || '';
    pages++;
  } while (token && items.length < PL_MAX_ITEMS && pages < PL_MAX_PAGES);

  const kept = [], seen = {};
  items.forEach(function (it) {
    const sn = it.snippet || {}, cd = it.contentDetails || {};
    const id = String(cd.videoId || (sn.resourceId && sn.resourceId.videoId) || '');
    const title = String(sn.title || '');
    if (title === 'Private video') return drop('private');
    if (title === 'Deleted video') return drop('deleted');
    if (!PL_VIDEO_ID_RE.test(id)) return drop('bad id');
    if (seen[id]) return drop('duplicate');
    seen[id] = true;
    kept.push({ id: id, title: plClean_(title, 200), published: String(cd.videoPublishedAt || ''), owner: String(sn.videoOwnerChannelId || '') });
  });

  const info = {};
  for (let i = 0; i < kept.length; i += 50) {
    const r = YouTube.Videos.list('contentDetails,statistics,status', { id: kept.slice(i, i + 50).map(function (k) { return k.id; }).join(',') });
    (r.items || []).forEach(function (v) { info[v.id] = v; });
  }

  const updated = Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
  const rows = [];
  kept.forEach(function (k) {
    const v = info[k.id];
    // YouTube returns nothing for a video this account can't see: private on another account, or deleted.
    if (!v) return drop('private or deleted');
    const st = v.status || {};
    if (st.privacyStatus === 'unlisted') return drop('unlisted');
    if (st.privacyStatus !== 'public') return drop('private');
    if (st.uploadStatus && st.uploadStatus !== 'processed') return drop('still processing');
    if (k.owner !== own) return drop('public on another channel');
    rows.push({ key: '', position: String(rows.length + 1), video_id: k.id, title: k.title, published: k.published,
      seconds: plSeconds_(v.contentDetails && v.contentDetails.duration),
      views: v.statistics && /^\d+$/.test(String(v.statistics.viewCount)) ? String(v.statistics.viewCount) : '',
      embeddable: st.embeddable === true ? 'TRUE' : '', updated: updated });
  });
  return rows;
}

/* ISO 8601 duration (P#DT#H#M#S) to whole seconds as text; '' when it cannot be read. */
function plSeconds_(iso) {
  const s = String(iso || '');
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s);
  if (!m || s === 'P' || /T$/.test(s)) return '';
  return String((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0));
}

function plClean_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function plVideosTab_() {
  const t = namedTab_(PL_VIDEOS_TAB, PL_VIDEO_COLUMNS);
  t.sh.getRange(1, 1, 1, Math.max(t.sh.getLastColumn(), PL_VIDEO_COLUMNS.length)).setNumberFormat('@');
  return t;
}

/* Under the lock: replaces this key's rows in playlist_videos, keeps every other row, writes text only.
   New rows are written over the old block first, then only the leftover tail is cleared (no empty moment). */
function plWrite_(key, videos) {
  const lock = lock_();
  try {
    const t = plVideosTab_();
    const sh = t.sh;
    const width = Math.max(sh.getLastColumn(), PL_VIDEO_COLUMNS.length);
    const last = sh.getLastRow();
    const old = last >= 2 ? sh.getRange(2, 1, last - 1, width).getValues() : [];
    const keep = old.filter(function (r) { return String(r[t.idx.key] == null ? '' : r[t.idx.key]).trim() !== key && r.some(function (x) { return x !== '' && x != null; }); });
    const fresh = videos.map(function (o) {
      const r = new Array(width).fill('');
      PL_VIDEO_COLUMNS.forEach(function (c) { r[t.idx[c]] = c === 'key' ? key : o[c]; });
      return r;
    });
    const all = keep.concat(fresh).map(function (r) { return r.map(function (x) { return safeText_(x); }); });
    if (all.length + 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), all.length + 1 - sh.getMaxRows());
    if (all.length) {
      sh.getRange(2, 1, all.length, width).setNumberFormat('@');
      sh.getRange(2, 1, all.length, width).setValues(all);
    }
    if (old.length > all.length) sh.getRange(2 + all.length, 1, old.length - all.length, width).clearContent();
  } finally {
    lock.releaseLock();
  }
}

/* Counts only: per key, kept and left out by reason. */
function plSummary_(out) {
  if (!out.ok && !out.playlists.length) return 'stopped (' + out.error + ')';
  return out.playlists.map(function (p) {
    if (!p.ok) return p.key + ': failed (' + p.error + '), old rows kept';
    const why = Object.keys(p.dropped).map(function (k) { return k + ' ' + p.dropped[k]; }).join(', ');
    return p.key + ': ' + p.kept + ' kept' + (why ? ', left out: ' + why : ', none left out');
  }).join('; ');
}
