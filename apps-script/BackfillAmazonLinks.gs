/**
 * Danyel OZ Song Database — Amazon Music Link Back-Fill (Google Apps Script)
 * --------------------------------------------------------------------------
 * Paste into Google Sheets -> Extensions -> Apps Script, save, and reload your Sheet.
 * A "Catalog Tools" menu will appear with resumable batch back-filling.
 *
 * Verified Pipeline:
 *   1. Spotify URL -> Odesli SSR (__NEXT_DATA__)
 *   2. Apple Music URL / song_id -> Odesli SSR
 *   3. song_upc -> iTunes Lookup API (multi-region) -> Odesli SSR
 *   4. song_ISRC -> Deezer ISRC API -> Odesli SSR
 *   • Strict artist verification: requires "Danyel OZ"
 *   • Multi-region fallback: amazon.com -> amazon.co.uk -> amazon.de -> amazon.fr -> amazon.ca
 *   • Safe 5-minute checkpointing via PropertiesService (never times out)
 */

var AMAZON_BACKFILL_CONFIG = {
  SHEET_NAME: "", // Leave blank to use the active sheet
  REQUIRED_ARTIST: "Danyel OZ",
  STRICT_ARTIST_CHECK: true,
  DEFAULT_FORMAT: 'music', // 'music' (music.amazon.*) or 'store' (amazon.*)
  WRITE_HELPER_COLUMNS: true,
  REQUEST_DELAY_MS: 850,
  MAX_RETRIES: 3,
  RETRY_BACKOFF_MS: 1200,
  MAX_RUNTIME_MS: 290000, // Stops safely at ~4m50s and saves resume cursor
  REGIONS: [
  { code: 'US', storeDomain: 'amazon.com', musicDomain: 'music.amazon.com', itunesCountry: 'us' },
  { code: 'GB', storeDomain: 'amazon.co.uk', musicDomain: 'music.amazon.co.uk', itunesCountry: 'gb' },
  { code: 'DE', storeDomain: 'amazon.de', musicDomain: 'music.amazon.de', itunesCountry: 'de' },
  { code: 'FR', storeDomain: 'amazon.fr', musicDomain: 'music.amazon.fr', itunesCountry: 'fr' },
  { code: 'CA', storeDomain: 'amazon.ca', musicDomain: 'music.amazon.ca', itunesCountry: 'ca' },
  ],
};

/**
 * Adds the "Amazon Back-Fill" menu to your Google Sheet.
 * NOTE: If another .gs file in this project already defines onOpen(), remove the
 * onOpen() below and call addAmazonBackfillMenu() from your existing onOpen().
 */
function onOpen() {
  addAmazonBackfillMenu();
}

function addAmazonBackfillMenu() {
  SpreadsheetApp.getUi()
    .createMenu('Amazon Back-Fill')
    .addItem('Back-fill Empty Amazon Links (Resumable)', 'backfillEmptyAmazonLinks')
    .addItem('Back-fill Selected Rows Only', 'backfillSelectedRows')
    .addSeparator()
    .addItem('Reset Resume Cursor', 'resetAmazonBackfillCursor')
    .addToUi();
}

function resetAmazonBackfillCursor() {
  PropertiesService.getDocumentProperties().deleteProperty('AMAZON_BACKFILL_CURSOR');
  SpreadsheetApp.getActiveSpreadsheet().toast('Resume cursor reset to row 2.', 'Amazon Back-Fill', 4);
}

function amazonBackfill_getTargetSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (AMAZON_BACKFILL_CONFIG.SHEET_NAME) {
    const named = ss.getSheetByName(AMAZON_BACKFILL_CONFIG.SHEET_NAME);
    if (named) return named;
  }
  return ss.getActiveSheet();
}

function backfillEmptyAmazonLinks() {
  const sheet = amazonBackfill_getTargetSheet_();
  const props = PropertiesService.getDocumentProperties();
  const startRow = Number(props.getProperty('AMAZON_BACKFILL_CURSOR') || 2);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  amazonBackfill_runBatchRows_(sheet, startRow, lastRow, true, props);
}

function backfillSelectedRows() {
  const sheet = amazonBackfill_getTargetSheet_();
  const range = sheet.getActiveRange();
  if (!range) return;
  const startRow = Math.max(2, range.getRow());
  const endRow = range.getLastRow();
  amazonBackfill_runBatchRows_(sheet, startRow, endRow, false, null);
}

