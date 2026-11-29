/**
 * Song QR Code Generator for Google Sheets (Extensions > Apps Script)
 *
 * Behavior:
 * 1. Runs manually from the "Song QR Tools" menu (or directly in the Apps Script editor).
 * 2. Checks the `song_qr` cell for each row; if not NULL or empty, skips to the next row.
 * 3. Uses `spotify_link`, falling back to `appl_music_link` when Spotify is blank.
 * 4. Generates a diamond-dot PNG with square corners (matching the Carmen QR style).
 * 5. Saves `SongTitle_QR.png` to your Google Drive folder with "Anyone with link can view".
 * 6. Writes `https://drive.google.com/file/d/<FILE_ID>/view` into `song_qr`.
 * 7. Uses safe batching (25 rows/run) + 3.5 min timeout guard so it never hits Google's 6-min execution limit.
 *
 * Pre-save QR (Spotify pre-save through DistroKid HyperFollow):
 * - The admin app makes it automatically when a song is saved with a new or changed `distro_kid_presave_url`
 *   (Code.gs saveSong calls qrMakePresave_), and writes the Drive link into `presave_qr`.
 * - For links typed straight into the sheet: Song QR Tools > Generate Missing Pre-save QR Codes.
 * - Same diamond style and Drive folder as the song QRs, file name `SongTitle_PreSave_QR.png`.
 */

const CONFIG = {
  // Paste a Google Drive Folder ID (e.g. '1AbCDeFgHiJkLmNoPqRsTuVwXyZ') or full folder URL
  // (e.g. 'https://drive.google.com/drive/folders/1AbC...').
  // Leave blank ('') to automatically save in the same Drive folder as your existing song_qr
  // files (such as Carmen QR), or create/reuse a "Song QR Codes" folder in My Drive.
  DRIVE_FOLDER_ID: '',

  // Fallback folder name created in My Drive if DRIVE_FOLDER_ID is blank and no existing song_qr folder is found
  DEFAULT_FOLDER_NAME: 'Song QR Codes',

  // Optional owner guardrail: enter your Danyel OZ Google account email here.
  // Because Google Drive always sets file Owner to the account executing the script,
  // this stops the run immediately if Chrome defaults to the wrong Google account.
  EXPECTED_OWNER_EMAIL: '',

  // Artist name written into each Drive file's description metadata
  ARTIST_NAME: 'Danyel OZ',

  // Leave blank ('') to run on the currently active sheet tab, or specify an exact tab name
  SHEET_NAME: '',

  // Output PNG resolution in pixels (matches Carmen QR proportions)
  QR_SIZE: 1000,

  // Maximum QR codes to create in a single run (set to 0 for time-only cap).
  // Keeping this at 25 finishes cleanly in ~35-60 seconds with zero timeout risk.
  MAX_PER_RUN: 25,

  // Delay between API calls (ms) to avoid rate-limit stalls
  REQUEST_DELAY_MS: 300,

  // Strip Spotify personal share tags (?si=...) before generating QRs so scanning
  // never shows "From <Personal Name>" in the Spotify app
  STRIP_SPOTIFY_SI: true,

  // Fallback to QuickChart if QRCode Monkey is temporarily slow or unavailable
  FALLBACK_TO_QUICKCHART: true,

  // Stop safely at 3.5 minutes (leaving a 2.5-minute buffer before Google's 6-minute hard limit)
  MAX_RUNTIME_MS: 210000,

  // Exact column header names in Row 1
  COLUMNS: {
    SONG_TITLE: 'song_title',
    SONG_QR: 'song_qr',
    SPOTIFY_LINK: 'spotify_link',
    APPLE_MUSIC_LINK: 'appl_music_link',
    PRESAVE_LINK: 'distro_kid_presave_url',
    PRESAVE_QR: 'presave_qr',
  },
};

// Only DistroKid HyperFollow pre-save pages get a pre-save QR.
const QR_PRESAVE_RE = /^https:\/\/(www\.)?distrokid\.com\/hyperfollow\/[\w.-]+\/[\w.%-]+\/?$/i;

const AUTO_BATCH_HANDLER_ = 'continueAutoBatchQRs_';

/**
 * Adds the "Song QR Tools" menu. Called from onOpen in Code.gs (one project can only have one onOpen).
 */
