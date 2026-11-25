# Production readiness review: recognition server (V4)

*By Claude, 2026-11-25. Every "Done" row is covered by a test in `recognition/test/server.test.ts` or `prototype/e2e-v4.mts` unless marked otherwise.*

## API security
| Risk | Status | How |
|---|---|---|
| API key exposed to the browser | Done | Key only in the server env; the browser calls `/api/recognize`. Tests assert the key never appears in responses, error bodies, logs or the page |
| Upstream error text leaking secrets | Done | Upstream bodies are drained, never forwarded; fixed messages per status |
| Anyone spending your credits | **Partly** | Per-client token bucket (5 burst, 1 per 12 s), global concurrency cap (3), **daily cap** (300 calls). **No user authentication.** Before a public URL, put it behind your hosting's auth, a shared demo passcode, or keep it localhost-only for the demo |
| Malicious uploads | Done | Body limit 12 MB (header and stream), magic-byte sniffing (content type not trusted), 40 MP decode limit (decompression bombs), corrupt-file handling |
| Injection via model output | Done | Ids and node names sanitised to `[A-Za-z0-9_]`; netlist emitter also refuses unsafe names; schema validation before use |
| CORS / clickjacking / sniffing | Done | CORS allowlist (none by default), `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, restrictive Permissions-Policy, `Cache-Control: no-store` |
| HTTPS | Not in scope | Terminate TLS at the host or reverse proxy; set `SPECTRAL_TRUST_PROXY=1` only then |

## Image privacy
- **Memory only.** Images are held in memory for one request; nothing is written to disk. The original buffer is released right after preprocessing.
- **Metadata stripped.** EXIF, GPS, XMP and ICC are removed before the image leaves the server (tested with a GPS-tagged JPEG).
- **What the logs hold:** request id, hashed client id, byte count, status, timings, part and doubt counts, upstream request id. No image data, no raw IP, no key (tested).
- **Disclosed in the UI.** The live provider shows that photos go to the Spectral server and to Anthropic, that location data is removed, and that Spectral doesn't store them.
- **Not claimed:** anything about the vision provider's own retention. Check your API account's data policy before inviting real students.

## Error handling (all structured `{error: {code, message, retryable, retryAfterS?}}`)
| Code | HTTP | Retryable |
|---|---|---|
| EMPTY, UNSUPPORTED_MEDIA_TYPE / UNSUPPORTED_FORMAT, TOO_LARGE / TOO_MANY_PIXELS, TOO_SMALL, DECODE_FAILED | 400 / 415 / 413 / 422 | no |
| RATE_LIMITED | 429 + Retry-After | yes |
| BUSY, UPSTREAM_RATE_LIMITED | 503 + Retry-After | yes |
| NOT_CONFIGURED, DAILY_LIMIT | 503 | no |
| UPSTREAM_AUTH, UPSTREAM_BAD_REQUEST | 502 | no |
| UPSTREAM_UNAVAILABLE, UPSTREAM_NETWORK, NO_STRUCTURED_OUTPUT, TRUNCATED, SCHEMA_INVALID | 502 | yes |
| TIMEOUT (upstream, 60 s) / UPLOAD_TIMEOUT (20 s) | 504 / 408 | yes |
| REFUSED | 502 | no |

**Bug found and fixed in this session:** after an upstream timeout, the server misread Node's `req.destroyed` (true once the body has been read) as "client disconnected" and **sent no response**, so the browser waited forever. Client disconnects are now tracked explicitly, and a regression test plus per-request test deadlines guard it.

## Resource limits
Upload 12 MB · decode 40 MP · output ≤ 2576 px JPEG · 3 concurrent vision jobs · upload timeout 20 s · vision timeout 60 s · rate-limit table capped at 10k clients · daily cap 300 calls.

## Stale responses
The browser aborts the previous recognition when a new upload starts, and ignores any result that isn't from the latest upload (identity check). A client disconnect aborts the server's upstream call (tested: the fake upstream sees the abort). The e2e test starts a slow live read, then a quick mock read, and verifies the late live result never overwrites it.

## Offline
Samples, mock providers, the parts editor, simulation and grading need no network (v3 offline test: zero requests). From a static or offline page, the live provider explains there is no server before you upload, and fails cleanly if you try.

## Open items before a public demo
1. Authentication or a passcode for `/api/recognize` (or keep the server on localhost).
2. TLS and a reverse proxy, with `SPECTRAL_TRUST_PROXY=1`.
3. A real-key smoke test: one photo, check `usage`, cost and latency, and record them in KIRO_LOG.md.
4. Check the vision provider's data-retention terms against your users (students).