function amazonBackfill_runBatchRows_(sheet, startRow, endRow, skipExisting, props) {
  const startedAt = Date.now();
  const headerRange = sheet.getRange(1, 1, 1, sheet.getLastColumn());
  const headers = headerRange.getValues()[0].map((h) => String(h).trim());

  const col = (name) => headers.findIndex((h) => h.toLowerCase() === name.toLowerCase()) + 1;
  const cSongId = col('song_id');
  const cTitle = col('song_title');
  const cIsrc = col('song_ISRC');
  const cUpc = col('song_upc');
  const cSpotify = col('spotify_link');
  const cApple = col('appl_music_link');
  const cAmazon = col('amazon_link');

  if (!cAmazon) {
    throw new Error('Could not find an "amazon_link" header column in row 1.');
  }

  // Optional helper columns for dual preview + regional domain + lookup audit
  let cMusicPreview = col('amazon_music_preview');
  let cStorePreview = col('amazon_store_preview');
  let cDomain = col('amazon_region_domain');
  let cStatus = col('amazon_lookup_status');

  if (AMAZON_BACKFILL_CONFIG.WRITE_HELPER_COLUMNS) {
    const ensureCol = (existingIdx, label) => {
      if (existingIdx > 0) return existingIdx;
      const nextCol = sheet.getLastColumn() + 1;
      sheet.getRange(1, nextCol).setValue(label);
      return nextCol;
    };
    cMusicPreview = ensureCol(cMusicPreview, 'amazon_music_preview');
    cStorePreview = ensureCol(cStorePreview, 'amazon_store_preview');
    cDomain = ensureCol(cDomain, 'amazon_region_domain');
    cStatus = ensureCol(cStatus, 'amazon_lookup_status');
  }

  let matched = 0;
  let skipped = 0;
  let unresolved = 0;

  for (let r = startRow; r <= endRow; r++) {
    if (Date.now() - startedAt > AMAZON_BACKFILL_CONFIG.MAX_RUNTIME_MS) {
      if (props) props.setProperty('AMAZON_BACKFILL_CURSOR', String(r));
      SpreadsheetApp.getActiveSpreadsheet().toast(
        'Paused cleanly at row ' + r + ' (matched ' + matched + '). Run again to resume.',
        'Amazon Back-Fill',
        8
      );
      return;
    }

    const rowValues = sheet.getRange(r, 1, 1, sheet.getLastColumn()).getValues()[0];
    const read = (cIdx) => (cIdx > 0 ? String(rowValues[cIdx - 1] || '').trim() : '');

    if (skipExisting && read(cAmazon)) {
      skipped++;
      continue;
    }

    const result = amazonBackfill_resolveRowCascade_({
      songId: read(cSongId),
      songTitle: read(cTitle),
      isrc: read(cIsrc),
      upc: read(cUpc),
      spotifyLink: read(cSpotify),
      appleMusicLink: read(cApple),
    });

    if (result.status === 'OK' && result.amazonLink) {
      sheet.getRange(r, cAmazon).setValue(result.amazonLink);
      matched++;
    } else {
      unresolved++;
    }

    if (AMAZON_BACKFILL_CONFIG.WRITE_HELPER_COLUMNS) {
      sheet.getRange(r, cMusicPreview).setValue(result.amazonMusicUrl || '');
      sheet.getRange(r, cStorePreview).setValue(result.amazonStoreUrl || '');
      sheet.getRange(r, cDomain).setValue(result.regionalDomain || '');
      sheet.getRange(r, cStatus).setValue(
        result.status === 'OK'
          ? 'VERIFIED (' + result.matchedArtist + ' · ' + result.stage + ')'
          : result.errorMessage || result.status
      );
    }

    SpreadsheetApp.flush();
    if (r < endRow && AMAZON_BACKFILL_CONFIG.REQUEST_DELAY_MS > 0) {
      Utilities.sleep(AMAZON_BACKFILL_CONFIG.REQUEST_DELAY_MS);
    }
  }

  if (props) props.deleteProperty('AMAZON_BACKFILL_CURSOR');
  SpreadsheetApp.getActiveSpreadsheet().toast(
    'Done! Matched: ' + matched + ' | Skipped: ' + skipped + ' | Unresolved: ' + unresolved,
    'Amazon Back-Fill',
    8
  );
}