function addSongQrMenu() {
  SpreadsheetApp.getUi()
    .createMenu('Song QR Tools')
    .addItem('Generate Missing QR Codes (Next Batch)', 'generateMissingSongQRs')
    .addItem('Generate Missing Pre-save QR Codes', 'generateMissingPresaveQRs')
    .addItem('Auto-Process All Remaining (Safe Batches)', 'startAutoBatchQRs')
    .addItem('Stop Auto-Process', 'stopAutoBatchQRs')
    .addSeparator()
    .addItem('Fix ?si= Spotify Links & Reset Affected QRs', 'fixAndClearSiRows')
    .addItem('Test 1 Song (Quick Check)', 'testSingleSongQR')
    .addItem('Dry Run (Count Missing QRs)', 'dryRunSongQRs')
    .addItem('Check Active Owner Account', 'checkActiveOwnerAccount')
    .addToUi();
}

/**
 * Strips personal Spotify "?si=..." share tags from the spotify_link column (which cause
 * Spotify to show "From Daniel Vizcayno" when scanned) and clears song_qr ONLY on those
 * affected rows (moving the old ?si= QR files to Drive Trash) so you can regenerate clean QRs.
 */
function fixAndClearSiRows() {
  const sheet = getTargetSheet_();
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) {
    notifyUser_('No Song Rows Found', 'No data rows found in "' + sheet.getName() + '".');
    return;
  }

  const cols = resolveColumnIndices_(data[0]);
  let cleanedLinks = 0;
  let clearedQrs = 0;
  let trashedFiles = 0;

  for (let i = 1; i < data.length; i++) {
    const rowNumber = i + 1;
    const rawSpotify = cleanCell_(data[i][cols.spotifyLink]);
    if (!rawSpotify) continue;

    const cleanedSpotify = cleanStreamingUrl_(rawSpotify, true);
    if (cleanedSpotify !== rawSpotify) {
      // 1. Update spotify_link cell to clean URL without ?si=
      sheet.getRange(rowNumber, cols.spotifyLink + 1).setValue(cleanedSpotify);
      cleanedLinks++;

      // 2. If this row already had a song_qr built from the ?si= link, trash old file & clear cell
      const existingQr = cleanCell_(data[i][cols.songQr]);
      if (existingQr && existingQr.toUpperCase() !== 'NULL') {
        const match = existingQr.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
        if (match) {
          try {
            DriveApp.getFileById(match[1]).setTrashed(true);
            trashedFiles++;
          } catch (e) {
            Logger.log('Row ' + rowNumber + ': could not trash old QR file ' + match[1] + ' (' + e.message + ')');
          }
        }
        sheet.getRange(rowNumber, cols.songQr + 1).clearContent();
        clearedQrs++;
      }
    }
  }

  SpreadsheetApp.flush();

  const lines = [
    'Cleaned Spotify links (?si= removed): ' + cleanedLinks,
    'Cleared old song_qr cells for regeneration: ' + clearedQrs,
    'Moved old ?si= QR files to Drive Trash: ' + trashedFiles,
    '',
    cleanedLinks > 0
      ? 'Next step: Run "Song QR Tools > Auto-Process All Remaining" (or "Generate Missing QR Codes") to regenerate clean QRs with no personal "From" banner.'
      : 'No ?si= parameters were found in spotify_link. If any old QR still shows a personal name, clear its song_qr cell and run "Generate Missing QR Codes".',
  ];

  notifyUser_('Spotify ?si= Cleanup Complete', lines.join('\n'));
}

/**
 * Displays which Google account is currently executing the script (and will become
 * the Google Drive Owner of every created QR file).
 */
function checkActiveOwnerAccount() {
  const activeEmail = cleanCell_(Session.getActiveUser().getEmail()) || '(Unavailable in this context)';
  const expected = cleanCell_(CONFIG.EXPECTED_OWNER_EMAIL);
  const lines = [
    'Active Apps Script Account: ' + activeEmail,
    'Drive files created by this script are automatically owned by this Google account.',
  ];
  if (expected) {
    const matches = activeEmail.toLowerCase() === expected.toLowerCase();
    lines.push('Expected Owner Email: ' + expected + (matches ? ' (MATCHES)' : ' (MISMATCH!)'));
  } else {
    lines.push('');
    lines.push('Tip: If you want files owned by your "Danyel OZ" Google account instead of a personal account, open this spreadsheet in a separate Chrome profile or Incognito window signed in ONLY as Danyel OZ.');
  }
  notifyUser_('Active Google Drive Owner Check', lines.join('\n'));
}

