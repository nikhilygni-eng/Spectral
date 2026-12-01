# Demo video: recording workflow (phone-friendly; uses no GitHub Actions minutes)

**Rules** ([official](https://kiroween.devpost.com/rules), re-checked 2026-11-27): the video must be **under three
minutes**, **public on YouTube**, show the project **running on the device it was built for**, and contain no
unlicensed third-party trademarks or music.

## Does the current 102-second video still represent the release? (assessed 2026-11-27)
**Yes, for everything it claims. It is not misleading, but it predates five visible changes.**

It was recorded on 2026-11-26 from commit `32e706b`, with the Spectral server and native ngspice 42. Its 13
captions were verified by OCR against the app values in the same frames.

**The flow and numbers still hold.** The current release reproduces the same steps and values:
- R4 is flagged at 58% ("1k or 10k").
- 10 kΩ balances the bridge at 6.67 V.
- With R2 at 1 kΩ, a = 5.19 V and b = 5.38 V.
- 6.67 V is rejected and 5.19 V accepted; engines agree.

The 33-check demo rehearsal asserts all of these on every CI run and still passes. The live URL passes the same
hosted judge check, 13/13.

**What the video does not show:**
1. The landing page's "Judging? Open the Wheatstone bridge sample" link, and the "Try this" steps.
2. The new mode line ("Server mode … native ngspice 44.2").
3. The live deployment shows **ngspice 44.2**; the video shows 42.
4. The probe pills for nodes a and b sit lower on the bridge, so they no longer cover R2 on phones.
5. Its last caption reads "preview solver only; not cross-checked". On the live server the grade now reads
   "Cross-checked: ngspice 44.2 agrees". The video understates the release.

**It also doesn't show** a phone, the hosted URL or Kiro. None of them existed in final form when it was recorded.

**Recommendation:** it is acceptable to submit as is, for a desktop-browser entry. Re-record with Option B (phone,
live URL) if you want the Kiro session or the hosted URL in it. Either way, keep the video description's "ngspice 42"
wording, because it is true of that recording.

## Option A: keep the current video (no work needed)
[The final demo video](https://youtu.be/d84BVUamKy4) supersedes [the earlier public 102-second demo](https://www.youtube.com/watch?v=l5lT3MkGdDk), which was recorded from the real app (desktop
browser, Spectral server, native ngspice 42), on the built-in Wheatstone sample. It already meets the rules for a
**desktop-browser** entry.

Keep it unless you want the hosted URL or Kiro on screen. **Do not** add Kiro footage to it unless the footage
comes from a real logged session.

## Option B: re-record on your phone against the hosted app (after the deploy is approved)
1. **Wake the host first.** Open the app URL and wait for the landing page; the free Render tier sleeps after
   15 minutes idle.
2. **Start recording.** On Android, pull down the quick settings, tap **Screen record**, and choose *Device
   audio and microphone*. Turn on Do Not Disturb so no notifications appear on screen.
3. **Follow [JUDGE_DEMO.md](JUDGE_DEMO.md)** (about 2:00; stop before 2:55):
   1. **Landing:** tap "Open the Wheatstone bridge sample".
   2. **R4:** tap R4, then tap **10 kΩ**. Nodes a and b both read 6.67 V.
   3. **R2:** in the Parts list, change R2 to 1k. Then a = 5.19 V and b = 5.38 V.
   4. **Check:** type 6.67 and tap Check (doesn't match). Then type 5.19 and tap Check (matches).
   5. **Cross-check:** tap **Cross-check with ngspice** and get "✓ Engines agree".
4. **Say on camera:** "built-in sample, no photo is read". Say real-photo recognition is still being benchmarked.
5. **Optional, only if real:** add a short clip of the logged Kiro session. Screen-record the Codespace terminal
   *after* sign-in, so no one-time code is ever on screen.
6. **Upload.** In the YouTube app, tap **+**, then **Upload a video**, and set visibility to **Public**. Put the
   Devpost video description (in [DEVPOST_DRAFT.md](DEVPOST_DRAFT.md)) in the description. Paste the link into
   the Devpost form.
7. **Check before submitting.** The length is under 3:00 in the YouTube app, the video plays logged out, and no
   passcode, key, email or notification appears in it.

## Option C: desktop recording from a Codespace or laptop (not CI)
`npm run demo:video` records the scripted demo with Playwright, and `prototype/demo-video-verify.mts` checks the
MP4. Run them in the Codespace (it uses the Codespaces quota, not Actions minutes) or on the laptop. The server
needs native ngspice, which the Codespace setup installs. The recorder also needs `ffmpeg`
(`sudo apt-get install -y ffmpeg`).

**Physical-phone footage counts as a physical-device result** only for what it shows. Record what you see, and
write it into `KIROWEEN_STATUS.md` as such.