function amazonBackfill_normalizeArtist_(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function amazonBackfill_verifyArtist_(candidate) {
  if (!AMAZON_BACKFILL_CONFIG.STRICT_ARTIST_CHECK || !AMAZON_BACKFILL_CONFIG.REQUIRED_ARTIST) return true;
  if (!candidate) return false;
  const req = amazonBackfill_normalizeArtist_(AMAZON_BACKFILL_CONFIG.REQUIRED_ARTIST);
  const cand = amazonBackfill_normalizeArtist_(candidate);
  return cand.indexOf(req) !== -1 || cand.replace(/\s+/g, '').indexOf(req.replace(/\s+/g, '')) !== -1;
}

function amazonBackfill_fetchWithRetry_(url) {
  const retryCodes = { 408: true, 429: true, 500: true, 502: true, 503: true, 504: true };
  for (let attempt = 0; attempt <= AMAZON_BACKFILL_CONFIG.MAX_RETRIES; attempt++) {
    try {
      const resp = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        followRedirects: true,
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      const code = resp.getResponseCode();
      if (retryCodes[code] && attempt < AMAZON_BACKFILL_CONFIG.MAX_RETRIES) {
        Utilities.sleep(Math.min(AMAZON_BACKFILL_CONFIG.RETRY_BACKOFF_MS * Math.pow(1.8, attempt), 8000));
        continue;
      }
      return { code: code, body: resp.getContentText() };
    } catch (err) {
      if (attempt < AMAZON_BACKFILL_CONFIG.MAX_RETRIES) {
        Utilities.sleep(Math.min(AMAZON_BACKFILL_CONFIG.RETRY_BACKOFF_MS * Math.pow(1.8, attempt), 8000));
        continue;
      }
      return { code: 0, body: '', error: String(err) };
    }
  }
  return { code: 0, body: '', error: 'Retry limit reached' };
}

function amazonBackfill_rewriteHost_(url, newHost) {
  return url.replace(/^(https?:\/\/)([^/?#]+)/i, '$1' + newHost);
}

function amazonBackfill_resolveViaOdesli_(odesliUrl, stageName, hintArtist, hintRegion) {
  const res = amazonBackfill_fetchWithRetry_(odesliUrl);
  if (res.code !== 200 || !res.body) return { hit: false, error: res.error };

  const m = res.body.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return { hit: false };

  let json;
  try {
    json = JSON.parse(m[1]);
  } catch (e) {
    return { hit: false };
  }

  const pageData = json.props && json.props.pageProps && json.props.pageProps.pageData;
  if (!pageData) return { hit: false };

  const entity = pageData.entityData || {};
  let artist = entity.artistName || entity.artist || pageData.artistName || hintArtist || '';

  const musicLinks = [];
  const storeLinks = [];
  (pageData.sections || []).forEach((s) => {
    (s.links || []).forEach((l) => {
      if (!l || !l.url) return;
      const p = String(l.platform || '').toLowerCase();
      if (!artist && l.artistName) artist = l.artistName;
      if (p === 'amazonmusic') musicLinks.push(l);
      if (p === 'amazonstore') storeLinks.push(l);
    });
  });

  if (!amazonBackfill_verifyArtist_(artist)) {
    return { hit: false, mismatchArtist: artist || 'Unknown' };
  }
  if (!musicLinks.length && !storeLinks.length) return { hit: false };

  let pickedRegion = AMAZON_BACKFILL_CONFIG.REGIONS[0];
  let musicBase = musicLinks[0] ? musicLinks[0].url : '';
  let storeBase = storeLinks[0] ? storeLinks[0].url : '';

  for (let i = 0; i < AMAZON_BACKFILL_CONFIG.REGIONS.length; i++) {
    const reg = AMAZON_BACKFILL_CONFIG.REGIONS[i];
    const mHit = musicLinks.find((l) => String(l.country || '').toUpperCase() === reg.code);
    const sHit = storeLinks.find((l) => String(l.country || '').toUpperCase() === reg.code);
    if (mHit || sHit) {
      pickedRegion = reg;
      musicBase = (mHit && mHit.url) || musicBase;
      storeBase = (sHit && sHit.url) || storeBase;
      break;
    }
  }
  if (hintRegion) {
    const hinted = AMAZON_BACKFILL_CONFIG.REGIONS.find((r) => r.code === hintRegion);
    if (hinted && !musicLinks.some((l) => String(l.country || '').toUpperCase() === pickedRegion.code)) {
      pickedRegion = hinted;
    }
  }

  const amazonMusicUrl = musicBase ? amazonBackfill_rewriteHost_(musicBase, pickedRegion.musicDomain) : '';
  const amazonStoreUrl = storeBase ? amazonBackfill_rewriteHost_(storeBase, pickedRegion.storeDomain) : '';
  const chosen = AMAZON_BACKFILL_CONFIG.DEFAULT_FORMAT === 'store'
    ? (amazonStoreUrl || amazonMusicUrl)
    : (amazonMusicUrl || amazonStoreUrl);

  return {
    hit: true,
    status: 'OK',
    amazonLink: chosen,
    amazonMusicUrl: amazonMusicUrl,
    amazonStoreUrl: amazonStoreUrl,
    regionalDomain: pickedRegion.storeDomain,
    matchedArtist: artist || AMAZON_BACKFILL_CONFIG.REQUIRED_ARTIST,
    stage: stageName,
  };
}

function amazonBackfill_resolveRowCascade_(row) {
  let mismatchArtist = '';

  // Stage 1: Spotify URL
  const spMatch = row.spotifyLink.match(/^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(album|track)\/([A-Za-z0-9]{22})/i);
  if (spMatch) {
    const host = spMatch[1].toLowerCase() === 'album' ? 'album.link' : 'song.link';
    const r1 = amazonBackfill_resolveViaOdesli_('https://' + host + '/s/' + spMatch[2], 'spotify_odesli', '', '');
    if (r1.hit) return r1;
    if (r1.mismatchArtist) mismatchArtist = r1.mismatchArtist;
  }

  // Stage 2: Apple Music URL or numeric song_id
  let appleType = '';
  let appleId = '';
  if (/^https?:\/\/music\.apple\.com\//i.test(row.appleMusicLink)) {
    const t = row.appleMusicLink.match(/[?&]i=(\d{6,12})/);
    const a = row.appleMusicLink.match(/\/album\/(?:[^/?#]+\/)?(\d{6,12})/i);
    if (t) { appleType = 'song'; appleId = t[1]; }
    else if (a) { appleType = 'album'; appleId = a[1]; }
  } else if (/^\d{8,12}$/.test(row.songId)) {
    appleType = 'album';
    appleId = row.songId;
  }
  if (appleId) {
    const host = appleType === 'album' ? 'album.link' : 'song.link';
    const r2 = amazonBackfill_resolveViaOdesli_('https://' + host + '/i/' + appleId, 'apple_odesli', '', '');
    if (r2.hit) return r2;
    if (r2.mismatchArtist) mismatchArtist = r2.mismatchArtist;
  }

  // Stage 3: UPC -> iTunes multi-region -> Odesli
  const upc = row.upc.replace(/[-\s]/g, '');
  if (/^\d{12,14}$/.test(upc)) {
    for (let i = 0; i < AMAZON_BACKFILL_CONFIG.REGIONS.length; i++) {
      const reg = AMAZON_BACKFILL_CONFIG.REGIONS[i];
      const itRes = amazonBackfill_fetchWithRetry_('https://itunes.apple.com/lookup?upc=' + encodeURIComponent(upc) + '&country=' + reg.itunesCountry);
      if (itRes.code === 200 && itRes.body) {
        try {
          const parsed = JSON.parse(itRes.body);
          const item = parsed.results && parsed.results[0];
          if (item && item.collectionId) {
            if (!amazonBackfill_verifyArtist_(item.artistName)) {
              mismatchArtist = item.artistName || 'Unknown';
              continue;
            }
            const r3 = amazonBackfill_resolveViaOdesli_('https://album.link/i/' + item.collectionId, 'upc_itunes:' + reg.code, item.artistName, reg.code);
            if (r3.hit) return r3;
            break;
          }
        } catch (e) {
          // Skip malformed JSON response
        }
      }
    }
  }

  // Stage 4: ISRC -> Deezer -> Odesli
  const isrc = row.isrc.replace(/[-\s]/g, '').toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)) {
    const dzRes = amazonBackfill_fetchWithRetry_('https://api.deezer.com/track/isrc:' + encodeURIComponent(isrc));
    if (dzRes.code === 200 && dzRes.body) {
      try {
        const dz = JSON.parse(dzRes.body);
        if (dz && dz.id) {
          const dzArtist = (dz.artist && dz.artist.name) || '';
          if (!amazonBackfill_verifyArtist_(dzArtist)) {
            mismatchArtist = dzArtist || 'Unknown';
          } else {
            const r4 = amazonBackfill_resolveViaOdesli_('https://song.link/d/' + dz.id, 'isrc_deezer', dzArtist, '');
            if (r4.hit) return r4;
          }
        }
      } catch (e) {
        // Skip malformed JSON response
      }
    }
  }

  if (mismatchArtist) {
    return {
      status: 'ARTIST_MISMATCH',
      errorMessage: 'Rejected: matched artist "' + mismatchArtist + '" != "' + AMAZON_BACKFILL_CONFIG.REQUIRED_ARTIST + '"',
    };
  }
  return {
    status: 'NOT_FOUND',
    errorMessage: 'No verified Amazon Music listing found across configured regional storefronts.',
  };
}
