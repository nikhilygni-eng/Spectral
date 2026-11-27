# Demo video: recording workflow (phone-friendly; uses no GitHub Actions minutes)

**Rules** ([official](https://kiroween.devpost.com/rules), re-checked 2026-11-27): the video must be **under three
minutes**, **public on YouTube**, show the project **running on the device it was built for**, and contain no
unlicensed third-party trademarks or music.

## Option A: keep the current video (no work needed)
[The public 102-second demo](https://www.youtube.com/watch?v=l5lT3MkGdDk) was recorded from the real app (desktop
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
