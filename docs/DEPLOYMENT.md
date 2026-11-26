# Deploying Spectral

> Claude wrote this guide (V5, 2026-11-25). The commands under **Verified** were run in the cloud sandbox. Nothing has been deployed anywhere. No paid service has been bought or exposed.

## What runs where
| Piece | Needs a key? | Costs money? |
|---|---|---|
| UI (single HTML file): samples, correction, preview simulation, grading | no | no |
| `/api/simulate`: native ngspice cross-check | no | no (CPU only) |
| `/api/recognize`: photo → circuit via the vision API | **yes, server-side only** | **yes, per photo** |

## Option A: laptop, local only (recommended for the demo)
```bash
cp .env.example .env            # put SPECTRAL_VISION_API_KEY=... here; .env is git-ignored
npm install
cd prototype && bun build.mjs && cd ..
SPECTRAL_STATIC_FILE=$PWD/prototype/dist/index.html npm run server   # binds 127.0.0.1:8787
```
Open http://127.0.0.1:8787. With no key, everything except live recognition still works.

## Option B: Docker on one host
```bash
cp .env.example .env            # key + SPECTRAL_ACCESS_PASSCODE (8+ chars) + SPECTRAL_SESSION_SECRET
docker compose -f deploy/docker-compose.yml up --build
```
- The container listens on 0.0.0.0 inside, but compose publishes it on **127.0.0.1:8787** only.
- If a vision key is set and there's no passcode, the server **refuses to start** (exit 2).
- The container runs as a non-root user with a read-only filesystem, all capabilities dropped, and memory and PID limits.

## Option C: public demo (needs the owner's approval first)
Use this only with the owner's explicit OK. It exposes a paid endpoint, even though a passcode protects it.
1. Use a host with TLS in front, e.g. `deploy/Caddyfile.example`.
2. Set `SPECTRAL_ACCESS_PASSCODE` (long and random), `SPECTRAL_SESSION_SECRET` (32+ random bytes), `SPECTRAL_COOKIE_SECURE=1` and `SPECTRAL_TRUST_PROXY=1`.
3. Keep `SPECTRAL_DAILY_CAP` low (e.g. 50) and set a monthly spend limit in the Anthropic console as a hard backstop.
4. Share the passcode only with judges.

## Option D: phone on the same Wi-Fi (no cloud, no purchase)
For testing Android uploads outside Claude's embedded preview.
1. On the laptop: `HOST=0.0.0.0 NODE_ENV=production SPECTRAL_ACCESS_PASSCODE=<12+ chars> SPECTRAL_SESSION_SECRET=<32+ chars> npm run server` (add `SPECTRAL_VISION_API_KEY` only for live reads).
2. On the phone, in Chrome: `http://<laptop LAN IP>:8787`. Plain HTTP on a LAN, so leave `SPECTRAL_COOKIE_SECURE` unset here.
3. Stop the server afterwards. Anyone on that Wi-Fi who knows the passcode can spend.

## Option E: cloud host, prepared but not deployed (owner approval required)
Two configurations are ready; neither has been deployed and nothing was bought.
- **Render:** `deploy/render.yaml` (Docker, free plan, one instance, `autoDeploy: false`). Secrets are `sync: false`, so they are typed into the Render dashboard and never live in the repo.
- **Google Cloud Run:** `deploy/cloudrun/service.yaml` (`maxScale: 1`, key/passcode/secret read from Secret Manager).

Both need these set on the host: `SPECTRAL_VISION_API_KEY`, `SPECTRAL_ACCESS_PASSCODE` (12+), `SPECTRAL_SESSION_SECRET` (32+), `SPECTRAL_DAILY_CAP`, `SPECTRAL_DAILY_BUDGET_USD` with both `SPECTRAL_PRICE_*_PER_MTOK` values copied from the provider's pricing page, `SPECTRAL_COOKIE_SECURE=1`, `SPECTRAL_TRUST_PROXY=1`. In production the server refuses to start (exit 2) on a short passcode/secret, a budget without prices, or out-of-range limits.

Rules that follow from the design:
- **Exactly one instance.** The daily call count and USD budget are in memory; two instances would each allow the full limit.
- **Set a spend limit in the provider console too.** A restart (for example a free-tier spin-down) resets the in-memory day, so the console limit is the hard backstop.
- **Standalone fallback link:** rebuild the UI with `SPECTRAL_STANDALONE_URL=https://<deployed host>/ npm run build` so the "Open in your browser" notice points at the deployment instead of the Claude artifact.
- The server shuts down cleanly on SIGTERM (in-flight requests finish, then exit 0; forced after 10 s).

## Limits enforced by the server (tested in `recognition/test/*`)
| Limit | Default | Env |
|---|---|---|
| Upload size | 12 MB; 40 MP; magic-byte type check | n/a |
| Recognition rate per client | token bucket | n/a |
| Recognition concurrency | 3 | n/a |
| Paid calls per day | 300 | `SPECTRAL_DAILY_CAP` |
| USD per day (reserve worst case, settle on actual usage; failures charged) | off; warned in production | `SPECTRAL_DAILY_BUDGET_USD` + `SPECTRAL_PRICE_INPUT_PER_MTOK` / `_OUTPUT_PER_MTOK` |
| Output tokens per read | 4096 | `SPECTRAL_MAX_OUTPUT_TOKENS` |
| Passcode attempts | 5, then 1 per 3 min | n/a |
| Session | 12 h, HttpOnly, SameSite=Strict, Path=/api, Secure behind HTTPS | `SPECTRAL_COOKIE_SECURE` |
| Simulation | 200 parts, 200 k points, 200 kB body, 2 concurrent, 8 s timeout, 4 MB output | n/a |

## Verified (cloud sandbox, 2026-11-25)
- The server with `HOST=0.0.0.0` and no key: `/api/health` reports `ngspice 26`, `/api/simulate` returns `agrees: true` on a divider, and `/` serves the UI. These are the same commands as the CI smoke test.
- With a key on 0.0.0.0 and no passcode, the server exits with code 2 and the refusal message. With a passcode, it starts.
- Browser flow against the real server, with a fake vision API: passcode unlock, cookie flags, no spend while locked, and the ngspice cross-check (`prototype/e2e-v5.mts`, 23/23).

## Verified in GitHub Actions (run 45676442804, commit ec6d957, all 4 jobs green)
- **`docker build`** of `deploy/Dockerfile`, then a smoke test of the container: `/api/health` reports `ngspice 39` (Debian bookworm), `/api/simulate` agrees, `/` serves the UI, and the container refuses a key without a passcode (exit 2).
- **Native SPICE on ngspice 42** (Ubuntu 24.04) with `REQUIRE_NGSPICE=1`: sim 18/18, no skips.
- **`npm audit --audit-level=high`**: 0 vulnerabilities. **gitleaks** (full history): no leaks.

## Not verified
- The container was not built in the authoring sandbox, which has no Docker daemon. Only CI has built it.
- `docker compose` with the hardening options (read-only filesystem, tmpfs, dropped capabilities) has not been run anywhere yet; CI uses plain `docker run`.
- **Live recognition with a real key**: not run.
- Any public deployment: none made, which is intended (owner approval required).