/**
 * Manual single-batch run: generates up to CONFIG.MAX_PER_RUN missing QR codes safely.
 */
function generateMissingSongQRs() {
  runQrBatch_({ maxItems: CONFIG.MAX_PER_RUN, interactive: true, autoChain: false });
}

/**
 * Quick 1-song test: verifies QR generation, Drive upload, and song_qr update in ~3 seconds.
 */
function testSingleSongQR() {
  runQrBatch_({ maxItems: 1, interactive: true, autoChain: false });
}

/**
 * Starts automatic safe batching for large catalogs (100+ songs):
 * Processes one safe batch right away, then chains 15-second background triggers
 * until every missing row is filled — never hitting Google's 6-minute timeout.
 */
function startAutoBatchQRs() {
  clearAutoBatchTriggers_();
  const result = runQrBatch_({
    maxItems: CONFIG.MAX_PER_RUN > 0 ? CONFIG.MAX_PER_RUN : 25,
    interactive: false,
    autoChain: true,
  });

  if (result.errorMessage) {
    notifyUser_('Auto-Process Stopped', result.errorMessage);
    return;
  }

  if (result.remainingReady > 0) {
    scheduleNextAutoBatch_();
    notifyUser_(
      'Auto-Process Running in Background',
      'First batch finished: ' +
        result.totalCreated +
        ' QR codes generated.\n' +
        'Remaining rows: ' +
        result.remainingReady +
        '.\n\n' +
        'A background timer will automatically process the remaining batches every ~15 seconds until complete. You can watch song_qr cells populate live or click "Song QR Tools > Stop Auto-Process" anytime.'
    );
  } else {
    notifyUser_(
      'All Missing QR Codes Generated',
      'Generated ' +
        result.totalCreated +
        ' QR codes. No missing rows remain!'
    );
  }
}

/**
 * Background trigger handler invoked automatically between batches.
 */
function continueAutoBatchQRs_() {
  clearAutoBatchTriggers_();
  const result = runQrBatch_({
    maxItems: CONFIG.MAX_PER_RUN > 0 ? CONFIG.MAX_PER_RUN : 25,
    interactive: false,
    autoChain: true,
  });

  if (result.errorMessage) {
    Logger.log('[Auto-Batch Halted] ' + result.errorMessage);
    return;
  }

  if (result.remainingReady > 0 && result.totalCreated > 0) {
    scheduleNextAutoBatch_();
    Logger.log('Scheduled next batch. Remaining ready rows: ' + result.remainingReady);
  } else {
    Logger.log('Auto-batch complete. Remaining ready rows: ' + result.remainingReady);
  }
}

/**
 * Cancels any pending background auto-batch triggers.
 */
function stopAutoBatchQRs() {
  const removed = clearAutoBatchTriggers_();
  notifyUser_(
    'Auto-Process Stopped',
    removed > 0
      ? 'Stopped background batching (' + removed + ' scheduled trigger removed).'
      : 'No background auto-process trigger was active.'
  );
}

/**
 * Core batch processor with strict 3.5-minute time guard and guaranteed sheet flush.
 */
