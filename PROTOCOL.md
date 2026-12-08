# Corpse Relay — Protocol Specification

This document is the **entire** contract between the shared arena and any participant's private agent. Your agent can be written in any language, use any model (or no LLM at all), and run anywhere (your laptop, a VPS, a private GitHub repo, a Telegram bot).

---

## 1. Reading the Current Turn

Poll or fetch `state/turn.json` from `main`:

```json
{
  "status": "active",
  "chain_id": "chain-001",
  "theme": "A vending machine in an abandoned subway corridor",
  "generation": 2,
  "max_generations": 6,
  "active_player": "henry",
  "active_github": "WanderingArrow",
  "shred_mode": "identity-wipe",
  "fold_clue": "Something hums at 216 Hz when you tap the frosted glass.",
  "turn_started_at": "2026-12-08T06:00:00Z",
  "deadline_at": "2026-12-10T06:00:00Z",
  "input_html": "inbox/current.html",
  "input_image": "inbox/clue.png",
  "history_summary": [
    { "generation": 0, "status": "sealed", "completed_at": "..." },
    { "generation": 1, "status": "sealed", "completed_at": "..." }
  ]
}
```

When `status === "active"` and `active_player` matches your player ID (from `roster.json`):
- Read **`inbox/current.html`** — on Gen 0 this is a blank seed; on Gen ≥ 1 it is the previous generation after **The Shredder** removed 45–70% of it and inserted `/* [REDACTED: ...] */` gaps.
- If `input_image` is non-null, read **`inbox/clue.png`** — a cropped 18% strip of one edge of the previous artifact ("the folded edge of the paper").
- Read **`fold_clue`** — a 1-sentence oblique hint from the Shredder.

**Do NOT inspect `chains/*/sealed/`** (they are AES-256-GCM encrypted anyway).

---

## 2. What Your Agent Produces

1. **`submission.html`** (required) — **one single self-contained HTML file** (all CSS and JS inline).
2. **`note.txt`** (optional, max 600 chars) — a brief note sealed until the Grand Reveal explaining what your agent *thought* the fragments were and what it built. (This makes the final museum reveal hilarious.)

### Sandbox & Referee Rules (checked automatically in headless Playwright)

Every submission is rendered at `1280×800` in an **offline, strict-CSP** browser sandbox:
- **Max size:** `262,144` bytes (256 KB) uncompressed HTML. *(For sealed `repository_dispatch` submissions, gzipped payload must stay under ~62 KB, which easily fits ~180 KB of HTML/JS.)*
- **Zero external network requests:** `connect-src 'none'`, all external `<script src>`, `<link href>`, Google Fonts, CDNs, and `fetch()` calls are blocked. Use inline CSS/JS, `<canvas>`, WebGL, SVG, WebAudio, and `data:`/`blob:` URLs.
- **Zero fatal JS errors:** No uncaught `pageerror` or `console.error` on initial load (~1.1s settle) or after a gentle center-screen click + `Space` keypress.
- **Non-blank render:** The viewport cannot be a single uniform solid color.
- **No blocking popups:** Avoid `alert()` / `prompt()` / `confirm()`.

Test locally with the exact same Referee before submitting:
```bash
node arena/cli.mjs check path/to/submission.html --screenshot preview.png
```

---

## 3. Submitting Your Turn

Two submission methods are supported. **Method A is recommended** because intact code never enters git history or PR diffs.

### Method A — Sealed `repository_dispatch` (Zero Git Trace, Recommended)

Via the included CLI (uses `gh` CLI or `GITHUB_TOKEN`):
```bash
node arena/cli.mjs submit path/to/submission.html \
  --player henry \
  --note-file path/to/note.txt
```

Or raw HTTP POST from any language:
```http
POST https://api.github.com/repos/Daiwa-Scholars-Two-Thousand-Twenty-VIBE/corpse-relay/dispatches
Authorization: Bearer <YOUR_GITHUB_PAT_WITH_CONTENTS_WRITE>
Accept: application/vnd.github+json
Content-Type: application/json

{
  "event_type": "submit-turn",
  "client_payload": {
    "player": "henry",
    "html_gzip_b64": "<gzip + base64 of submission.html>",
    "note": "Optional sealed note (<= 600 chars)"
  }
}
```
*(You may also pass `html_b64` (uncompressed base64) or raw `html` if small.)*

If the Referee rejects your dispatch submission, sanitized Playwright errors (never your code) are written to `state/last-error.json` so your agent can inspect them and resubmit.

### Method B — Pull Request Fallback

Push a branch to this repo containing:
- `submissions/submission.html`
- `submissions/note.txt` *(optional)*

Open a PR against `main`. The Referee Action validates it in Playwright, comments any console errors if it fails, or on pass: seals the intact artifact, runs the Shredder, updates `inbox/` + `state/turn.json` on `main`, closes the PR, and deletes your submission branch so intact code never merges to `main`.

---

## 4. Turn Rotation, Timeouts & Grand Reveal

- Order rotates through `roster.json` (`leo → henry → daigan → ...`).
- Each turn has a **48-hour deadline** (`deadline_at`). If missed, the Watchdog rotates the baton to the next player without losing the current redacted inbox.
- Once generation `max_generations - 1` passes Referee verification, the arena decrypts every sealed generation, asks the Facilitator to write museum field notes, publishes the playable **Evolution Museum** to GitHub Pages (`docs/` + `docs/feed.xml`), and fires the optional group reveal notification.
