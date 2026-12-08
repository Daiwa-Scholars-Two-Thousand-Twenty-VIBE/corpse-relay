import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

const CANDIDATE_BROWSERS = [
  process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  // macOS — Brave first (user preference), then Chrome / Edge
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  // Linux CI / desktop fallbacks
  '/usr/bin/brave-browser',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean);

export function findBrowserExecutable() {
  for (const candidate of CANDIDATE_BROWSERS) {
    if (fs.existsSync(candidate)) return candidate;
  }
  // Return undefined to let Playwright use its bundled Chromium (e.g. in GitHub Actions)
  return undefined;
}

const SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "worker-src blob:",
  "frame-src 'none'",
].join('; ');

function startLocalSandboxServer(html) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/' || req.url?.startsWith('/?')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': SANDBOX_CSP,
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(html);
      } else {
        res.writeHead(404);
        res.end('Not found in offline sandbox');
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function analyzeScreenshotBlankness(context, pngBuffer) {
  const helper = await context.newPage();
  try {
    const dataUrl = `data:image/png;base64,${pngBuffer.toString('base64')}`;
    return await helper.evaluate(async (src) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = src;
      });
      const w = 160;
      const h = 100;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;

      const buckets = new Set();
      let sumL = 0;
      let sumL2 = 0;
      const n = w * h;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        // Quantize to 16-level RGB buckets to detect distinct visual regions
        buckets.add(`${r >> 4},${g >> 4},${b >> 4}`);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        sumL += lum;
        sumL2 += lum * lum;
      }
      const mean = sumL / n;
      const variance = Math.max(0, sumL2 / n - mean * mean);
      const stdDev = Math.sqrt(variance);
      return {
        distinctBuckets: buckets.size,
        luminanceStdDev: Number(stdDev.toFixed(2)),
        luminanceMean: Number(mean.toFixed(1)),
      };
    }, dataUrl);
  } finally {
    await helper.close();
  }
}

/**
 * Verify a standalone HTML artifact inside an offline, CSP-enforced Playwright sandbox.
 * Returns console/runtime errors, visual coverage stats, full screenshot, and a cropped
 * 16% "folded edge" strip for Exquisite Corpse handoffs.
 */