function runQrBatch_(options) {
  const startTime = Date.now();
  const maxItems = options && options.maxItems > 0 ? options.maxItems : 0;
  const interactive = !options || options.interactive !== false;

  try {
    verifyActiveAccount_();
  } catch (err) {
    if (interactive) notifyUser_('Wrong Google Account Active', err.message);
    return { totalCreated: 0, remainingReady: 0, errorMessage: err.message };
  }

  const sheet = getTargetSheet_();
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) {
    const msg = 'The sheet "' + sheet.getName() + '" has no data rows below row 1.';
    if (interactive) notifyUser_('No Song Rows Found', msg);
    return { totalCreated: 0, remainingReady: 0, errorMessage: msg };
  }

  const cols = resolveColumnIndices_(data[0]);

  let folder;
  try {
    folder = resolveTargetFolder_(data, cols);
  } catch (err) {
    if (interactive) notifyUser_('Drive Folder Configuration Error', err.message);
    return { totalCreated: 0, remainingReady: 0, errorMessage: err.message };
  }

  Logger.log('Target Drive folder: "' + folder.getName() + '" (ID: ' + folder.getId() + ')');

  const stats = {
    createdSpotify: 0,
    createdApple: 0,
    skippedExisting: 0,
    skippedNoLink: 0,
    errors: 0,
    pausedReason: '',
    remainingReady: 0,
  };

  let unsavedWrites = 0;

  try {
    for (let i = 1; i < data.length; i++) {
      const rowNumber = i + 1;
      const row = data[i];

      // 1. Check song_qr field value — if not NULL or empty, proceed directly to next row
      const existingQr = cleanCell_(row[cols.songQr]);
      if (existingQr !== '' && existingQr.toUpperCase() !== 'NULL') {
        stats.skippedExisting++;
        continue;
      }

      // 2. Resolve URL: spotify_link primary (cleaned of ?si= share tags), appl_music_link fallback
      const rawSpotifyUrl = cleanCell_(row[cols.spotifyLink]);
      const spotifyUrl = cleanStreamingUrl_(rawSpotifyUrl, CONFIG.STRIP_SPOTIFY_SI);
      const appleUrl = cleanCell_(row[cols.appleMusicLink]);
      const targetUrl = spotifyUrl || appleUrl;
      const source = spotifyUrl ? 'spotify' : (appleUrl ? 'apple' : 'none');

      if (!targetUrl) {
        stats.skippedNoLink++;
        continue;
      }

      const totalSoFar = stats.createdSpotify + stats.createdApple;

      // 3. Respect per-run batch cap so manual runs finish quickly and cleanly
      if (maxItems > 0 && totalSoFar >= maxItems) {
        stats.pausedReason = 'batch_limit';
        stats.remainingReady = countRemainingReady_(data, i, cols);
        break;
      }

      // 4. Respect 3.5-minute time guard (2.5-minute safety buffer before Google's 6-minute limit)
      if (Date.now() - startTime > CONFIG.MAX_RUNTIME_MS) {
        stats.pausedReason = 'time_limit';
        stats.remainingReady = countRemainingReady_(data, i, cols);
        break;
      }

      const songTitle = cleanCell_(row[cols.songTitle]) || ('Row_' + rowNumber);
      const fileName = sanitizeFilename_(songTitle) + '_QR.png';
      const itemStart = Date.now();

      try {
        // 5. Generate Carmen-style diamond-dot QR PNG blob
        const pngBlob = fetchDiamondQrBlob_(targetUrl, fileName);

        // 6. Save PNG to target Google Drive folder, tag artist metadata, and enable public view link
        const driveFile = folder.createFile(pngBlob);
        driveFile.setDescription('Official QR code for "' + songTitle + '" by ' + CONFIG.ARTIST_NAME);
        driveFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

        // 7. Write standard Drive view URL back to song_qr column
        const driveUrl = 'https://drive.google.com/file/d/' + driveFile.getId() + '/view';
        sheet.getRange(rowNumber, cols.songQr + 1).setValue(driveUrl);
        unsavedWrites++;

        // Flush every 5 rows to balance speed and durability
        if (unsavedWrites >= 5) {
          SpreadsheetApp.flush();
          unsavedWrites = 0;
        }

        if (source === 'spotify') {
          stats.createdSpotify++;
        } else {
          stats.createdApple++;
        }

        Logger.log(
          'Row ' +
            rowNumber +
            ' (' +
            songTitle +
            '): saved ' +
            fileName +
            ' in ' +
            (Date.now() - itemStart) +
            'ms'
        );

        if (CONFIG.REQUEST_DELAY_MS > 0) {
          Utilities.sleep(CONFIG.REQUEST_DELAY_MS);
        }
      } catch (err) {
        stats.errors++;
        Logger.log('Row ' + rowNumber + ' (' + songTitle + ') failed: ' + err.message);
      }
    }
  } finally {
    // Always flush any completed rows even if interrupted
    if (unsavedWrites > 0) {
      SpreadsheetApp.flush();
    }
  }

  const totalCreated = stats.createdSpotify + stats.createdApple;
  const elapsedSec = Math.round((Date.now() - startTime) / 1000);

  if (interactive) {
    const lines = [
      'Target Drive Folder: ' + folder.getName() + ' (' + folder.getId() + ')',
      'Generated QR Codes: ' +
        totalCreated +
        ' (Spotify: ' +
        stats.createdSpotify +
        ', Apple Music fallback: ' +
        stats.createdApple +
        ') in ' +
        elapsedSec +
        's',
      'Skipped (song_qr already filled): ' + stats.skippedExisting,
      'Skipped (no Spotify or Apple link): ' + stats.skippedNoLink,
    ];

    if (stats.errors > 0) {
      lines.push('Errors (check View > Executions log): ' + stats.errors);
    }

    if (stats.remainingReady > 0) {
      lines.push('');
      lines.push(
        stats.pausedReason === 'time_limit'
          ? 'Paused safely before Google Apps Script\'s 6-minute execution limit.'
          : 'Batch cap reached (' + maxItems + ' songs per run to prevent timeouts).'
      );
      lines.push('Remaining rows to generate: ' + stats.remainingReady + '.');
      lines.push(
        'Run "Generate Missing QR Codes" again (or choose "Auto-Process All Remaining") — already filled rows are skipped automatically.'
      );
    }

    notifyUser_(
      stats.remainingReady > 0 ? 'Batch Complete — More Rows Remaining' : 'Song QR Generation Complete',
      lines.join('\n')
    );
  }

  return {
    totalCreated: totalCreated,
    remainingReady: stats.remainingReady,
    errorMessage: '',
  };
}

