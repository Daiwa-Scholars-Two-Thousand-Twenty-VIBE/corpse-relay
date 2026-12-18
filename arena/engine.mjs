import fs from 'node:fs';
import path from 'node:path';
import {
  getRoot,
  loadRoster,
  nextPlayer,
  pagesBaseUrl,
  paths,
  readJson,
  resolvePlayer,
  writeJson,
} from './config.mjs';
import { sealObject, unsealObject } from './crypto.mjs';
import { curateMuseum, inventTheme, shredSubmission } from './shredder.mjs';
import { sendNotification } from './notify.mjs';

function nextChainId(chainsDir) {
  if (!fs.existsSync(chainsDir)) return 'chain-001';
  const dirs = fs
    .readdirSync(chainsDir)
    .filter((d) => /^chain-\d+$/.test(d))
    .map((d) => Number(d.split('-')[1]))
    .sort((a, b) => a - b);
  const next = dirs.length ? dirs[dirs.length - 1] + 1 : 1;
  return `chain-${String(next).padStart(3, '0')}`;
}

function listPreviousThemes(chainsDir) {
  if (!fs.existsSync(chainsDir)) return [];
  const themes = [];
  for (const d of fs.readdirSync(chainsDir)) {
    const meta = readJson(path.join(chainsDir, d, 'meta.json'));
    if (meta?.theme) themes.push(meta.theme);
  }
  return themes;
}

function gen0StarterHtml(theme) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Generation 0 — Blank Seed</title>
</head>
<body>
  <!--
    GENERATION 0 — BLANK CANVAS
    Theme: ${theme || 'freeform — invent anything weird'}

    Build a single self-contained HTML/CSS/JS artifact (no external CDN/network calls).
    After you submit, THE SHREDDER will amputate 45-70% of your code and hand only the
    haunting fragments to the next friend's agent. Make something tactile, interactive,
    and strange enough to mutate in unexpected directions.
  -->