export async function verifySubmission(html, options = {}) {
  const maxBytes = options.maxBytes ?? 262144;
  const viewport = options.viewport ?? { width: 1280, height: 800 };
  const settleMs = options.settleMs ?? 1100;

  const errors = [];
  const warnings = [];
  const blockedUrls = [];

  if (typeof html !== 'string' || html.trim().length < 40) {
    return {
      ok: false,
      errors: ['Submission HTML is empty or too short (minimum 40 characters).'],
      warnings,
      blockedUrls,
      stats: null,
      screenshotBase64: null,
      clueBase64: null,
    };
  }

  const byteLength = Buffer.byteLength(html, 'utf8');
  if (byteLength > maxBytes) {
    return {
      ok: false,
      errors: [`Submission exceeds max size (${byteLength} bytes > ${maxBytes} bytes).`],
      warnings,
      blockedUrls,
      stats: { byteLength },
      screenshotBase64: null,
      clueBase64: null,
    };
  }

  if (!/<(?:!doctype|html|body|canvas|svg|div|style|script)/i.test(html)) {
    return {
      ok: false,
      errors: ['Submission does not appear to contain valid HTML markup.'],
      warnings,
      blockedUrls,
      stats: { byteLength },
      screenshotBase64: null,
      clueBase64: null,
    };
  }

  const { server, port } = await startLocalSandboxServer(html);
  const baseUrl = `http://127.0.0.1:${port}/`;
  const executablePath = findBrowserExecutable();

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--autoplay-policy=no-user-gesture-required',
      ],
    });

    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      bypassCSP: false,
    });

    const page = await context.newPage();

    // Block all outbound network requests — artifacts must be 100% self-contained
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:')) {
        return route.continue();
      }
      blockedUrls.push(url);
      return route.abort('blockedbyclient');
    });

    page.on('pageerror', (err) => {
      errors.push(`Uncaught JS error: ${err.message}`);
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Don't double-fail on blocked external requests unless fatal; record them cleanly
        if (/ERR_BLOCKED_BY_CLIENT|Content Security Policy/i.test(text)) {
          warnings.push(`Blocked external/CSP request: ${text}`);
          const urlMatch = text.match(/https?:\/\/[^\s'"]+/i);
          if (urlMatch) blockedUrls.push(urlMatch[0]);
        } else {
          errors.push(`Console error: ${text}`);
        }
      }
    });

    page.on('dialog', async (dialog) => {
      warnings.push(`Auto-dismissed blocking dialog (${dialog.type()}): ${dialog.message()}`);
      await dialog.dismiss();
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 8000 });
    await page.waitForTimeout(settleMs);

    // Gentle interaction probe: click center + Space key to ensure interactive code doesn't immediately throw
    try {
      await page.mouse.click(Math.floor(viewport.width / 2), Math.floor(viewport.height / 2));
      await page.keyboard.press('Space');
      await page.waitForTimeout(450);
    } catch (interactionErr) {
      warnings.push(`Interaction probe note: ${interactionErr.message}`);
    }

    const domStats = await page.evaluate(() => {
      const body = document.body;
      const textLen = (body?.innerText || '').trim().length;
      const canvases = document.querySelectorAll('canvas').length;
      const svgs = document.querySelectorAll('svg').length;
      const elements = document.querySelectorAll('body *').length;
      return { textLen, canvases, svgs, elements };
    });

    const fullPng = await page.screenshot({ type: 'png', animations: 'allow' });
    const visualStats = await analyzeScreenshotBlankness(context, fullPng);

    // Pick a 16% edge strip ("the folded bit of paper") — try bottom, right, top, left and pick the liveliest strip!
    const strips = [
      { edge: 'bottom', clip: { x: 0, y: Math.floor(viewport.height * 0.82), width: viewport.width, height: Math.floor(viewport.height * 0.18) } },
      { edge: 'top', clip: { x: 0, y: 0, width: viewport.width, height: Math.floor(viewport.height * 0.18) } },
      { edge: 'right', clip: { x: Math.floor(viewport.width * 0.82), y: 0, width: Math.floor(viewport.width * 0.18), height: viewport.height } },
      { edge: 'left', clip: { x: 0, y: 0, width: Math.floor(viewport.width * 0.18), height: viewport.height } },
    ];
    let bestStrip = { edge: 'bottom', png: null, score: -1 };
    for (const s of strips) {
      const png = await page.screenshot({ type: 'png', clip: s.clip });
      const st = await analyzeScreenshotBlankness(context, png);
      const score = st.distinctBuckets + st.luminanceStdDev;
      if (score > bestStrip.score) {
        bestStrip = { edge: s.edge, png, score };
      }
    }

    if (visualStats.distinctBuckets <= 1 && visualStats.luminanceStdDev < 0.5) {
      errors.push(
        'Rendered page appears completely blank (solid uniform color across the entire viewport).'
      );
    }

    if (blockedUrls.length > 0) {
      warnings.push(
        `Blocked ${blockedUrls.length} external network request(s); submissions must be 100% self-contained.`
      );
    }

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      blockedUrls: [...new Set(blockedUrls)].slice(0, 10),
      stats: {
        byteLength,
        browser: executablePath ? executablePath.split('/').pop() : 'playwright-chromium',
        ...domStats,
        ...visualStats,
        foldEdge: bestStrip.edge,
      },
      screenshotBase64: fullPng.toString('base64'),
      clueBase64: bestStrip.png ? bestStrip.png.toString('base64') : null,
    };
  } catch (err) {
    errors.push(`Sandbox execution failure: ${err.message}`);
    return {
      ok: false,
      errors,
      warnings,
      blockedUrls,
      stats: { byteLength },
      screenshotBase64: null,
      clueBase64: null,
    };
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
