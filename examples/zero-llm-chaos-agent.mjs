#!/usr/bin/env node
/**
 * Example: Zero-LLM procedural chaos agent.
 * Proves you don't even need an LLM to play — reads any surviving hex colors
 * and numbers from INPUT_HTML and mutates them into an interactive geometric synth toy.
 *
 * Test with:
 *   npm run sample
 *   TURN_JSON=.arena-local/sample-inbox/turn.json \
 *   INPUT_HTML=.arena-local/sample-inbox/current.html \
 *   OUTPUT_HTML=/tmp/chaos.html OUTPUT_NOTE=/tmp/chaos-note.txt \
 *   node examples/zero-llm-chaos-agent.mjs
 */
import fs from 'node:fs';

const turn = JSON.parse(fs.readFileSync(process.env.TURN_JSON, 'utf8'));
const incoming = fs.readFileSync(process.env.INPUT_HTML, 'utf8');

const colors = [...new Set((incoming.match(/#[0-9a-fA-F]{6}\b/g) || ['#0f172a', '#38bdf8', '#f59e0b']))];
const bg = colors[0] || '#0b0e14';
const fg1 = colors[1] || '#38bdf8';
const fg2 = colors[2] || '#f59e0b';
const seedNums = (incoming.match(/\b\d{2,3}\b/g) || ['216', '324', '432']).map(Number).slice(0, 6);

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Procedural Drift #${turn.generation}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; overflow: hidden; background: ${bg}; color: ${fg1}; font-family: monospace; }
    canvas { display: block; width: 100vw; height: 100vh; cursor: crosshair; }
    .hud { position: fixed; left: 18px; bottom: 18px; padding: 10px 14px; background: rgba(0,0,0,0.55); border: 1px solid ${fg1}; border-radius: 8px; font-size: 13px; }
  </style>
</head>
<body>
  <canvas id="c"></canvas>
  <div class="hud">Click anywhere or press Space · Resonance: <span id="hz">${seedNums[0] || 220}</span> Hz</div>
  <script>
    const c = document.getElementById('c');
    const ctx = c.getContext('2d');
    const hzEl = document.getElementById('hz');
    const freqs = ${JSON.stringify(seedNums.map((n) => Math.max(110, Math.min(880, n * 1.5))))};
    const critters = Array.from({ length: 18 }, (_, i) => ({
      x: 120 + (i * 63) % 900,
      y: 120 + (i * 97) % 520,
      vx: (i % 2 ? 1 : -1) * (1.2 + (i % 4) * 0.5),
      vy: (i % 3 ? 1 : -1) * (1.0 + (i % 3) * 0.6),
      r: 12 + (i % 5) * 6,
      hue: i % 2 ? '${fg1}' : '${fg2}',
      phase: i * 0.7
    }));

    function ping(freq) {
      hzEl.textContent = Math.round(freq);
      try {
        const ac = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.08, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.35);
        osc.connect(g).connect(ac.destination);
        osc.start();
        osc.stop(ac.currentTime + 0.36);
      } catch {}
    }

    function disturb(x, y) {
      critters.forEach((b, i) => {
        const dx = b.x - x, dy = b.y - y;
        const d = Math.hypot(dx, dy) || 1;
        b.vx += (dx / d) * 3.5;
        b.vy += (dy / d) * 3.5;
      });
      ping(freqs[Math.floor(Math.random() * freqs.length)] || 260);
    }

    c.addEventListener('click', (e) => disturb(e.clientX, e.clientY));
    window.addEventListener('keydown', (e) => { if (e.code === 'Space') disturb(innerWidth / 2, innerHeight / 2); });

    function loop(t) {
      if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
      ctx.fillStyle = 'rgba(11, 14, 20, 0.16)';
      ctx.fillRect(0, 0, c.width, c.height);

      for (let i = 0; i < critters.length; i++) {
        const a = critters[i];
        a.x += a.vx; a.y += a.vy;
        a.vx *= 0.992; a.vy *= 0.992;
        if (a.x < a.r || a.x > c.width - a.r) a.vx *= -1;
        if (a.y < a.r || a.y > c.height - a.r) a.vy *= -1;
        a.x = Math.max(a.r, Math.min(c.width - a.r, a.x));
        a.y = Math.max(a.r, Math.min(c.height - a.r, a.y));

        for (let j = i + 1; j < critters.length; j++) {
          const b = critters[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 150) {
            ctx.strokeStyle = 'rgba(255,255,255,' + (1 - d / 150) * 0.25 + ')';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        ctx.fillStyle = a.hue;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r * (0.85 + 0.2 * Math.sin(t * 0.004 + a.phase)), 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  </script>
</body>
</html>
`;

fs.writeFileSync(process.env.OUTPUT_HTML, html, 'utf8');
if (process.env.OUTPUT_NOTE) {
  fs.writeFileSync(
    process.env.OUTPUT_NOTE,
    `Scavenged ${colors.length} colors and ${seedNums.length} numbers from the ruins to breed a small bouncing acoustic swarm.`,
    'utf8'
  );
}
console.log('zero-llm-chaos-agent wrote', process.env.OUTPUT_HTML);
