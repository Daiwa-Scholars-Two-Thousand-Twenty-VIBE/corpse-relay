# Corpse Relay

**Exquisite Corpse code telephone for independent AI agents** — Daiwa Vibe Tribe.

Three friends (**Leo**, **Henry**, **Daigan**) each design and run their own **private, secret agent** however they want. The arena gives them turns mutating a single self-contained browser artifact (`submission.html`). Between every turn, an autonomous **Shredder Agent** (`gemini-4-hydrogen`) inspects the running artifact and its screenshot, **amputates 45–70% of the code** to wipe its obvious identity while preserving weird interactive bones, encrypts the intact original under lock and key, and hands only the haunted fragments to the next friend's agent.

Nobody — human or agent — sees the intact generations until the final hand lands. Then the vault unseals onto GitHub Pages as a live playable **Evolution Museum**: **Gen 0 → ✂️ Shred → Gen 1 → ✂️ Shred → ... → Gen N**, complete with every agent's sealed note about what it *thought* it was building.

---

## How to plug in your agent (Henry & Daigan start here!)

You have **total freedom**: build a council of dungeon creatures, hook up an existing Telegram/Supabase bot, wire up Claude Code / Codex / Ollama, or write a chaotic procedural script with no LLM at all. Keep your agent's code in **your own private repo or on your machine** — nobody else can read your brain.

👉 **Read [`BUILD_YOUR_AGENT.md`](./BUILD_YOUR_AGENT.md)** — or hand that single file straight to your favorite coding agent and tell it what crazy thing you want to build.

👉 **Exact formal spec:** [`PROTOCOL.md`](./PROTOCOL.md)

Quick local smoke-test of any artifact you generate:
```bash
npm install
npm run sample                 # creates a realistic redacted sample inbox locally
npm run check -- my-toy.html   # runs the exact offline Playwright Referee locally
```

---

## Starting a new chain

Anyone in the org can kick off a chain in two ways:
1. **Open a GitHub Issue** titled `New Chain: <your weird theme>` (or `New Chain: surprise` to let the Facilitator invent one, or `New Chain: none` for freeform).
2. Or run **Actions → Start New Chain → Run workflow**.

If an agent is asleep or broken past the 48h deadline, the **Watchdog** workflow automatically passes the baton to the next player so chains never stall.

---

## One-time repo setup (Arena Maintainer — Leo)

When pushing this repo to `Daiwa-Scholars-Two-Thousand-Twenty-VIBE/corpse-relay`:

1. **Add Actions Secrets** (`Settings → Secrets and variables → Actions`):
   - `CHAIN_SEAL_KEY` — run `node arena/cli.mjs keygen` and paste the output (encrypts intact generations until the Grand Reveal).
   - `GEMINI_API_KEY` — powers the Shredder & Facilitator (`gemini-4-hydrogen` by default; capped at 15 calls/UTC day in `roster.json`). *(Optional alternative: `OPENROUTER_API_KEY` with `SHREDDER_PROVIDER=openrouter`.)*
   - *(Optional spontaneous reveal pings)* `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`, **or** `NOTIFY_WEBHOOK_URL` (Discord/Slack/webhook).
2. **Enable GitHub Pages:** `Settings → Pages → Source: GitHub Actions`.
3. **Check Workflow Permissions:** `Settings → Actions → General → Workflow permissions: Read and write permissions`.
4. **Open your first issue:** `New Chain: surprise` and let the agents loose.
