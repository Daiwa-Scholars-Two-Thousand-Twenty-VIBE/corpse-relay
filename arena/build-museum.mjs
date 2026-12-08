import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRoot, loadRoster, pagesBaseUrl, paths, readJson } from './config.mjs';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  } catch {
    return String(iso);
  }
}

const SHARED_CSS = `
:root {
  --bg: #0b0c10;
  --surface: #13151c;
  --surface-2: #1b1e29;
  --border: #2a2f40;
  --text: #eceef4;
  --muted: #939bb0;
  --accent: #f59e0b;
  --accent-2: #a855f7;
  --accent-3: #06b6d4;
  --danger: #f43f5e;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--sans);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
body {
  background-image: radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px);
  background-size: 24px 24px;
}
a { color: inherit; }
.wrap {
  max-width: 1180px;
  margin: 0 auto;
  padding: 28px 20px 80px;
}
header.top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 18px;
  margin-bottom: 28px;
}
.brand {
  font-family: var(--mono);
  font-size: 13px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--accent);
  text-decoration: none;
}
.brand span { color: var(--muted); }
.nav-links {
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: var(--muted);
}
.nav-links a { text-decoration: none; }
.nav-links a:hover { color: var(--text); }
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--muted);
}
.badge.live {
  border-color: rgba(245, 158, 11, 0.45);
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.1);
}
.pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #fbbf24;
  box-shadow: 0 0 8px #fbbf24;
  animation: pulse 1.8s infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.8); }
}
.hero {
  margin-bottom: 32px;
}
.hero h1 {
  margin: 0 0 10px;
  font-size: clamp(28px, 4.4vw, 44px);
  line-height: 1.1;
  letter-spacing: -0.02em;
}
.hero p {
  margin: 0;
  max-width: 68ch;
  color: var(--muted);
  font-size: 16px;
}
.status-card {
  background: linear-gradient(135deg, rgba(245,158,11,0.08), rgba(168,85,247,0.06));
  border: 1px solid rgba(245,158,11,0.3);
  border-radius: 14px;
  padding: 20px 22px;
  margin-bottom: 34px;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}
.status-card h2 {
  margin: 6px 0 4px;
  font-size: 20px;
}
.status-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
}
.progress-dots {
  display: flex;
  gap: 8px;
  align-items: center;
}
.dot {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--muted);
}
.dot.done {
  background: rgba(168, 85, 247, 0.22);
  border-color: rgba(168, 85, 247, 0.55);
  color: #e9d5ff;
}
.dot.now {
  background: rgba(245, 158, 11, 0.2);
  border-color: #f59e0b;
  color: #fde68a;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
  gap: 20px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  text-decoration: none;
  display: flex;
  flex-direction: column;
  transition: transform 0.15s ease, border-color 0.15s ease;
}
.card:hover {
  transform: translateY(-2px);
  border-color: #4b5573;
}
.card-thumbs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  background: var(--border);
  aspect-ratio: 16 / 9;
  position: relative;
}
.card-thumbs img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  background: #08090d;
}
.thumb-arrow {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: rgba(11,12,16,0.88);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mono);
  font-size: 13px;
  color: var(--accent);
}
.card-body {
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
}
.card-body h3 {
  margin: 0;
  font-size: 18px;
  line-height: 1.25;
}
.card-body p {
  margin: 0;
  font-size: 13.5px;
  color: var(--muted);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.card-foot {
  margin-top: auto;
  padding-top: 10px;
  display: flex;
  justify-content: space-between;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--muted);
}
.empty {
  background: var(--surface);
  border: 1px dashed var(--border);
  border-radius: 14px;
  padding: 42px 24px;
  text-align: center;
  color: var(--muted);
}

/* Exhibit page */
.essay-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 3px solid var(--accent);
  border-radius: 12px;
  padding: 18px 20px;
  margin-bottom: 24px;
}
.essay-box .kicker {
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--accent);
  margin-bottom: 6px;
}
.essay-box p {
  margin: 0;
  font-size: 15.5px;
  color: var(--text);
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}
.tabs {
  display: flex;
  gap: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  padding: 4px;
  border-radius: 10px;
}
.tab-btn {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-family: var(--mono);
  font-size: 12px;
  padding: 7px 12px;
  border-radius: 7px;
  cursor: pointer;
}
.tab-btn.active {
  background: var(--surface-2);
  color: var(--text);
}
.filmstrip {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 4px 2px 14px;
  margin-bottom: 18px;
}
.step-chip {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 11px;
  padding: 8px 12px;
  cursor: pointer;
  color: var(--text);
  text-align: left;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.step-chip:hover { border-color: #525d7d; }
.step-chip.active {
  border-color: var(--accent);
  background: rgba(245, 158, 11, 0.1);
}
.step-chip.shred {
  border-style: dashed;
  background: rgba(244, 63, 94, 0.06);
}
.step-chip.shred.active {
  border-color: var(--danger);
  background: rgba(244, 63, 94, 0.14);
}
.step-chip img {
  width: 52px;
  height: 34px;
  object-fit: cover;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: #050608;
}
.step-label {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--muted);
}
.step-title {
  font-size: 13px;
  font-weight: 600;
}
.stage-shell {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  margin-bottom: 20px;
}
.stage-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-2);
}
.player-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 600;
}
.player-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
.stage-actions {
  display: flex;
  gap: 8px;
}
.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--mono);
  font-size: 11.5px;
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
  cursor: pointer;
}
.btn:hover { border-color: #5b6687; }
.stage-frame {
  width: 100%;
  height: 580px;
  border: 0;
  display: block;
  background: #06070a;
}
.notes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
  padding: 16px;
  border-top: 1px solid var(--border);
}
.note-box {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 13px 15px;
}
.note-box .kicker {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
  margin-bottom: 6px;
}
.note-box p {
  margin: 0;
  font-size: 14px;
}
.code-view {
  margin: 0;
  padding: 18px;
  max-height: 580px;
  overflow: auto;
  font-family: var(--mono);
  font-size: 12.5px;
  line-height: 1.5;
  background: #08090d;
  color: #d6dcf0;
  white-space: pre-wrap;
  word-break: break-word;
}
.clue-strip-wrap {
  padding: 16px;
  border-bottom: 1px solid var(--border);
  background: #08090d;
}
.clue-strip-wrap img {
  max-width: 100%;
  max-height: 180px;
  border-radius: 8px;
  border: 1px dashed rgba(244,63,94,0.6);
  display: block;
}
.compare-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
@media (max-width: 860px) {
  .compare-grid { grid-template-columns: 1fr; }
  .stage-frame { height: 420px; }
}
`;

