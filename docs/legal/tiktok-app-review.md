# TikTok app review: what to submit

## 1. "Explain how each product and scope works" (894 of 1000 characters)

Paste this as is:

```
Danyel OZ Studio is my private web tool (Google Apps Script) for posting my own music Shorts to my own TikTok account. Only I use it.

Login Kit, user.info.basic: I click Connect TikTok, sign in on TikTok's page and allow access. The posting screen then shows my display name and username, so I can see which account a video goes to.

Content Posting API, Direct Post, video.publish: for each video I write the caption, choose who can see it (options from creator_info, no default), turn comments, Duet and Stitch on or off, and disclose commercial content (Your brand or Branded content). The Music Usage Confirmation is shown. Nothing posts until I click Approve. The video then posts at its scheduled time, or right away with Post now. The app uploads the file (FILE_UPLOAD), checks the result with the status endpoint and shows the link to the post.

No other users' data is read or stored.
```

Before submitting, check that the app has **only** these: products **Login Kit** and **Content Posting API** (Direct Post on), scopes **user.info.basic** and **video.publish**. Remove anything else (for example `video.upload` or Display API), or TikTok delays the review.

## 2. Before recording: switch the app to the sandbox

TikTok requires a sandbox demo for an app that hasn't been approved before.

1. Developer portal > your app > **Sandbox** > create a sandbox. Add the same products and scopes.
2. Sandbox > **Target users**: add the Danyel OZ TikTok account.
3. Copy the **sandbox** Client key and Client secret into Apps Script > Project Settings > Script Properties (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`). Keep the real ones somewhere safe to put back after the review.
4. Add the web app's `/exec` address as the sandbox Redirect URI.
5. Set the TikTok account to **private** for the recording (sandbox posts only go to a private account, seen by you alone). Set it back afterwards.
6. In the admin app, open a Short's TikTok tab, click **Disconnect TikTok** if it was connected before, so the recording starts from the sign-in.

## 3. The demo video (one take, about 2 to 3 minutes, mp4 or mov, under 50 MB)

Record the browser window with the address bar visible. Go slowly and pause a second on each screen.

1. **Start**: open the admin app (address bar showing the web app address). Open **Shorts**, pick a Short with a short 9:16 video, open its **TikTok** tab.
2. **Login Kit**: click **Connect TikTok**. TikTok's sign-in page opens: sign in and click **Authorize** (the scopes are listed on that page; let them show). The "TikTok is connected" page appears. Go back and reload.
3. **user.info.basic**: show "Posting as Danyel OZ (@…)" on the TikTok tab.
4. **Caption**: show the caption and hashtags in the editor (edit a word, click **Save changes**).
5. **Posting choices**: open "Who can see this video" and show that it starts on "Choose…" with the options from TikTok. Pick **Only me**. Show Comments, Duet and Stitch (off at first), tick one. Tick "This video promotes a brand, product or service", show Your brand and Branded content and how "Only me" becomes unavailable with Branded content, then untick it again. Point at the Music Usage Confirmation line.
6. **Approve**: click **Approve for TikTok**. Show the "Approved" message.
7. **Direct Post (video.publish)**: click **Post now** and confirm. Show "Sent. TikTok is processing it". After a minute click **Check status** until it says **Posted on TikTok**.
8. **Result**: click **Open it** (or open the TikTok app) and show the video on the profile with the caption and the privacy you chose.
9. **Scheduling** (optional, a few seconds): show the **Auto-post** tick box and say approved Shorts post at their scheduled time.

## 4. One thing to check: the website address

TikTok's form says the domain in the video should match the **website URL** on your app's basic info. The admin app runs at `script.google.com`, not `danyeloz.info`. If the basic info says `https://www.danyeloz.info`, add a line to the explanation box if there is room, or to the notes field if the form has one:

> The posting tool is a private Google Apps Script web app at script.google.com, linked to danyeloz.info. The Terms and Privacy Policy on danyeloz.info describe it.

If TikTok sends it back over the domain, the fix is a hidden page on danyeloz.info that shows the admin app inside it, so the address bar reads danyeloz.info. That's a small job; ask Claude.

## 5. After approval

Put the real (production) Client key and secret back in Script Properties, connect TikTok again, set the account back to public, and tick Auto-post.

## 6. Resubmission after the first rejection (Nov 28, 2026)

TikTok's notes: "Scopes mismatch", the video didn't show the complete end-to-end flow, and it didn't clearly show how each product and scope works. The app itself already meets TikTok's posting screen rules, so nothing in the code changes. Fix the portal and redo the video.

### Step 1: fix the scopes mismatch (portal, 2 minutes)

TikTok's rule: every product and scope selected on the app must be shown in the video, and anything unused must be removed. The app only ever asks for `user.info.basic` and `video.publish` (TikTok.gs, `TT_SCOPES`).

1. Developer portal > your app > **Products**. Keep only **Login Kit** and **Content Posting API**. Remove anything else (Display API, Share Kit, Data Portability, Webhooks if not used).
2. Under Content Posting API, check **Direct Post** is on.
3. **Scopes**: keep only `user.info.basic` and `video.publish`. Remove `video.upload`, `video.list`, `user.info.profile`, `user.info.stats` or anything else that shows up.
4. Do the same in the **Sandbox** (its products and scopes must match).
5. Take a screenshot of the scopes list for your own record.

### Step 2: record two short videos instead of one

TikTok allows up to 5 videos (50 MB each). Two clear videos, one per product, make it obvious to the reviewer. Use the **sandbox** (section 2 above): TikTok requires it for an app that hasn't been approved before.

Before recording, in any video editor (even the Windows Photos app or CapCut), plan to add a text caption at the top of the screen for each step. Use exactly the captions below. They are what the reviewer looks for.

**Video 1: Login Kit (about 1 minute)**

| Caption on screen | What you do |
|---|---|
| Danyel OZ Studio: private web tool to post my own videos to my TikTok | Show the admin app with the address bar visible. Open Shorts, pick a Short, open the TikTok tab. Show it says "not connected". |
| Login Kit: Connect TikTok | Click **Connect TikTok**. |
| Scope user.info.basic: TikTok asks for permission | On TikTok's page, sign in with the sandbox target account. Hold still 3 seconds on the screen listing the permissions. Click **Authorize**. |
| Connected | Show the "TikTok is connected" page, go back, reload. |
| user.info.basic in use: the app shows which account it posts to | Point (mouse circle) at "Posting as Danyel OZ (@…)". |

**Video 2: Content Posting API, Direct Post, video.publish (2 to 3 minutes)**

| Caption on screen | What you do |
|---|---|
| Content Posting API (Direct Post), scope video.publish | Same TikTok tab, still connected. |
| Creator info from TikTok | Point at "Posting as …" again (it's loaded fresh from creator_info). |
| Preview of the video that will be posted | Play the video in the phone preview for a few seconds. |
| Editable caption and hashtags | Change one word in the caption, click **Save changes**. |
| Who can see it: no default, options from TikTok | Open the dropdown, show it starts on "Choose…", pick **Only me** (sandbox can only post private). |
| Comments, Duet, Stitch: off by default | Show all three unticked, tick Comments. |
| Commercial content disclosure | Turn on "This video promotes a brand…", show **Your brand** ("Promotional content") and **Branded content** ("Paid partnership"). Show that Branded content can't be used with Only me. Turn the toggle off again. |
| Music Usage Confirmation | Point at the "By posting, you agree to TikTok's Music Usage Confirmation" line. |
| My consent: nothing posts until I approve | Click **Approve for TikTok**, show "Approved". |
| Post | Click **Post now** and confirm. Show "Sent. TikTok is processing it; this can take a few minutes." |
| Status check (publish status endpoint) | Click **Check status** until it says **Posted on TikTok**. Cut out the waiting if it's long. |
| End result: the video on my TikTok profile | Click **Open it**, or open TikTok on the phone and film the screen. Show the post with the caption and "Only me". |

Tips: go slowly, keep the mouse still on each item, no music over the recording, and don't show any keys or secrets (don't open Script Properties on camera).

### Step 3: the domain

TikTok checks that the website in the video matches the **Website URL** in your app's basic info. The video shows `script.google.com`. In the app's basic info, if the Website URL is `https://www.danyeloz.info`, keep it and replace the first paragraph of the section 1 explanation with this one (the whole text stays under 1000 characters):

> Danyel OZ Studio is my private Google Apps Script web app (script.google.com) for danyeloz.info. Only I use it, to post my own music Shorts to my own TikTok account. Terms and Privacy are on danyeloz.info.

If TikTok rejects again over the domain, the fix is a hidden page on danyeloz.info that frames the admin app. Ask Claude.

### Step 4: the "reason for this submission" box (120 characters max)

```
Fixed: only Login Kit + Content Posting API, scopes user.info.basic + video.publish. New sandbox videos show full flow.
```

(119 characters.)