/**
 * Dry-run helper: audits the sheet without creating files or modifying any cells.
 */
function dryRunSongQRs() {
  const sheet = getTargetSheet_();
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) {
    notifyUser_('Dry Run Complete', 'No data rows found in "' + sheet.getName() + '".');
    return;
  }

  const cols = resolveColumnIndices_(data[0]);
  let readySpotify = 0;
  let readyApple = 0;
  let skippedExisting = 0;
  let skippedNoLink = 0;
  let spotifyWithSiCount = 0;

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const spotifyUrl = cleanCell_(row[cols.spotifyLink]);
    if (spotifyUrl && cleanStreamingUrl_(spotifyUrl, true) !== spotifyUrl) {
      spotifyWithSiCount++;
    }

    const existingQr = cleanCell_(row[cols.songQr]);
    if (existingQr !== '' && existingQr.toUpperCase() !== 'NULL') {
      skippedExisting++;
      continue;
    }

    const appleUrl = cleanCell_(row[cols.appleMusicLink]);

    if (spotifyUrl) {
      readySpotify++;
    } else if (appleUrl) {
      readyApple++;
    } else {
      skippedNoLink++;
    }
  }

  const summary = [
    'Sheet: ' + sheet.getName() + ' (' + (data.length - 1) + ' song rows)',
    'Would generate from Spotify: ' + readySpotify,
    'Would generate from Apple Music fallback: ' + readyApple,
    'Would skip (song_qr already populated): ' + skippedExisting,
    'Would skip (no streaming link): ' + skippedNoLink,
    'Spotify links containing ?si= share tag: ' + spotifyWithSiCount + (CONFIG.STRIP_SPOTIFY_SI ? ' (will be stripped automatically)' : ''),
  ].join('\n');

  notifyUser_('Dry Run Preview (No Changes Made)', summary);
}

/**
 * Calls QRCode Monkey API to produce a diamond-dot QR PNG with square corner eyes
 * matching the Carmen QR sample. Falls back to QuickChart if configured.
 */