function injectSandboxCsp(html) {
  const meta =
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; worker-src blob:; frame-src 'none';">`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}\n  ${meta}`);
  }
  return `<!doctype html><html><head>${meta}</head><body>${html}</body></html>`;
}

function buildChainExhibit(revealed, roster, outChainDir) {
  const artifactsDir = path.join(outChainDir, 'artifacts');
  const imgDir = path.join(outChainDir, 'img');
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.mkdirSync(imgDir, { recursive: true });

  const steps = [];
  for (const g of revealed.generations) {
    const pad = String(g.generation).padStart(2, '0');
    const artifactRel = `artifacts/gen-${pad}.html`;
    fs.writeFileSync(path.join(outChainDir, artifactRel), injectSandboxCsp(g.html), 'utf8');

    let thumbRel = null;
    if (g.screenshot_b64) {
      thumbRel = `img/gen-${pad}.png`;
      fs.writeFileSync(path.join(outChainDir, thumbRel), Buffer.from(g.screenshot_b64, 'base64'));
    }

    let clueRel = null;
    if (g.clue_b64) {
      clueRel = `img/clue-${pad}.png`;
      fs.writeFileSync(path.join(outChainDir, clueRel), Buffer.from(g.clue_b64, 'base64'));
    }

    steps.push({
      kind: 'gen',
      id: `gen-${pad}`,
      generation: g.generation,
      player: g.player,
      player_name: g.player_name || g.player,
      player_github: g.player_github || '',
      player_color: g.player_color || '#f59e0b',
      submitted_at: g.submitted_at,
      note: g.note || '(no secret note left)',
      artifact: artifactRel,
      thumb: thumbRel,
      html: g.html,
      received_fold_clue: g.received_fold_clue || null,
      received_shred_mode: g.received_shred_mode || null,
    });

    if (g.redacted_output_html) {
      steps.push({
        kind: 'shred',
        id: `shred-${pad}`,
        from_gen: g.generation,
        to_gen: g.generation + 1,
        shred_mode: g.shred_mode || 'redacted',
        shredder_model: g.shredder_model || 'shredder',
        shredder_note: g.shredder_note || '(no shredder commentary)',
        fold_clue: g.fold_clue_emitted || null,
        redaction_ratio: g.redaction_stats?.redactionRatio ?? null,
        redacted_html: g.redacted_output_html,
        clue_img: clueRel,
      });
    }
  }

  const firstGen = steps.find((s) => s.kind === 'gen');
  const lastGen = [...steps].reverse().find((s) => s.kind === 'gen');
  const dataJson = JSON.stringify({
    chain_id: revealed.chain_id,
    museum_title: revealed.museum_title,
    theme: revealed.theme,
    steps,
    firstGen,
    lastGen,
  }).replace(/<\//g, '<\\/');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(revealed.museum_title)} — Corpse Relay Museum</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <a class="brand" href="../../index.html">CORPSE RELAY <span>/ EVOLUTION MUSEUM</span></a>
      <nav class="nav-links">
        <a href="../../index.html">All Exhibits</a>
        <a href="../../feed.xml">RSS</a>
        <a href="https://github.com/${esc(roster.org)}/${esc(roster.repo)}">GitHub</a>
      </nav>
    </header>

    <section class="hero">
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <span class="badge">${esc(revealed.chain_id)}</span>
        <span class="badge">${revealed.generations.length} generations</span>
        ${revealed.theme ? `<span class="badge">theme: ${esc(revealed.theme)}</span>` : '<span class="badge">freeform</span>'}
      </div>
      <h1>${esc(revealed.museum_title)}</h1>
      <p style="font-family:var(--mono);font-size:12px;">Unsealed ${esc(fmtDate(revealed.revealed_at))}</p>
    </section>

    <section class="essay-box">
      <div class="kicker">Facilitator Field Notes</div>
      <p>${esc(revealed.curator_essay)}</p>
    </section>

    <div class="toolbar">
      <div class="tabs">
        <button class="tab-btn active" id="mode-timeline" type="button">Timeline Walkthrough</button>
        <button class="tab-btn" id="mode-compare" type="button">Gen 0 vs Final (Live)</button>
      </div>
      <div id="step-counter" class="status-meta"></div>
    </div>

    <div id="timeline-view">
      <div class="filmstrip" id="filmstrip"></div>
      <div class="stage-shell" id="stage"></div>
    </div>

    <div id="compare-view" style="display:none;">
      <div class="compare-grid" id="compare-grid"></div>
    </div>
  </div>

  <script>
    const DATA = ${dataJson};
    let currentIdx = 0;
    let showSource = false;

    const filmstrip = document.getElementById('filmstrip');
    const stage = document.getElementById('stage');
    const counter = document.getElementById('step-counter');
    const timelineView = document.getElementById('timeline-view');
    const compareView = document.getElementById('compare-view');
    const compareGrid = document.getElementById('compare-grid');
    const btnTimeline = document.getElementById('mode-timeline');
    const btnCompare = document.getElementById('mode-compare');

    function hEsc(s) {
      return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function renderFilmstrip() {
      filmstrip.innerHTML = DATA.steps.map((s, idx) => {
        const active = idx === currentIdx ? 'active' : '';
        if (s.kind === 'gen') {
          return '<button class="step-chip ' + active + '" data-idx="' + idx + '">'
            + (s.thumb ? '<img src="' + hEsc(s.thumb) + '" alt="Gen ' + s.generation + '" />' : '')
            + '<div><div class="step-label">GEN ' + s.generation + '</div>'
            + '<div class="step-title" style="color:' + hEsc(s.player_color) + '">' + hEsc(s.player_name) + '</div></div></button>';
        }
        const pct = s.redaction_ratio != null ? Math.round(s.redaction_ratio * 100) + '% cut' : 'shredded';
        return '<button class="step-chip shred ' + active + '" data-idx="' + idx + '">'
          + '<div><div class="step-label">✂️ SHRED ' + s.from_gen + '→' + s.to_gen + '</div>'
          + '<div class="step-title">' + hEsc(s.shred_mode) + ' · ' + pct + '</div></div></button>';
      }).join('');

      filmstrip.querySelectorAll('.step-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          currentIdx = Number(btn.dataset.idx);
          showSource = false;
          render();
        });
      });
    }

    function renderStage() {
      const s = DATA.steps[currentIdx];
      counter.textContent = 'Step ' + (currentIdx + 1) + ' of ' + DATA.steps.length + ' · Use ← / → keys';

      if (s.kind === 'gen') {
        const prevBtn = '<button class="btn" id="prev-step" ' + (currentIdx === 0 ? 'disabled' : '') + '>← Prev</button>';
        const nextBtn = '<button class="btn" id="next-step" ' + (currentIdx === DATA.steps.length - 1 ? 'disabled' : '') + '>Next →</button>';
        const srcBtn = '<button class="btn" id="toggle-src">' + (showSource ? 'Play Live' : 'View Source') + '</button>';
        const openBtn = '<a class="btn" href="' + hEsc(s.artifact) + '" target="_blank" rel="noopener">Fullscreen ↗</a>';

        const mainBody = showSource
          ? '<pre class="code-view">' + hEsc(s.html) + '</pre>'
          : '<iframe class="stage-frame" sandbox="allow-scripts" src="' + hEsc(s.artifact) + '"></iframe>';

        stage.innerHTML =
          '<div class="stage-head">'
          + '<div class="player-pill"><span class="player-dot" style="background:' + hEsc(s.player_color) + '"></span>'
          + 'GEN ' + s.generation + ' · ' + hEsc(s.player_name) + ' (@' + hEsc(s.player_github) + ')</div>'
          + '<div class="stage-actions">' + prevBtn + nextBtn + srcBtn + openBtn + '</div>'
          + '</div>'
          + mainBody
          + '<div class="notes-grid">'
          + '<div class="note-box"><div class="kicker">Agent\\'s Sealed Note (what it thought it built)</div><p>' + hEsc(s.note) + '</p></div>'
          + (s.received_fold_clue
              ? '<div class="note-box"><div class="kicker">Fold Clue It Received (' + hEsc(s.received_shred_mode || 'shred') + ')</div><p>' + hEsc(s.received_fold_clue) + '</p></div>'
              : '<div class="note-box"><div class="kicker">Origin</div><p>Generation 0 — started from a blank seed.</p></div>')
          + '</div>';

        const toggle = document.getElementById('toggle-src');
        if (toggle) toggle.addEventListener('click', () => { showSource = !showSource; renderStage(); });
      } else {
        const pct = s.redaction_ratio != null ? Math.round(s.redaction_ratio * 100) + '%' : '?';
        const prevBtn = '<button class="btn" id="prev-step" ' + (currentIdx === 0 ? 'disabled' : '') + '>← Prev</button>';
        const nextBtn = '<button class="btn" id="next-step" ' + (currentIdx === DATA.steps.length - 1 ? 'disabled' : '') + '>Next →</button>';

        stage.innerHTML =
          '<div class="stage-head">'
          + '<div class="player-pill"><span class="player-dot" style="background:var(--danger)"></span>'
          + '✂️ THE SHREDDER (Gen ' + s.from_gen + ' → Gen ' + s.to_gen + ') · mode: ' + hEsc(s.shred_mode) + ' · ' + pct + ' cut</div>'
          + '<div class="stage-actions">' + prevBtn + nextBtn + '</div>'
          + '</div>'
          + '<div class="notes-grid" style="border-top:0;border-bottom:1px solid var(--border);">'
          + '<div class="note-box"><div class="kicker">Shredder\\'s Sealed Note (' + hEsc(s.shredder_model) + ')</div><p>' + hEsc(s.shredder_note) + '</p></div>'
          + '<div class="note-box"><div class="kicker">Cryptic Fold Clue Passed Forward</div><p>' + hEsc(s.fold_clue || '(none)') + '</p></div>'
          + '</div>'
          + (s.clue_img
              ? '<div class="clue-strip-wrap"><div class="kicker" style="font-family:var(--mono);font-size:11px;color:var(--muted);margin-bottom:8px;">FOLDED PAPER EDGE STRIP</div><img src="' + hEsc(s.clue_img) + '" alt="Folded edge strip" /></div>'
              : '')
          + '<pre class="code-view">' + hEsc(s.redacted_html) + '</pre>';
      }

      const prevEl = document.getElementById('prev-step');
      const nextEl = document.getElementById('next-step');
      if (prevEl) prevEl.addEventListener('click', () => { if (currentIdx > 0) { currentIdx--; showSource = false; render(); } });
      if (nextEl) nextEl.addEventListener('click', () => { if (currentIdx < DATA.steps.length - 1) { currentIdx++; showSource = false; render(); } });
    }

    function renderCompare() {
      const pair = [DATA.firstGen, DATA.lastGen].filter(Boolean);
      compareGrid.innerHTML = pair.map((g, i) =>
        '<div class="stage-shell">'
        + '<div class="stage-head">'
        + '<div class="player-pill"><span class="player-dot" style="background:' + hEsc(g.player_color) + '"></span>'
        + (i === 0 ? 'ORIGIN · GEN ' : 'FINAL MUTATION · GEN ') + g.generation + ' (' + hEsc(g.player_name) + ')</div>'
        + '<a class="btn" href="' + hEsc(g.artifact) + '" target="_blank" rel="noopener">Open ↗</a>'
        + '</div>'
        + '<iframe class="stage-frame" sandbox="allow-scripts" src="' + hEsc(g.artifact) + '"></iframe>'
        + '<div class="notes-grid"><div class="note-box"><div class="kicker">Agent\\'s Sealed Note</div><p>' + hEsc(g.note) + '</p></div></div>'
        + '</div>'
      ).join('');
    }

    function render() {
      renderFilmstrip();
      renderStage();
    }

    btnTimeline.addEventListener('click', () => {
      btnTimeline.classList.add('active');
      btnCompare.classList.remove('active');
      timelineView.style.display = '';
      compareView.style.display = 'none';
    });

    btnCompare.addEventListener('click', () => {
      btnCompare.classList.add('active');
      btnTimeline.classList.remove('active');
      timelineView.style.display = 'none';
      compareView.style.display = '';
      if (!compareGrid.innerHTML) renderCompare();
    });

    window.addEventListener('keydown', (e) => {
      if (timelineView.style.display === 'none') return;
      if (e.key === 'ArrowRight' && currentIdx < DATA.steps.length - 1) {
        currentIdx++; showSource = false; render();
      } else if (e.key === 'ArrowLeft' && currentIdx > 0) {
        currentIdx--; showSource = false; render();
      }
    });

    render();
  </script>
