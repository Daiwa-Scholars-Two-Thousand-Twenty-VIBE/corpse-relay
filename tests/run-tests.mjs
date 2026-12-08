import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compressText, decompressText, generateSealKey, sealObject, unsealObject } from '../arena/crypto.mjs';
import { validateShreddedArtifact } from '../arena/shredder-guard.mjs';
import { verifySubmission } from '../arena/referee.mjs';
import { checkTimeout, processSubmission, startChain } from '../arena/engine.mjs';
import { buildMuseum } from '../arena/build-museum.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

const SAMPLE_GEN0_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Kyoto Rain Departure Board</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #090d16; color: #f59e0b; font-family: monospace; overflow: hidden; }
    canvas { display: block; width: 100vw; height: 100vh; }
    .board { position: fixed; top: 24px; left: 24px; padding: 14px 18px; border: 1px solid #f59e0b; background: rgba(9,13,22,0.8); }
  </style>
</head>
<body>
  <canvas id="rain"></canvas>
  <div class="board" id="board">TRACK 04 · RAINING · <span id="sec">42</span>s</div>
  <script>
    const canvas = document.getElementById('rain');
    const ctx = canvas.getContext('2d');
    const secEl = document.getElementById('sec');
    let countdown = 42;
    const drops = Array.from({ length: 80 }, (_, i) => ({
      x: (i * 47) % 1280,
      y: (i * 83) % 800,
      speed: 2 + (i % 5) * 1.4,
      len: 14 + (i % 4) * 8
    }));
    window.addEventListener('click', () => { countdown = 60; secEl.textContent = countdown; });
    function frame() {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (const d of drops) {
        d.y = (d.y + d.speed) % canvas.height;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2, d.y + d.len);
        ctx.stroke();
      }
      ctx.fillStyle = '#f59e0b';
      for (let i = 0; i < 12; i++) {
        ctx.fillRect(40 + i * 95, canvas.height - 90, 64, 18);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  </script>
</body>
</html>
`;

const SAMPLE_GEN2_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Subterranean Glyph Loom</title>
  <style>
    body { margin: 0; background: #14091a; color: #e879f9; font-family: monospace; overflow: hidden; }
    svg { width: 100vw; height: 100vh; display: block; }
    .tag { position: fixed; right: 20px; bottom: 20px; padding: 10px 14px; border: 1px solid #e879f9; background: rgba(20,9,26,0.85); }
  </style>
</head>
<body>
  <svg id="loom" viewBox="0 0 1280 800"></svg>
  <div class="tag" id="tag">GLYPH PULSE ACTIVE</div>
  <script>
    const svg = document.getElementById('loom');
    const ns = 'http://www.w3.org/2000/svg';
    const colors = ['#e879f9', '#38bdf8', '#f59e0b', '#34d399'];
    for (let i = 0; i < 24; i++) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', String(140 + (i % 6) * 200));
      c.setAttribute('cy', String(140 + Math.floor(i / 6) * 165));
      c.setAttribute('r', String(28 + (i % 4) * 14));
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', colors[i % colors.length]);
      c.setAttribute('stroke-width', '3');
      svg.appendChild(c);
    }
    window.addEventListener('click', () => {
      document.getElementById('tag').textContent = 'LOOM SHIFTED ' + Math.floor(Math.random() * 999);
    });
  </script>
</body>
</html>
`;

async function run() {
  console.log('1) Testing AES-256-GCM sealing & gzip payload roundtrip...');
  const key = generateSealKey();
  const sealed = sealObject({ secret: 'hello', html: SAMPLE_GEN0_HTML }, key);
  assert.ok(!JSON.stringify(sealed).includes('Kyoto Rain'), 'Sealed JSON must not contain plaintext');
  const unsealed = unsealObject(sealed, key);
  assert.equal(unsealed.html, SAMPLE_GEN0_HTML);
  assert.throws(() => unsealObject(sealed, generateSealKey()), 'Wrong key must throw');
  const gz = compressText(SAMPLE_GEN0_HTML);
  assert.equal(decompressText(gz), SAMPLE_GEN0_HTML);
  console.log('   PASS');

  console.log('2) Testing Shredder Guardrails...');
  const tooIdentical = validateShreddedArtifact(SAMPLE_GEN0_HTML, SAMPLE_GEN0_HTML + '\n<!-- REDACTED -->');
  assert.equal(tooIdentical.ok, false, 'Under-redacted file must fail');
  const missingMarkers = validateShreddedArtifact(
    SAMPLE_GEN0_HTML,
    '<!doctype html><html><body><div>empty shell</div></body></html>'
  );
  assert.equal(missingMarkers.ok, false, 'Missing REDACTED markers must fail');
  const goodRedacted = `<!doctype html>
<html>
<head><title>Kyoto Rain Departure Board</title>
<style>
  body { margin: 0; background: #090d16; overflow: hidden; }
  /* [REDACTED: 12 lines of layout styling] */
</style></head>
<body>
  <canvas id="rain"></canvas>
  <!-- [REDACTED: mysterious display panel] -->
  <script>
    const canvas = document.getElementById('rain');
    const ctx = canvas.getContext('2d');
    /* [REDACTED: 28 lines — something falls and counts down] */
    function frame() {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, innerWidth, innerHeight);
      /* [REDACTED: 16 lines — luminous bars along bottom edge] */
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  </script>
</body></html>`;
  const goodRes = validateShreddedArtifact(SAMPLE_GEN0_HTML, goodRedacted, {
    playerNames: ['Leo', 'Henry', 'Daigan'],
    playerHandles: ['jakobng', 'WanderingArrow', 'daignrd'],
  });
  assert.equal(goodRes.ok, true, `Expected valid redaction, got: ${goodRes.errors.join('; ')}`);
  assert.ok(!goodRes.sanitizedHtml.includes('Kyoto Rain'), 'Title must be sanitized out');
  console.log(`   PASS (redactionRatio=${goodRes.stats.redactionRatio})`);

  console.log('3) Testing Playwright Referee sandbox (valid, broken JS, blank page, external fetch block)...');
  const validCheck = await verifySubmission(SAMPLE_GEN0_HTML);
  assert.equal(validCheck.ok, true, `Valid artifact failed: ${validCheck.errors.join('; ')}`);
  assert.ok(validCheck.screenshotBase64 && validCheck.screenshotBase64.length > 500);
  assert.ok(validCheck.clueBase64 && validCheck.clueBase64.length > 100);
  console.log(`   Valid artifact PASS (browser=${validCheck.stats.browser}, buckets=${validCheck.stats.distinctBuckets}, edge=${validCheck.stats.foldEdge})`);

  const brokenCheck = await verifySubmission(
    '<!doctype html><html><body style="background:#111;color:#fff"><h1>Hi</h1><script>nonExistentFunctionCall();</script></body></html>'
  );
  assert.equal(brokenCheck.ok, false, 'Uncaught ReferenceError must fail Referee');
  assert.ok(brokenCheck.errors.some((e) => /nonExistentFunctionCall/i.test(e)));
  console.log('   Broken JS rejection PASS');

  const blankCheck = await verifySubmission(
    '<!doctype html><html><body style="margin:0;background:#ffffff;width:100vw;height:100vh;"></body></html>'
  );
  assert.equal(blankCheck.ok, false, 'Solid blank white page must fail Referee');
  console.log('   Blank page rejection PASS');

  const netCheck = await verifySubmission(
    `<!doctype html><html><body style="margin:0;background:#111;color:#0f0;font:24px monospace;padding:40px">
      <div>Offline check</div>
      <img src="https://example.invalid/tracker.png" />
      <script>fetch("https://example.invalid/leak").catch(() => {});</script>
    </body></html>`
  );
  assert.equal(netCheck.ok, true, `External network block should not crash page, got: ${netCheck.errors.join('; ')}`);
  assert.ok(netCheck.blockedUrls.length >= 1, 'External URL should be intercepted and blocked');
  console.log(`   Offline network sandbox PASS (blocked ${netCheck.blockedUrls.length} external URL(s))`);

  console.log('4) Testing full 3-generation sealed chain + zero-llm agent + Grand Reveal + Museum UI...');
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'corpse-arena-test-'));
  fs.copyFileSync(path.join(REPO_ROOT, 'roster.json'), path.join(sandbox, 'roster.json'));
  fs.mkdirSync(path.join(sandbox, 'state'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'inbox'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'chains'), { recursive: true });

  const turn0 = await startChain({
    theme: 'A vending machine in an abandoned subway corridor',
    maxGenerations: 3,
    startPlayer: 'leo',
    mock: true,
    root: sandbox,
  });
  assert.equal(turn0.chain_id, 'chain-001');
  assert.equal(turn0.active_player, 'leo');

  // Wrong player rejected
  await assert.rejects(
    () =>
      processSubmission({
        player: 'henry',
        html: SAMPLE_GEN0_HTML,
        sealKey: key,
        mock: true,
        root: sandbox,
      }),
    /currently leo's turn/i
  );

  // Gen 0 — Leo submits
  const res0 = await processSubmission({
    player: 'leo',
    html: SAMPLE_GEN0_HTML,
    note: 'I built a rainy Kyoto train departure board with a clickable countdown.',
    sealKey: key,
    mock: true,
    root: sandbox,
  });
  assert.equal(res0.ok, true);
  assert.equal(res0.completed, false);
  assert.equal(res0.next_turn.active_player, 'henry');

  // Confirm Gen 0 sealed file has no plaintext HTML
  const sealed0Raw = fs.readFileSync(path.join(sandbox, 'chains', 'chain-001', 'sealed', 'gen-00.enc.json'), 'utf8');
  assert.ok(!sealed0Raw.includes('Kyoto Rain'), 'Sealed gen-00 file must be encrypted');
  const inbox1 = fs.readFileSync(path.join(sandbox, 'inbox', 'current.html'), 'utf8');
  assert.ok(/REDACTED/i.test(inbox1), 'Inbox after Gen 0 must contain redacted markers');

  // Gen 1 — Henry's turn via the example zero-llm-chaos-agent.mjs!
  const gen1Out = path.join(sandbox, 'tmp-gen1.html');
  const gen1Note = path.join(sandbox, 'tmp-gen1-note.txt');
  execFileSync('node', [path.join(REPO_ROOT, 'examples', 'zero-llm-chaos-agent.mjs')], {
    env: {
      ...process.env,
      TURN_JSON: path.join(sandbox, 'state', 'turn.json'),
      INPUT_HTML: path.join(sandbox, 'inbox', 'current.html'),
      OUTPUT_HTML: gen1Out,
      OUTPUT_NOTE: gen1Note,
    },
    stdio: 'pipe',
  });
  const res1 = await processSubmission({
    player: 'WanderingArrow', // Also tests GitHub handle resolution!
    html: fs.readFileSync(gen1Out, 'utf8'),
    note: fs.readFileSync(gen1Note, 'utf8'),
    sealKey: key,
    mock: true,
    root: sandbox,
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.completed, false);
  assert.equal(res1.next_turn.active_player, 'daigan');
  assert.equal(res1.next_turn.input_image, 'inbox/clue.png');
  assert.ok(fs.existsSync(path.join(sandbox, 'inbox', 'clue.png')), 'Folded edge clue.png should exist');

  // Gen 2 — Daigan submits final turn -> automatic Grand Reveal!
  const res2 = await processSubmission({
    player: 'daignrd',
    html: SAMPLE_GEN2_HTML,
    note: 'Looked like an alien sound loom from the ruins, so I turned it into an interactive glyph matrix.',
    sealKey: key,
    mock: true,
    root: sandbox,
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.completed, true);
  assert.equal(res2.revealed.generations.length, 3);

  const museum = buildMuseum({ root: sandbox });
  assert.equal(museum.exhibitsCount, 1);
  assert.ok(fs.existsSync(path.join(sandbox, 'docs', 'index.html')));
  assert.ok(fs.existsSync(path.join(sandbox, 'docs', 'feed.xml')));
  assert.ok(fs.existsSync(path.join(sandbox, 'docs', 'chains', 'chain-001', 'index.html')));
  assert.ok(fs.existsSync(path.join(sandbox, 'docs', 'chains', 'chain-001', 'artifacts', 'gen-02.html')));

  // Verify Museum exhibit HTML itself renders cleanly with zero JS errors!
  const exhibitHtml = fs.readFileSync(path.join(sandbox, 'docs', 'chains', 'chain-001', 'index.html'), 'utf8');
  const museumCheck = await verifySubmission(exhibitHtml, { maxBytes: 512000 });
  assert.equal(museumCheck.ok, true, `Museum exhibit page had errors: ${museumCheck.errors.join('; ')}`);
  console.log('   Full 3-gen chain + Grand Reveal + Museum UI verification PASS!');

  console.log('5) Testing Watchdog timeout auto-skip...');
  const turnW = await startChain({ theme: 'watchdog test', maxGenerations: 3, startPlayer: 'leo', mock: true, root: sandbox });
  assert.equal(turnW.active_player, 'leo');
  // Backdate deadline to 1 hour ago
  const turnPath = path.join(sandbox, 'state', 'turn.json');
  const expired = JSON.parse(fs.readFileSync(turnPath, 'utf8'));
  expired.deadline_at = new Date(Date.now() - 3600 * 1000).toISOString();
  fs.writeFileSync(turnPath, JSON.stringify(expired, null, 2));
  const wRes = checkTimeout({ root: sandbox });
  assert.equal(wRes.skipped, true);
  assert.equal(wRes.skippedPlayer, 'leo');
  assert.equal(wRes.nextPlayer, 'henry');
  console.log('   Watchdog PASS');

  // Keep a clean sample copy path printed out or clean up temp dir
  fs.rmSync(sandbox, { recursive: true, force: true });
  console.log('\nALL TESTS PASSED!');
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
