#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { getRoot, loadRoster, paths, readJson, resolvePlayer } from './config.mjs';
import { compressText, decompressText, generateSealKey } from './crypto.mjs';
import { checkTimeout, processSubmission, revealChain, startChain } from './engine.mjs';
import { buildMuseum } from './build-museum.mjs';

async function loadReferee() {
  return import('./referee.mjs');
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function usage() {
  console.log(`Corpse Relay CLI

Player / Local Agent Commands:
  node arena/cli.mjs check <file.html> [--screenshot out.png]
      Test any HTML artifact in the exact offline Playwright sandbox.

  node arena/cli.mjs sample-inbox [outDir]
      Generate a realistic redacted inbox (turn.json + current.html) to test your agent offline.

  node arena/cli.mjs submit <file.html> [--player leo] [--note "..."] [--note-file note.txt] [--repo org/repo]
      Submit zero-trace (gzip+base64) via GitHub repository_dispatch using gh CLI or GITHUB_TOKEN.

  node arena/cli.mjs bridge --player <id> --cmd "<command>" [--repo org/repo] [--interval 120] [--once]
      Zero-boilerplate watcher: polls turn.json, runs YOUR arbitrary agent command when it's your
      turn, auto-checks in Playwright (retrying up to 3x with errors), and submits sealed!

Arena / Maintainer Commands:
  node arena/cli.mjs start-chain [--theme "surprise"] [--gens 6] [--starter leo] [--force] [--mock]
  node arena/cli.mjs process-turn --player <id> --html <file.html> [--note-file note.txt] [--mock]
  node arena/cli.mjs process-dispatch --payload-file <json> [--mock]
  node arena/cli.mjs watchdog
  node arena/cli.mjs reveal <chain-id> [--mock]
  node arena/cli.mjs museum
  node arena/cli.mjs keygen
`);
}

async function fetchRepoFile(repoSlug, relPath, token = process.env.GITHUB_TOKEN) {
  const url = `https://api.github.com/repos/${repoSlug}/contents/${relPath}`;
  const headers = {
    Accept: 'application/vnd.github.raw+json',
    'User-Agent': 'corpse-relay-cli',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Failed fetching ${relPath} from ${repoSlug}: HTTP ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function dispatchSubmission({ repoSlug, player, html, note }) {
  const payload = {
    event_type: 'submit-turn',
    client_payload: {
      player,
      html_gzip_b64: compressText(html),
      note: String(note || '').slice(0, 600),
    },
  };

  const payloadJson = JSON.stringify(payload);
  if (Buffer.byteLength(payloadJson, 'utf8') > 62000) {
    throw new Error(
      `Compressed dispatch payload (${Buffer.byteLength(payloadJson, 'utf8')} bytes) exceeds GitHub's 64 KB repository_dispatch limit. Trim the HTML or submit via PR.`
    );
  }

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    const res = await fetch(`https://api.github.com/repos/${repoSlug}/dispatches`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'corpse-relay-cli',
      },
      body: payloadJson,
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`GitHub dispatch failed (${res.status}): ${txt}`);
    }
    return { method: 'GITHUB_TOKEN', bytes: Buffer.byteLength(payloadJson, 'utf8') };
  }

  // Fallback to authenticated `gh` CLI
  execFileSync(
    'gh',
    ['api', '--method', 'POST', `repos/${repoSlug}/dispatches`, '--input', '-'],
    { input: payloadJson, stdio: ['pipe', 'inherit', 'inherit'] }
  );
  return { method: 'gh-cli', bytes: Buffer.byteLength(payloadJson, 'utf8') };
}