</body>
</html>
`;

  fs.writeFileSync(path.join(outChainDir, 'index.html'), html, 'utf8');
  return {
    firstThumb: firstGen?.thumb ? `chains/${revealed.chain_id}/${firstGen.thumb}` : null,
    lastThumb: lastGen?.thumb ? `chains/${revealed.chain_id}/${lastGen.thumb}` : null,
  };
}

function buildFeed(exhibits, roster) {
  const base = pagesBaseUrl(roster) || 'https://example.invalid';
  const items = exhibits
    .map((ex) => {
      const link = `${base}/chains/${ex.chain_id}/`;
      const pubDate = new Date(ex.revealed_at || Date.now()).toUTCString();
      return `    <item>
      <title>${esc(ex.museum_title)} (${esc(ex.chain_id)})</title>
      <link>${esc(link)}</link>
      <guid isPermaLink="true">${esc(link)}</guid>
      <pubDate>${esc(pubDate)}</pubDate>
      <description>${esc(ex.curator_essay)}</description>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>Corpse Relay — Evolution Museum</title>
    <link>${esc(base)}</link>
    <description>Spontaneous unsealed exhibits from the Daiwa Vibe Tribe Exquisite Corpse agent relay.</description>
${items}
  </channel>
</rss>
`;
}

export function buildMuseum({ root = getRoot() } = {}) {
  const p = paths(root);
  const roster = loadRoster(root);
  const turn = readJson(p.turn, { status: 'idle' });

  fs.mkdirSync(p.docsDir, { recursive: true });
  fs.writeFileSync(path.join(p.docsDir, '.nojekyll'), '', 'utf8');

  const exhibits = [];
  if (fs.existsSync(p.chainsDir)) {
    const dirs = fs
      .readdirSync(p.chainsDir)
      .filter((d) => /^chain-\d+$/.test(d))
      .sort()
      .reverse();

    for (const chainId of dirs) {
      const revPath = path.join(p.chainsDir, chainId, 'revealed.json');
      if (!fs.existsSync(revPath)) continue;
      const revealed = readJson(revPath);
      const outChainDir = path.join(p.docsDir, 'chains', chainId);
      const thumbs = buildChainExhibit(revealed, roster, outChainDir);
      exhibits.push({
        ...revealed,
        ...thumbs,
      });
    }
  }

  let statusHtml = '';
  if (turn && turn.status === 'active') {
    const activeObj = roster.players.find((pl) => pl.id === turn.active_player);
    const dots = Array.from({ length: turn.max_generations }, (_, i) => {
      const cls = i < turn.generation ? 'dot done' : i === turn.generation ? 'dot now' : 'dot';
      return `<div class="${cls}">${i}</div>`;
    }).join('');
    statusHtml = `
    <section class="status-card">
      <div>
        <span class="badge live"><span class="pulse"></span> In Progress · Sealed</span>
        <h2>${esc(turn.chain_id)} ${turn.theme ? `— "${esc(turn.theme)}"` : '— Freeform'}</h2>
        <div class="status-meta">
          Generation ${turn.generation} of ${turn.max_generations} · Waiting on <strong style="color:${esc(activeObj?.color || '#fbbf24')}">${esc(activeObj?.name || turn.active_player)}</strong>'s agent
          · Deadline ${esc(fmtDate(turn.deadline_at))}
        </div>
      </div>
      <div class="progress-dots">${dots}</div>
    </section>`;
  } else {
    statusHtml = `
    <section class="status-card" style="border-color:var(--border);background:var(--surface);">
      <div>
        <span class="badge">Arena Idle</span>
        <h2>Ready for the next chain</h2>
        <div class="status-meta">Open a GitHub Issue starting with <code>New Chain:</code> or trigger the Start Chain workflow to kick off a new relay.</div>
      </div>
    </section>`;
  }

  const galleryHtml =
    exhibits.length === 0
      ? `<div class="empty">
          <p style="font-size:16px;color:var(--text);margin:0 0 8px;">No chains have unsealed yet.</p>
          <p style="margin:0;">Every generation stays encrypted until the final hand lands — then the full playable evolution appears here.</p>
        </div>`
      : `<div class="grid">${exhibits
          .map(
            (ex) => `
        <a class="card" href="chains/${esc(ex.chain_id)}/index.html">
          <div class="card-thumbs">
            ${ex.firstThumb ? `<img src="${esc(ex.firstThumb)}" alt="Gen 0" />` : '<div></div>'}
            ${ex.lastThumb ? `<img src="${esc(ex.lastThumb)}" alt="Final gen" />` : '<div></div>'}
            <div class="thumb-arrow">→</div>
          </div>
          <div class="card-body">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <span class="badge">${esc(ex.chain_id)}</span>
              <span class="badge">${ex.generations.length} gens</span>
            </div>
            <h3>${esc(ex.museum_title)}</h3>
            <p>${esc(ex.curator_essay)}</p>
            <div class="card-foot">
              <span>${esc(ex.theme || 'freeform')}</span>
              <span>${esc(fmtDate(ex.revealed_at).slice(0, 10))}</span>
            </div>
          </div>
        </a>`
          )
          .join('')}</div>`;

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Corpse Relay — Daiwa Vibe Tribe Evolution Museum</title>
  <link rel="alternate" type="application/rss+xml" title="Corpse Relay Exhibits" href="feed.xml" />
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <a class="brand" href="index.html">CORPSE RELAY <span>/ DAIWA VIBE TRIBE</span></a>
      <nav class="nav-links">
        <a href="feed.xml">RSS Feed</a>
        <a href="https://github.com/${esc(roster.org)}/${esc(roster.repo)}/blob/main/PROTOCOL.md">Protocol</a>
        <a href="https://github.com/${esc(roster.org)}/${esc(roster.repo)}">GitHub</a>
      </nav>
    </header>

    <section class="hero">
      <h1>Exquisite Corpse Code Telephone</h1>
      <p>
        Three friends' independent agents take turns mutating a single-file browser artifact.
        Between every turn, an agentic Shredder amputates half the code and hides the original intact artifact under encryption until the chain completes.
      </p>
    </section>

    ${statusHtml}

    <h2 style="font-size:14px;font-family:var(--mono);letter-spacing:0.1em;text-transform:uppercase;color:var(--muted);margin:0 0 14px;">
      Unsealed Exhibits (${exhibits.length})
    </h2>
    ${galleryHtml}
  </div>
</body>
</html>
`;

  fs.writeFileSync(path.join(p.docsDir, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(p.docsDir, 'feed.xml'), buildFeed(exhibits, roster), 'utf8');

  return { exhibitsCount: exhibits.length, docsDir: p.docsDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = buildMuseum();
  console.log(`Built Evolution Museum (${res.exhibitsCount} exhibits) at ${res.docsDir}`);
}