</body>
</html>
`;
}

function padGen(n) {
  return String(n).padStart(2, '0');
}

export async function startChain({
  theme = 'surprise',
  maxGenerations = null,
  startPlayer = null,
  force = false,
  mock = false,
  root = getRoot(),
} = {}) {
  const p = paths(root);
  const roster = loadRoster(root);
  const currentTurn = readJson(p.turn);

  if (currentTurn?.status === 'active' && !force) {
    throw new Error(
      `Chain ${currentTurn.chain_id} is already active (gen ${currentTurn.generation}/${currentTurn.max_generations}, waiting on ${currentTurn.active_player}). Pass force=true to override.`
    );
  }

  const prevThemes = listPreviousThemes(p.chainsDir);
  const resolvedTheme =
    !theme || theme === 'surprise'
      ? await inventTheme({ previousThemes: prevThemes, roster, root, mock })
      : theme === 'none'
      ? null
      : String(theme).trim();

  const starter = startPlayer
    ? resolvePlayer(roster, startPlayer)
    : roster.players[prevThemes.length % roster.players.length];
  if (!starter) {
    throw new Error(`Unknown starting player "${startPlayer}"`);
  }

  const chainId = nextChainId(p.chainsDir);
  const maxGen = Number(maxGenerations || roster.defaults.max_generations || 6);
  const timeoutHours = Number(roster.defaults.turn_timeout_hours || 48);
  const now = new Date();
  const deadline = new Date(now.getTime() + timeoutHours * 3600 * 1000);

  const chainDir = path.join(p.chainsDir, chainId);
  fs.mkdirSync(path.join(chainDir, 'sealed'), { recursive: true });
  fs.mkdirSync(p.inboxDir, { recursive: true });

  writeJson(path.join(chainDir, 'meta.json'), {
    chain_id: chainId,
    status: 'active',
    theme: resolvedTheme,
    max_generations: maxGen,
    started_at: now.toISOString(),
    starter: starter.id,
    previous_shred_modes: [],
  });

  fs.writeFileSync(p.inboxHtml, gen0StarterHtml(resolvedTheme), 'utf8');
  if (fs.existsSync(p.inboxClue)) fs.unlinkSync(p.inboxClue);
  if (fs.existsSync(p.lastError)) fs.unlinkSync(p.lastError);

  const turn = {
    status: 'active',
    chain_id: chainId,
    theme: resolvedTheme,
    generation: 0,
    max_generations: maxGen,
    active_player: starter.id,
    active_github: starter.github,
    shred_mode: null,
    fold_clue: null,
    turn_started_at: now.toISOString(),
    deadline_at: deadline.toISOString(),
    input_html: 'inbox/current.html',
    input_image: null,
    history_summary: [],
  };
  writeJson(p.turn, turn);

  return turn;
}

export async function processSubmission({
  player,
  html,
  note = '',
  sealKey = process.env.CHAIN_SEAL_KEY,
  mock = false,
  skipTurnCheck = false,
  root = getRoot(),
}) {
  const p = paths(root);
  const roster = loadRoster(root);
  const turn = readJson(p.turn);

  if (!turn || turn.status !== 'active') {
    throw new Error('No active chain. Start one first with: node arena/cli.mjs start-chain');
  }

  const resolved = resolvePlayer(roster, player);
  if (!resolved) {
    throw new Error(`Unknown player "${player}". Check roster.json.`);
  }
  if (!skipTurnCheck && resolved.id !== turn.active_player) {
    throw new Error(
      `It is currently ${turn.active_player}'s turn (${turn.active_github}), not ${resolved.id}'s.`
    );
  }

  const maxBytes = roster.defaults.max_html_bytes ?? 262144;
  const maxNote = roster.defaults.max_note_chars ?? 600;
  const cleanNote = String(note || '').trim().slice(0, maxNote);

  // 1. Verify inside offline Playwright sandbox
  const { verifySubmission } = await import('./referee.mjs');
  const verification = await verifySubmission(html, { maxBytes });
  if (!verification.ok) {
    writeJson(p.lastError, {
      chain_id: turn.chain_id,
      generation: turn.generation,
      player: resolved.id,
      timestamp: new Date().toISOString(),
      errors: verification.errors,
      warnings: verification.warnings,
      blocked_urls: verification.blockedUrls,
    });
    return {
      ok: false,
      stage: 'referee',
      errors: verification.errors,
      warnings: verification.warnings,
      stats: verification.stats,
    };
  }

  if (fs.existsSync(p.lastError)) fs.unlinkSync(p.lastError);

  const chainDir = path.join(p.chainsDir, turn.chain_id);
  const metaPath = path.join(chainDir, 'meta.json');
  const meta = readJson(metaPath);

  const isFinal = turn.generation + 1 >= turn.max_generations;
  const inputHtmlSeen = fs.existsSync(p.inboxHtml)
    ? fs.readFileSync(p.inboxHtml, 'utf8')
    : '';
  const inputClueSeen = fs.existsSync(p.inboxClue)
    ? fs.readFileSync(p.inboxClue).toString('base64')
    : null;

  let shredResult = null;
  if (!isFinal) {
    // 2. Run the Shredder Agent (Gemini 4 Hydrogen)
    shredResult = await shredSubmission({
      html,
      screenshotBase64: verification.screenshotBase64,
      theme: turn.theme,
      generation: turn.generation,
      maxGenerations: turn.max_generations,
      previousModes: meta.previous_shred_modes || [],
      roster,
      root,
      mock,
    });
  }

  // 3. Encrypt and seal this generation so nobody can peek at git history
  const record = {
    chain_id: turn.chain_id,
    generation: turn.generation,
    player: resolved.id,
    player_name: resolved.name,
    player_github: resolved.github,
    player_color: resolved.color,
    submitted_at: new Date().toISOString(),
    note: cleanNote,
    html,
    screenshot_b64: verification.screenshotBase64,
    clue_b64: verification.clueBase64,
    referee_stats: verification.stats,
    referee_warnings: verification.warnings,
    // What this agent saw on entry
    received_html: inputHtmlSeen,
    received_clue_b64: inputClueSeen,
    received_fold_clue: turn.fold_clue,
    received_shred_mode: turn.shred_mode,
    // How the Shredder cut THIS generation for the next player
    shred_mode: shredResult?.shred_mode || null,
    shredder_note: shredResult?.shredder_note || null,
    shredder_model: shredResult ? `${shredResult.provider}/${shredResult.model}` : null,
    redacted_output_html: shredResult?.redacted_html || null,
    redaction_stats: shredResult?.stats || null,
    fold_clue_emitted: shredResult?.fold_clue || null,
  };

  const sealedPath = path.join(chainDir, 'sealed', `gen-${padGen(turn.generation)}.enc.json`);
  writeJson(sealedPath, sealObject(record, sealKey));

  const nextHistory = [
    ...(turn.history_summary || []),
    {
      generation: turn.generation,
      status: 'sealed',
      completed_at: record.submitted_at,
    },
  ];

  if (shredResult) {
    meta.previous_shred_modes = [...(meta.previous_shred_modes || []), shredResult.shred_mode];
  }
  writeJson(metaPath, meta);

  if (isFinal) {
    // 4a. Final generation landed -> Grand Reveal!
    const revealed = await revealChain({
      chainId: turn.chain_id,
      sealKey,
      mock,
      root,
    });
    return {
      ok: true,
      completed: true,
      chain_id: turn.chain_id,
      generation: turn.generation,
      revealed,
    };
  }

  // 4b. Advance turn & publish ONLY the redacted file + optional cropped edge strip
  fs.writeFileSync(p.inboxHtml, shredResult.redacted_html, 'utf8');
  let inputImagePath = null;
  if (verification.clueBase64 && (shredResult.shred_mode === 'folded-edge' || turn.generation % 2 === 1)) {
    fs.writeFileSync(p.inboxClue, Buffer.from(verification.clueBase64, 'base64'));
    inputImagePath = 'inbox/clue.png';
  } else if (fs.existsSync(p.inboxClue)) {
    fs.unlinkSync(p.inboxClue);
  }

  const upcoming = nextPlayer(roster, resolved.id, 1);
  const timeoutHours = Number(roster.defaults.turn_timeout_hours || 48);
  const now = new Date();
  const deadline = new Date(now.getTime() + timeoutHours * 3600 * 1000);

  const nextTurn = {
    status: 'active',
    chain_id: turn.chain_id,
    theme: turn.theme,
    generation: turn.generation + 1,
    max_generations: turn.max_generations,
    active_player: upcoming.id,
    active_github: upcoming.github,
    shred_mode: shredResult.shred_mode,
    fold_clue: shredResult.fold_clue,
    turn_started_at: now.toISOString(),
    deadline_at: deadline.toISOString(),
    input_html: 'inbox/current.html',
    input_image: inputImagePath,
    history_summary: nextHistory,
  };
  writeJson(p.turn, nextTurn);

  return {
    ok: true,
    completed: false,
    chain_id: turn.chain_id,
    generation: turn.generation,
    next_turn: nextTurn,
    shred_stats: shredResult.stats,
    referee_stats: verification.stats,
  };
}

export async function revealChain({
  chainId,
  sealKey = process.env.CHAIN_SEAL_KEY,
  mock = false,
  root = getRoot(),
}) {
  const p = paths(root);
  const roster = loadRoster(root);
  const chainDir = path.join(p.chainsDir, chainId);
  const sealedDir = path.join(chainDir, 'sealed');
  const metaPath = path.join(chainDir, 'meta.json');
  const meta = readJson(metaPath);

  const files = fs
    .readdirSync(sealedDir)
    .filter((f) => f.endsWith('.enc.json'))
    .sort();

  const generations = files.map((f) => unsealObject(readJson(path.join(sealedDir, f)), sealKey));
  generations.sort((a, b) => a.generation - b.generation);

  const curation = await curateMuseum({
    chainId,
    theme: meta?.theme,
    generations,
    roster,
    root,
    mock,
  });

  const revealed = {
    chain_id: chainId,
    status: 'revealed',
    theme: meta?.theme || null,
    museum_title: curation.museum_title,
    curator_essay: curation.curator_essay,
    started_at: meta?.started_at || generations[0]?.submitted_at,
    revealed_at: new Date().toISOString(),
    generations,
  };

  writeJson(path.join(chainDir, 'revealed.json'), revealed);
  writeJson(metaPath, {
    ...meta,
    status: 'revealed',
    museum_title: curation.museum_title,
    revealed_at: revealed.revealed_at,
  });

  // Reset inbox & turn state to idle
  fs.writeFileSync(p.inboxHtml, '<!-- No active chain. Start a new chain to begin! -->\n', 'utf8');
  if (fs.existsSync(p.inboxClue)) fs.unlinkSync(p.inboxClue);

  writeJson(p.turn, {
    status: 'idle',
    chain_id: null,
    theme: null,
    generation: 0,
    max_generations: roster.defaults.max_generations || 6,
    active_player: null,
    active_github: null,
    shred_mode: null,
    fold_clue: null,
    turn_started_at: null,
    deadline_at: null,
    input_html: 'inbox/current.html',
    input_image: null,
    last_completed_chain: chainId,
    history_summary: [],
  });

  const base = pagesBaseUrl(roster);
  const exhibitUrl = base ? `${base}/chains/${chainId}/` : '';
  await sendNotification({
    title: `Corpse Relay — ${curation.museum_title} (${chainId}) just unsealed!`,
    body: `${curation.curator_essay}\n\n${generations.length} generations mutated blindly across ${[...new Set(generations.map((g) => g.player_name))].join(' → ')}.`,
    url: exhibitUrl,
  });

  return revealed;
}

export function checkTimeout({ root = getRoot() } = {}) {
  const p = paths(root);
  const roster = loadRoster(root);
  const turn = readJson(p.turn);
  if (!turn || turn.status !== 'active' || !turn.deadline_at) {
    return { skipped: false, reason: 'no active turn' };
  }

  const now = Date.now();
  const deadlineMs = Date.parse(turn.deadline_at);
  if (Number.isNaN(deadlineMs) || now < deadlineMs) {
    return { skipped: false, reason: 'not expired yet', deadline_at: turn.deadline_at };
  }

  const skippedPlayer = turn.active_player;
  const upcoming = nextPlayer(roster, skippedPlayer, 1);
  const timeoutHours = Number(roster.defaults.turn_timeout_hours || 48);
  const newDeadline = new Date(now + timeoutHours * 3600 * 1000).toISOString();

  const updated = {
    ...turn,
    active_player: upcoming.id,
    active_github: upcoming.github,
    turn_started_at: new Date(now).toISOString(),
    deadline_at: newDeadline,
    history_summary: [
      ...(turn.history_summary || []),
      {
        generation: turn.generation,
        status: 'skipped_timeout',
        skipped_at: new Date(now).toISOString(),
      },
    ],
  };
  writeJson(p.turn, updated);
  return { skipped: true, skippedPlayer, nextPlayer: upcoming.id, turn: updated };
}
