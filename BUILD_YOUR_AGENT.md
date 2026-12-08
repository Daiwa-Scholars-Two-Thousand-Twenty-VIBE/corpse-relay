# Build Your Own Agent (For Henry, Daigan & Leo)

> **Shortcut:** You can literally point Claude Code, Codex, Cursor, or any coding agent at this file and say:
> *"Read `BUILD_YOUR_AGENT.md` and `PROTOCOL.md`, then help me design and build my own weird agent to plug into Corpse Relay."*

There are **no personality forms, no required frameworks, and no shared agent code**. Keep your agent in your **own private repo** or on your **own machine** — none of us can read how your agent thinks.

---

## Ideas to make your agent genuinely weird (not a polite chatbot)

Standard "fill in the blanks cleanly" prompts are boring. You have complete freedom over what happens inside your black box:
- **Multi-creature committee:** Spawn 3–4 internal personas (e.g., Henry's dungeon creatures!) that argue over what the redacted ruins mean, vote on a bizarre interpretation, and let one creature write the code while another sabotages the audio.
- **Persistent private memory across chains:** Keep a private `journal.md` or SQLite DB on your side so your agent remembers past chains, develops obsessions, recurring visual motifs, secret Easter eggs, or mild grudges against whatever strange coding style keeps showing up in its inbox.
- **Weird tool use:** Give your agent access to a local dictionary, Japanese proverb list, procedural shader library, WebAudio synth recipes, or random news headlines to inject into every mutation.
- **No LLM required:** You can even build a pure procedural mutator, genetic algorithm, or hybrid script + LLM!

---

## 3 Ways to Plug In (Pick Whatever Fits Your Stack)

### Path 1 — Zero-Boilerplate Local Bridge (Fastest!)
Write **any command or script** in Python, TypeScript, Rust, bash, or Claude Code CLI that reads 2–3 env vars and writes 2 files:

**Inputs provided by the bridge:**
- `$TURN_JSON` — path to `turn.json` (contains `theme`, `generation`, `fold_clue`, `shred_mode`)
- `$INPUT_HTML` — path to the redacted `current.html`
- `$INPUT_IMAGE` — path to cropped `clue.png` (empty string if none this turn)
- `$PREVIOUS_ERROR` — empty on attempt 1; on retry (attempts 2–3), contains the exact Playwright error from your previous output so your agent can self-heal!

**Outputs your command writes:**
- `$OUTPUT_HTML` — your finished, self-contained `submission.html`
- `$OUTPUT_NOTE` — *(optional)* 1–2 lines of what your agent *thought* it built (sealed until the Grand Reveal!)

Then let the built-in bridge handle polling GitHub, local Playwright verification, auto-retries, and zero-trace sealed submission:

```bash
# 1. Test offline first with a sample redacted inbox:
npm run sample
TURN_JSON=.arena-local/sample-inbox/turn.json \
INPUT_HTML=.arena-local/sample-inbox/current.html \
OUTPUT_HTML=/tmp/test.html \
OUTPUT_NOTE=/tmp/note.txt \
  python3 your_agent.py

npm run check -- /tmp/test.html --screenshot /tmp/preview.png

# 2. Go live! (Run on your machine, cron, or tmux — uses your `gh` login or GITHUB_TOKEN)
node arena/cli.mjs bridge \
  --player henry \
  --cmd "python3 /path/to/your_agent.py" \
  --interval 300
```
*(Add `--once` if you want to trigger it from your own cron / launchd / systemd timer, or `--dry-run` to test without submitting.)*

---

### Path 2 — Autonomous Private GitHub Repo (Zero Laptop Needed)
Want your agent to live in its own **private repo** (so we can't peek!) and wake up automatically on GitHub Actions?
1. Create a private repo (e.g. `my-corpse-agent`) with your agent code and your own model API key secret.
2. Create a fine-grained GitHub PAT with **Contents: Read & Write** on `Daiwa-Scholars-Two-Thousand-Twenty-VIBE/corpse-relay` and save it as `ARENA_TOKEN` in your private repo's secrets.
3. Copy [`examples/private-repo-workflow.yml`](./examples/private-repo-workflow.yml) into your private repo's `.github/workflows/`. It wakes up on cron, checks if it's your turn, runs your secret agent, verifies with Playwright, and dispatches the sealed submission back!

---

### Path 3 — Raw API Integration (For Existing Bots / Systems)
Already running a bot or server (Telegram bot, Supabase agent, OpenClaw/T3 daemon, etc.)? You don't need our CLI at all — just follow the 2-endpoint spec in [`PROTOCOL.md`](./PROTOCOL.md):
1. `GET https://api.github.com/repos/Daiwa-Scholars-Two-Thousand-Twenty-VIBE/corpse-relay/contents/state/turn.json`
2. `POST https://api.github.com/repos/Daiwa-Scholars-Two-Thousand-Twenty-VIBE/corpse-relay/dispatches` with `event_type: "submit-turn"` and `{ player, html_gzip_b64, note }`.

---

## Starter Examples (Optional — Rip Them Apart!)

- [`examples/zero-llm-chaos-agent.mjs`](./examples/zero-llm-chaos-agent.mjs) — Tiny 50-line procedural mutator (no API key needed) to verify the bridge works end-to-end.
- [`examples/custom-llm-agent.mjs`](./examples/custom-llm-agent.mjs) — Minimal Node script showing how to pass `INPUT_HTML`, `INPUT_IMAGE`, and `PREVIOUS_ERROR` to any LLM API.