function fetchDiamondQrBlob_(targetUrl, fileName) {
  const payload = {
    data: targetUrl,
    size: CONFIG.QR_SIZE,
    file: 'png',
    download: false,
    config: {
      body: 'diamond',
      eye: 'frame0',
      eyeBall: 'ball0',
      bodyColor: '#000000',
      bgColor: '#FFFFFF',
      eye1Color: '#000000',
      eye2Color: '#000000',
      eye3Color: '#000000',
      eyeBall1Color: '#000000',
      eyeBall2Color: '#000000',
      eyeBall3Color: '#000000',
      erf1: [],
      erf2: [],
      erf3: [],
      brf1: [],
      brf2: [],
      brf3: [],
      gradientColor1: '',
      gradientColor2: '',
      gradientType: 'linear',
      gradientOnEyes: false,
    },
  };

  try {
    const response = UrlFetchApp.fetch('https://api.qrcode-monkey.com/qr/custom', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    if (response.getResponseCode() === 200) {
      const contentType = response.getHeaders()['Content-Type'] || '';
      if (contentType.indexOf('image/png') !== -1 || response.getBlob().getBytes().length > 500) {
        return response.getBlob().setName(fileName);
      }
    }

    throw new Error('QRCode Monkey returned HTTP ' + response.getResponseCode());
  } catch (primaryErr) {
    if (!CONFIG.FALLBACK_TO_QUICKCHART) {
      throw primaryErr;
    }

    Logger.log('Primary diamond QR API failed (' + primaryErr.message + '); falling back to QuickChart.');
    const fallbackUrl =
      'https://quickchart.io/qr?text=' +
      encodeURIComponent(targetUrl) +
      '&size=' +
      CONFIG.QR_SIZE +
      '&margin=2&ecLevel=M&format=png';

    const fallbackResponse = UrlFetchApp.fetch(fallbackUrl, { muteHttpExceptions: true });
    if (fallbackResponse.getResponseCode() !== 200) {
      throw new Error('Both QRCode Monkey and QuickChart failed (HTTP ' + fallbackResponse.getResponseCode() + ')');
    }
    return fallbackResponse.getBlob().setName(fileName);
  }
}

/**
 * Resolves the destination Google Drive folder:
 * 1. If CONFIG.DRIVE_FOLDER_ID contains a folder URL or folder ID, opens that folder.
 * 2. If CONFIG.DRIVE_FOLDER_ID contains an existing Drive file URL (/file/d/<ID>),
 *    opens that file's parent folder.
 * 3. If CONFIG.DRIVE_FOLDER_ID is blank, auto-detects the parent folder of an existing
 *    song_qr Drive link (e.g., Carmen QR), or finds/creates CONFIG.DEFAULT_FOLDER_NAME.
 */
function resolveTargetFolder_(data, cols) {
  const raw = cleanCell_(CONFIG.DRIVE_FOLDER_ID);

  if (raw && raw !== 'PASTE_YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE' && raw.toUpperCase() !== 'AUTO') {
    const folderUrlMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]{10,})/) || raw.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    if (folderUrlMatch) {
      return DriveApp.getFolderById(folderUrlMatch[1]);
    }

    const fileUrlMatch = raw.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileUrlMatch) {
      const refFile = DriveApp.getFileById(fileUrlMatch[1]);
      const parents = refFile.getParents();
      if (parents.hasNext()) {
        return parents.next();
      }
      return DriveApp.getRootFolder();
    }

    if (/^https?:\/\//i.test(raw) || raw.indexOf('/') !== -1) {
      throw new Error(
        'Invalid CONFIG.DRIVE_FOLDER_ID: "' +
          raw +
          '".\n\n' +
          'Note: "https://drive.google.com/file/d/" is a file URL prefix, not a folder ID (the script automatically formats saved files as https://drive.google.com/file/d/<ID>/view).\n\n' +
          'To fix: either paste a real Google Drive folder URL (https://drive.google.com/drive/folders/<FOLDER_ID>), paste just the Folder ID, or set DRIVE_FOLDER_ID to "" (empty) to save automatically into the same folder as your Carmen QR file.'
      );
    }

    try {
      return DriveApp.getFolderById(raw);
    } catch (err) {
      throw new Error(
        'Could not open Drive folder ID "' + raw + '". Verify the ID and Drive permissions.\n\nDetails: ' + err.message
      );
    }
  }

  // Auto mode: reuse the folder where an existing song_qr file (like Carmen QR) already lives
  for (let i = 1; i < data.length; i++) {
    const existingQr = cleanCell_(data[i][cols.songQr]);
    const match = existingQr.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (match) {
      try {
        const existingFile = DriveApp.getFileById(match[1]);
        const parents = existingFile.getParents();
        if (parents.hasNext()) {
          return parents.next();
        }
      } catch (e) {
        // Ignore inaccessible reference files and keep scanning
      }
    }
  }

  // Fallback: find or create DEFAULT_FOLDER_NAME in My Drive
  const folderName = CONFIG.DEFAULT_FOLDER_NAME || 'Song QR Codes';
  const existingFolders = DriveApp.getFoldersByName(folderName);
  if (existingFolders.hasNext()) {
    return existingFolders.next();
  }
  return DriveApp.createFolder(folderName);
}

function scheduleNextAutoBatch_() {
  ScriptApp.newTrigger(AUTO_BATCH_HANDLER_).timeBased().after(15 * 1000).create();
}