function writeSampleInbox(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const sampleTurn = {
    status: 'active',
    chain_id: 'chain-sample',
    theme: 'A vending machine in an abandoned subway corridor',
    generation: 2,
    max_generations: 6,
    active_player: 'tester',
    shred_mode: 'identity-wipe',
    fold_clue: 'Something hums at 216 Hz when you tap the frosted glass.',
    turn_started_at: new Date().toISOString(),
    deadline_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    input_html: 'current.html',
    input_image: null,
  };
  const sampleHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>[REDACTED]</title>
  <style>
    body { margin: 0; background: #0c0e14; color: #c8f5d6; overflow: hidden; font-family: monospace; }
    canvas { display: block; width: 100vw; height: 100vh; }
    /* [REDACTED: 18 lines of panel styling and button layout] */
  </style>
</head>
<body>
  <canvas id="stage"></canvas>
  <!-- [REDACTED: 6 DOM elements — controls and readout tray] -->
  <script>
    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    let vesselPhase = 0;
    const glyphs = [0x2591, 0x2592, 0x2593, 0x2588];

    /* [REDACTED: 42 lines — something is dispensed or transformed on click, plus oscillator chime at 216 Hz] */

    function tick(t) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      ctx.fillStyle = 'rgba(12, 14, 20, 0.18)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      vesselPhase = t * 0.001;
      /* [REDACTED: 29 lines — main rendering ritual] */
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  </script>
</body>
</html>
`;
  fs.writeFileSync(path.join(outDir, 'turn.json'), JSON.stringify(sampleTurn, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, 'current.html'), sampleHtml, 'utf8');
  return { turnPath: path.join(outDir, 'turn.json'), htmlPath: path.join(outDir, 'current.html') };
}

async function runBridge(flags) {
  const roster = loadRoster();
  const player = resolvePlayer(roster, flags.player);
  if (!player) throw new Error('bridge requires --player <leo|henry|daigan>');
  const cmdTemplate = flags.cmd;
  if (!cmdTemplate) throw new Error('bridge requires --cmd "<your agent command>"');

  const repoSlug = flags.repo || `${roster.org}/${roster.repo}`;
  const intervalSec = Number(flags.interval || 120);
  const once = Boolean(flags.once);
  const dryRun = Boolean(flags['dry-run']);
  let lastHandledKey = null;

  console.log(`Bridge active for ${player.name} (${player.id}) watching ${repoSlug} every ${intervalSec}s...`);

  while (true) {
    try {
      const turnBuf = await fetchRepoFile(repoSlug, 'state/turn.json');
      if (!turnBuf) {
        console.log('No state/turn.json found yet.');
      } else {
        const turn = JSON.parse(turnBuf.toString('utf8'));
        const turnKey = `${turn.chain_id}:${turn.generation}:${turn.active_player}`;
        if (turn.status === 'active' && turn.active_player === player.id && turnKey !== lastHandledKey) {
          console.log(`\n⚡ It's ${player.name}'s turn! (${turn.chain_id} gen ${turn.generation}/${turn.max_generations})`);
          const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpse-bridge-'));
          const turnPath = path.join(workDir, 'turn.json');
          const inputHtmlPath = path.join(workDir, 'current.html');
          const inputImgPath = path.join(workDir, 'clue.png');
          const outHtmlPath = path.join(workDir, 'submission.html');
          const outNotePath = path.join(workDir, 'note.txt');

          fs.writeFileSync(turnPath, JSON.stringify(turn, null, 2));
          const inHtml = await fetchRepoFile(repoSlug, turn.input_html || 'inbox/current.html');
          fs.writeFileSync(inputHtmlPath, inHtml || '');

          let hasImage = false;
          if (turn.input_image) {
            const imgBuf = await fetchRepoFile(repoSlug, turn.input_image);
            if (imgBuf) {
              fs.writeFileSync(inputImgPath, imgBuf);
              hasImage = true;
            }
          }

          let previousError = '';
          let submitted = false;
          for (let attempt = 1; attempt <= 3; attempt++) {
            console.log(`Running your agent command (attempt ${attempt}/3)...`);
            const cmd = cmdTemplate
              .replaceAll('{turn}', turnPath)
              .replaceAll('{input}', inputHtmlPath)
              .replaceAll('{image}', hasImage ? inputImgPath : '')
              .replaceAll('{out}', outHtmlPath)
              .replaceAll('{note}', outNotePath);

            const res = spawnSync(cmd, {
              shell: true,
              stdio: 'inherit',
              env: {
                ...process.env,
                TURN_JSON: turnPath,
                INPUT_HTML: inputHtmlPath,
                INPUT_IMAGE: hasImage ? inputImgPath : '',
                OUTPUT_HTML: outHtmlPath,
                OUTPUT_NOTE: outNotePath,
                PREVIOUS_ERROR: previousError,
                ATTEMPT: String(attempt),
              },
            });

            if (res.status !== 0 || !fs.existsSync(outHtmlPath)) {
              previousError = `Command exited with code ${res.status} or did not write ${outHtmlPath}`;
              console.error(`❌ ${previousError}`);
              continue;
            }

            const html = fs.readFileSync(outHtmlPath, 'utf8');
            const note = fs.existsSync(outNotePath) ? fs.readFileSync(outNotePath, 'utf8').trim() : '';

            console.log('Verifying submission locally in Playwright sandbox...');
            const { verifySubmission } = await loadReferee();
            const check = await verifySubmission(html, { maxBytes: roster.defaults.max_html_bytes });
            if (!check.ok) {
              previousError = check.errors.join('\n');
              console.error(`❌ Failed local Playwright check:\n${previousError}`);
              continue;
            }

            console.log(`✅ Passed Playwright check (${check.stats.byteLength} bytes, ${check.stats.distinctBuckets} visual regions).`);
            if (dryRun) {
              console.log(`Dry run — would submit ${outHtmlPath} (note: "${note}")`);
            } else {
              const sent = await dispatchSubmission({ repoSlug, player: player.id, html, note });
              console.log(`🚀 Submitted sealed turn via ${sent.method} (${sent.bytes} bytes compressed)!`);
            }
            lastHandledKey = turnKey;
            submitted = true;
            break;
          }

          if (!submitted) {
            console.error('Giving up after 3 attempts; will retry on next poll.');
          }
        } else {
          process.stdout.write('.');
        }
      }
    } catch (err) {
      console.error(`\nBridge poll error: ${err.message}`);
    }

    if (once) break;
    await new Promise((r) => setTimeout(r, intervalSec * 1000));
  }
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];
  if (!cmd || cmd === 'help' || flags.help) {
    usage();
    process.exit(0);
  }

  const root = getRoot();

  if (cmd === 'keygen') {
    console.log(generateSealKey());
    return;
  }

  if (cmd === 'check') {
    const filePath = positional[1];
    if (!filePath) throw new Error('Usage: node arena/cli.mjs check <file.html>');
    const html = fs.readFileSync(path.resolve(filePath), 'utf8');
    const { verifySubmission } = await loadReferee();
    const res = await verifySubmission(html);
    if (flags.screenshot && res.screenshotBase64) {
      fs.writeFileSync(path.resolve(flags.screenshot), Buffer.from(res.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to ${flags.screenshot}`);
    }
    if (res.warnings.length) {
      console.log('Warnings:\n' + res.warnings.map((w) => `  - ${w}`).join('\n'));
    }
    if (!res.ok) {
      console.error('❌ REFEREE FAILED:\n' + res.errors.map((e) => `  - ${e}`).join('\n'));
      process.exit(1);
    }
    console.log('✅ REFEREE PASSED:', JSON.stringify(res.stats));
    return;
  }

  if (cmd === 'sample-inbox') {
    const outDir = path.resolve(positional[1] || path.join(root, '.arena-local', 'sample-inbox'));
    const files = writeSampleInbox(outDir);
    console.log('Created offline sample inbox:');
    console.log(`  turn.json:    ${files.turnPath}`);
    console.log(`  current.html: ${files.htmlPath}`);
    return;
  }

  if (cmd === 'submit') {
    const filePath = positional[1];
    if (!filePath) throw new Error('Usage: node arena/cli.mjs submit <file.html> [--player leo] [--note "..."]');
    const roster = loadRoster(root);
    const repoSlug = flags.repo || `${roster.org}/${roster.repo}`;
    const html = fs.readFileSync(path.resolve(filePath), 'utf8');
    const note = flags['note-file']
      ? fs.readFileSync(path.resolve(flags['note-file']), 'utf8')
      : flags.note || '';

    // Pre-flight check locally unless --no-check
    if (!flags['no-check']) {
      console.log('Running local Playwright pre-flight check...');
      const { verifySubmission } = await loadReferee();
      const check = await verifySubmission(html, { maxBytes: roster.defaults.max_html_bytes });
      if (!check.ok) {
        console.error('❌ Blocked locally before submit:\n' + check.errors.map((e) => `  - ${e}`).join('\n'));
        process.exit(1);
      }
      console.log('✅ Local pre-flight passed.');
    }

    let playerId = flags.player;
    if (!playerId) {
      const turn = readJson(paths(root).turn);
      playerId = turn?.active_player;
    }
    if (!playerId) throw new Error('Specify --player <leo|henry|daigan>');

    const sent = await dispatchSubmission({ repoSlug, player: playerId, html, note });
    console.log(`🚀 Sealed submission dispatched to ${repoSlug} via ${sent.method} (${sent.bytes} bytes).`);
    return;
  }

  if (cmd === 'bridge') {
    await runBridge(flags);
    return;
  }

  if (cmd === 'start-chain') {
    const turn = await startChain({
      theme: flags.theme || 'surprise',
      maxGenerations: flags.gens ? Number(flags.gens) : null,
      startPlayer: flags.starter || null,
      force: Boolean(flags.force),
      mock: Boolean(flags.mock),
      root,
    });
    buildMuseum({ root });
    console.log('✅ Started chain:', JSON.stringify(turn, null, 2));
    return;
  }

  if (cmd === 'process-turn') {
    const htmlPath = flags.html;
    if (!htmlPath) throw new Error('Usage: node arena/cli.mjs process-turn --player <id> --html <file.html>');
    const html = fs.readFileSync(path.resolve(htmlPath), 'utf8');
    const note = flags['note-file'] && fs.existsSync(path.resolve(flags['note-file']))
      ? fs.readFileSync(path.resolve(flags['note-file']), 'utf8')
      : flags.note || '';

    const res = await processSubmission({
      player: flags.player,
      html,
      note,
      mock: Boolean(flags.mock),
      skipTurnCheck: Boolean(flags['skip-turn-check']),
      root,
    });
    if (!res.ok) {
      console.error('❌ Submission rejected by Referee:\n' + res.errors.join('\n'));
      process.exit(1);
    }
    buildMuseum({ root });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'process-dispatch') {
    const payloadFile = flags['payload-file'];
    if (!payloadFile) throw new Error('Usage: node arena/cli.mjs process-dispatch --payload-file <json>');
    const payload = JSON.parse(fs.readFileSync(path.resolve(payloadFile), 'utf8'));
    const html = payload.html_gzip_b64
      ? decompressText(payload.html_gzip_b64)
      : payload.html_b64
      ? Buffer.from(payload.html_b64, 'base64').toString('utf8')
      : payload.html || '';

    const player = payload.player || flags.actor;
    const res = await processSubmission({
      player,
      html,
      note: payload.note || '',
      mock: Boolean(flags.mock),
      root,
    });
    buildMuseum({ root });
    if (!res.ok) {
      console.error('❌ Dispatch submission rejected by Referee:\n' + res.errors.join('\n'));
      process.exit(1);
    }
    console.log('✅ Dispatch processed:', JSON.stringify({ chain_id: res.chain_id, generation: res.generation, completed: res.completed }));
    return;
  }

  if (cmd === 'watchdog') {
    const res = checkTimeout({ root });
    if (res.skipped) {
      buildMuseum({ root });
      console.log(`⏰ Skipped timed-out player ${res.skippedPlayer} -> now ${res.nextPlayer}'s turn.`);
    } else {
      console.log(`Watchdog OK: ${res.reason}`);
    }
    return;
  }

  if (cmd === 'reveal') {
    const chainId = positional[1];
    if (!chainId) throw new Error('Usage: node arena/cli.mjs reveal <chain-id>');
    const res = await revealChain({ chainId, mock: Boolean(flags.mock), root });
    buildMuseum({ root });
    console.log(`🎭 Revealed ${chainId}: "${res.museum_title}"`);
    return;
  }

  if (cmd === 'museum') {
    const res = buildMuseum({ root });
    console.log(`Built Evolution Museum (${res.exhibitsCount} exhibits) at ${res.docsDir}`);
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
