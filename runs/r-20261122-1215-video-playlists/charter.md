# Charter — r-20261122-1215-video-playlists

## Goal
Let the home page "Music Videos" carousel (today an inline Google Sites embed-code block, original saved as
runs/r-20261122-1215-video-playlists/original-carousel.html) show one YouTube playlist, so Daniel can later separate Music Videos, Shorts,
Behind the Scenes and Recorded Live. First playlist: https://www.youtube.com/playlist?list=PLd786SAFI2_utuzmRXPE1-uN2-vQbdAE3

## Facts
- The carousel loads from a separate Apps Script API (CONFIG.apiUrl) whose code we do not have; it returns all
  92 channel videos incl. Shorts and ignores any playlist parameter. YouTube's playlist RSS feed returns only 1
  entry for this 93-video playlist, so it is unusable.
- The admin Apps Script project (bound to the Song Database) already uses the YouTube advanced service
  (Shorts.gs:399, 602, 612; ShortsMaker.gs:401).

## Data contract (fixed)
- Public tab `video_playlists` (Daniel edits): key, playlist_id, title, tagline, show. Setup creates it with one
  row: music-videos | PLd786SAFI2_utuzmRXPE1-uN2-vQbdAE3 | Music Videos | MUSIC VIDEOS | TRUE.
- Public tab `playlist_videos` (written by the script only): key, position, video_id, title, published (ISO),
  seconds, views, embeddable (TRUE/blank), updated. All text format '@', header-matched, rewritten per key.

## Acceptance criteria
- C-1 New apps-script/Playlists.gs (prefix pl*/PL_*): plSetup() (Daniel runs once: creates the two tabs if
  missing, shows counts, fills playlist_videos), plRefresh() (all rows with show TRUE, or one key), a daily
  trigger installer/remover touching only its own handler; for each playlist: YouTube.PlaylistItems.list paged
  (snippet,contentDetails, maxResults 50), keep playlist order, drop private/deleted/unavailable items and
  videos from other channels, then YouTube.Videos.list in batches of 50 (contentDetails, statistics, status) for
  seconds (ISO 8601 duration), views, embeddable; lock_(), safeText_, '@' format, a failed playlist leaves its
  old rows untouched; playlist_id validated (^PL[\w-]{10,64}$ or similar YouTube list id pattern), key validated
  (^[a-z0-9-]{1,40}$). Node unit test with mocks; no other .gs changed; no name clashes.
- C-2 New danyeloz-embeds/videos.html: the original carousel's look and behaviour (cards, drag/swipe, arrows,
  keyboard, auto-rotate, player modal, subscribe button, skeleton, cache) converted to the widget rules: text-only
  DOM (no innerHTML anywhere), video ids validated ^[\w-]{11}$, images only i.ytimg.com, player only
  youtube-nocookie.com, links https on youtube.com only. ?list=<key> picks a row of video_playlists (show TRUE);
  the tagline and title come from the tab, never the URL; unknown key -> friendly fallback with a "Watch on
  YouTube" link to the channel; a playlist that fails to load uses its own cache, else a fallback with a link to
  that playlist on YouTube, and NEVER the whole channel. No ?list= -> today's whole-channel behaviour via the
  existing apiUrl (drop the rss2json/allorigins proxies). Cache key per list. Header guards (a missing tab
  answers with Sheet1). Works in the Google Sites sandbox; Playwright at 1400 and 390 with planted bad data.
- C-3 Docs: CLAUDE.md = danyeloz-embeds/HANDOFF.md (new tabs, Playlists.gs, videos.html), SETUP.md steps
  (paste Playlists.gs, run plSetup, approve YouTube read permission, install the daily trigger, swap the Sites
  embed-code block for Embed > By URL https://dcvizcayno.github.io/danyeloz-embeds/videos.html?list=music-videos),
  tests/README.md.

## Constraints
Widget rules (CLAUDE.md section 5); Apps Script rules (admin-app skill); voice rules; no gendered pronouns for
Daniel; public data only; nothing pushed until QA passes.

## Tier
T1 — public data, reversible, no auth/secrets/PII. Lean roles: supervisor, executor x2 (+docs), qa.
Researcher/planner skipped (design fixed above, advisor-reviewed); recorded as a deviation.
- D-1: explicit plRefresh(key) ignoring show accepted; leading-apostrophe title loss accepted (cosmetic); 500-item cap fine.
- D-2: no backup playlist map for now (fallback without link when the sheet is unreachable on a first visit is acceptable).
- G3 QA PASS_WITH_CONDITIONS (gs probe 36/36, widget 51/54 = inherited D-1 x2 + probe artefact). D-1 (non-embeddable video blocks modal next/prev, inherited from the original) is a follow-up. N-1: apps-script/QRCodeGenerator.gs and BackfillAmazonLinks.gs are not part of this run; left uncommitted for Daniel.