function clearAutoBatchTriggers_() {
  const triggers = ScriptApp.getProjectTriggers();
  let removed = 0;
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === AUTO_BATCH_HANDLER_) {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  return removed;
}

/**
 * Verifies that the active Google account matches CONFIG.EXPECTED_OWNER_EMAIL (if set),
 * preventing accidental file creation under the wrong Google Drive owner.
 */
function verifyActiveAccount_() {
  const expected = cleanCell_(CONFIG.EXPECTED_OWNER_EMAIL);
  if (!expected) return;

  const activeEmail = cleanCell_(Session.getActiveUser().getEmail());
  if (activeEmail && activeEmail.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(
      'Currently running as "' +
        activeEmail +
        '", but CONFIG.EXPECTED_OWNER_EMAIL is set to "' +
        expected +
        '".\n\n' +
        'Because Google Drive assigns file ownership to whichever account runs the script, open this spreadsheet in a Chrome profile or Incognito window signed in ONLY as "' +
        expected +
        '" and run again.'
    );
  }
}

/**
 * Resolves the target sheet by CONFIG.SHEET_NAME or defaults to the active sheet.
 */
function getTargetSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (CONFIG.SHEET_NAME) {
    const named = ss.getSheetByName(CONFIG.SHEET_NAME);
    if (!named) {
      throw new Error('Sheet tab "' + CONFIG.SHEET_NAME + '" was not found.');
    }
    return named;
  }
  return ss.getActiveSheet();
}

/**
 * Finds 0-based column indices dynamically from Row 1 headers.
 */
function resolveColumnIndices_(headerRow) {
  const lookup = {};
  for (let c = 0; c < headerRow.length; c++) {
    const key = cleanCell_(headerRow[c]).toLowerCase();
    if (key) lookup[key] = c;
  }

  const find = function (name) {
    const idx = lookup[name.toLowerCase()];
    if (idx === undefined) {
      throw new Error('Required header column "' + name + '" was not found in Row 1.');
    }
    return idx;
  };

  return {
    songTitle: find(CONFIG.COLUMNS.SONG_TITLE),
    songQr: find(CONFIG.COLUMNS.SONG_QR),
    spotifyLink: find(CONFIG.COLUMNS.SPOTIFY_LINK),
    appleMusicLink: find(CONFIG.COLUMNS.APPLE_MUSIC_LINK),
  };
}

function countRemainingReady_(data, startIndex, cols) {
  let remaining = 0;
  for (let i = startIndex; i < data.length; i++) {
    const row = data[i];
    const existingQr = cleanCell_(row[cols.songQr]);
    if (existingQr !== '' && existingQr.toUpperCase() !== 'NULL') continue;
    if (cleanCell_(row[cols.spotifyLink]) || cleanCell_(row[cols.appleMusicLink])) {
      remaining++;
    }
  }
  return remaining;
}

function cleanStreamingUrl_(url, stripSpotifySi) {
  const trimmed = cleanCell_(url);
  if (!trimmed || !stripSpotifySi) return trimmed;
  if (!/open\.spotify\.com/i.test(trimmed)) return trimmed;

  const parts = trimmed.split('?');
  if (parts.length < 2) return trimmed;

  const base = parts[0];
  const rawQuery = parts.slice(1).join('?');
  const kept = [];
  const pairs = rawQuery.split('&');
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i];
    if (!pair) continue;
    const key = pair.split('=')[0].toLowerCase();
    if (
      key === 'si' ||
      key === 'pt' ||
      key === 'nd' ||
      key.indexOf('utm_') === 0
    ) {
      continue;
    }
    kept.push(pair);
  }
  return kept.length > 0 ? base + '?' + kept.join('&') : base;
}

function cleanCell_(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function sanitizeFilename_(title) {
  return (
    title
      .replace(/[\\/:*?"<>|#%]+/g, '')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Song'
  );
}

/**
 * Displays a modal dialog when triggered from Google Sheets UI, or logs cleanly
 * when run directly from the Apps Script editor.
 */
function notifyUser_(title, message) {
  Logger.log('[' + title + ']\n' + message);
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert(title, message, ui.ButtonSet.OK);
  } catch (e) {
    // Running from the Apps Script editor without an active Sheets UI context
  }
}

/* ---------- Pre-save QR ---------- */

/**
 * Makes one pre-save QR for a song and returns its Drive view link. Used by the admin app (Code.gs saveSong)
 * and by generateMissingPresaveQRs. Throws when the link isn't a DistroKid pre-save link or the QR can't be made.
 */
function qrMakePresave_(songTitle, presaveUrl, sheet) {
  const url = cleanCell_(presaveUrl);
  if (!QR_PRESAVE_RE.test(url)) throw new Error('not a DistroKid pre-save link');
  const data = sheet.getDataRange().getValues();
  const folder = resolveTargetFolder_(data, resolveColumnIndices_(data[0]));
  const title = cleanCell_(songTitle) || 'Song';
  const file = folder.createFile(fetchDiamondQrBlob_(url, sanitizeFilename_(title) + '_PreSave_QR.png'));
  file.setDescription('Spotify pre-save QR for "' + title + '" by ' + CONFIG.ARTIST_NAME);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

/**
 * Menu: makes the pre-save QR for every row that has a DistroKid pre-save link and an empty presave_qr.
 * Same batch cap and time guard as the song QRs.
 */
function generateMissingPresaveQRs() {
  const startTime = Date.now();
  try {
    verifyActiveAccount_();
  } catch (err) {
    notifyUser_('Wrong Google Account Active', err.message);
    return;
  }
  const sheet = getTargetSheet_();
  const data = sheet.getDataRange().getValues();
  const head = (data[0] || []).map(function (h) { return cleanCell_(h).toLowerCase(); });
  const linkCol = head.indexOf(CONFIG.COLUMNS.PRESAVE_LINK.toLowerCase());
  let qrCol = head.indexOf(CONFIG.COLUMNS.PRESAVE_QR.toLowerCase());
  const titleCol = head.indexOf(CONFIG.COLUMNS.SONG_TITLE.toLowerCase());
  if (linkCol < 0 || titleCol < 0) {
    notifyUser_('No Pre-save Column', 'This tab has no "' + CONFIG.COLUMNS.PRESAVE_LINK + '" column. Open the song tab ' +
      '(the one with song_title) and run it again, or save a pre-save link once in the admin app.');
    return;
  }
  if (qrCol < 0) {
    // First run: add presave_qr at the end of row 1 (text format), like the admin app does.
    qrCol = sheet.getLastColumn();
    if (sheet.getMaxColumns() < qrCol + 1) sheet.insertColumnsAfter(sheet.getMaxColumns(), 1);
    sheet.getRange(1, qrCol + 1).setValue(CONFIG.COLUMNS.PRESAVE_QR).setFontWeight('bold');
    sheet.getRange(1, qrCol + 1, sheet.getMaxRows(), 1).setNumberFormat('@');
    data.forEach(function (r) { r[qrCol] = ''; });
  }
  const stats = { made: 0, skippedBadLink: 0, errors: 0, left: 0 };
  for (let i = 1; i < data.length; i++) {
    const url = cleanCell_(data[i][linkCol]);
    if (!url || cleanCell_(data[i][qrCol])) continue;
    if (!QR_PRESAVE_RE.test(url)) { stats.skippedBadLink++; continue; }
    if ((CONFIG.MAX_PER_RUN > 0 && stats.made >= CONFIG.MAX_PER_RUN) || Date.now() - startTime > CONFIG.MAX_RUNTIME_MS) { stats.left++; continue; }
    const title = cleanCell_(data[i][titleCol]) || ('Row_' + (i + 1));
    try {
      sheet.getRange(i + 1, qrCol + 1).setValue(qrMakePresave_(title, url, sheet));
      stats.made++;
      if (CONFIG.REQUEST_DELAY_MS > 0) Utilities.sleep(CONFIG.REQUEST_DELAY_MS);
    } catch (err) {
      stats.errors++;
      Logger.log('Row ' + (i + 1) + ' (' + title + ') pre-save QR failed: ' + err.message);
    }
  }
  SpreadsheetApp.flush();
  const lines = ['Pre-save QR codes made: ' + stats.made];
  if (stats.skippedBadLink) lines.push('Skipped (not a distrokid.com/hyperfollow/ link): ' + stats.skippedBadLink);
  if (stats.errors) lines.push('Errors (check View > Executions log): ' + stats.errors);
  if (stats.left) lines.push('Still to do (run it again): ' + stats.left);
  notifyUser_('Pre-save QR Codes', lines.join('\n'));
}
