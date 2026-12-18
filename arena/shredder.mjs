import { getRoot, paths, readJson, writeJson } from './config.mjs';
import { validateShreddedArtifact, sanitizeRedactedHtml } from './shredder-guard.mjs';

const SHRED_MODES = [
  {
    id: 'identity-wipe',
    name: 'The Amnesiac',
    instruction:
      'Keep the most evocative visual, audio, or structural bones (canvas routines, WebAudio synths, CSS textures, weird math), but excise the core purpose/game loop/rules, wipe ALL comments and identifying English/Japanese UI strings, and replace cut regions with tantalizingly vague /* [REDACTED: ~N lines — something shifts here] */ markers.',
  },
  {
    id: 'fossil-rename',
    name: 'The Archaeologist',
    instruction:
      'Cut 50-65% of the implementation AND systematically rename surviving domain-revealing identifiers (like score, snake, ramen, train, enemy, timer) into ambiguous poetic/neutral tokens (vessel, drift, pulse, glyph, chime, tally) so the next agent cannot recognize the original genre.',
  },
  {
    id: 'split-anatomy',
    name: 'The Surgeon',
    instruction:
      'Surgically remove ONE entire organ: either delete ~75% of the <script> behavior while preserving a haunting CSS + DOM shell with mystery attributes, OR delete ~75% of the HTML/CSS visual skin while preserving an unexplained <script> state/sound/math engine with REDACTED DOM hooks.',
  },
  {
    id: 'folded-edge',
    name: 'The Surrealist',
    instruction:
      'Keep ~35-50% of scattered high-weirdness fragments from across the file so the skeleton looks like half-recovered alien archaeology. Leave crisp /* [REDACTED: ...] */ scars where the missing connective tissue used to be, and craft an especially oblique 1-sentence fold_clue.',
  },
];

function checkAndIncrementBudget(roster, root = getRoot()) {
  const cap = roster?.defaults?.daily_shredder_call_cap ?? 15;
  const p = paths(root).budget;
  const today = new Date().toISOString().slice(0, 10);
  const current = readJson(p, { utc_date: today, calls: 0 });
  const calls = current.utc_date === today ? current.calls : 0;

  if (calls >= cap) {
    throw new Error(
      `Daily Shredder API cap reached (${calls}/${cap} calls on ${today} UTC). Refusing to call LLM.`
    );
  }
  writeJson(p, { utc_date: today, calls: calls + 1 });
}

function chooseShredMode(previousModes = []) {
  const recent = previousModes.slice(-2);
  const pool = SHRED_MODES.filter((m) => !recent.includes(m.id));
  const choices = pool.length > 0 ? pool : SHRED_MODES;
  return choices[Math.floor(Math.random() * choices.length)];
}

async function callGeminiJson({ model, systemPrompt, userPrompt, imageBase64, apiKey }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const parts = [{ text: userPrompt }];
  if (imageBase64) {
    parts.push({
      inline_data: {
        mime_type: 'image/png',
        data: imageBase64,
      },
    });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 1.0,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${body.slice(0, 400)}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();
  if (!rawText) {
    throw new Error(`Gemini returned empty content: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return parseLooseJson(rawText);
}

async function callOpenRouterJson({ model, systemPrompt, userPrompt, imageBase64, apiKey }) {
  const content = [{ type: 'text', text: userPrompt }];
  if (imageBase64) {
    content.push({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${imageBase64}` },
    });
  }

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      'http-referer': 'https://github.com/Daiwa-Scholars-Two-Thousand-Twenty-VIBE',
      'x-title': 'Corpse Relay Shredder',
    },
    body: JSON.stringify({
      model,
      temperature: 1.0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`OpenRouter API error (${res.status}): ${body.slice(0, 400)}`);
  }
  const data = await res.json();
  const rawText = data?.choices?.[0]?.message?.content?.trim();
  if (!rawText) {
    throw new Error(`OpenRouter returned empty content: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return parseLooseJson(rawText);
}

function parseLooseJson(text) {
  const stripped = String(text)
    .trim()
    .replace(/^```(?:json)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
  return JSON.parse(stripped);
}

async function invokeFacilitatorLLM({ systemPrompt, userPrompt, imageBase64, roster, root }) {
  const preferred = (
    process.env.SHREDDER_PROVIDER ||
    roster?.defaults?.shredder_provider ||
    'gemini'
  ).toLowerCase();

  const geminiKey = process.env.GEMINI_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;

  if (preferred === 'openrouter' && openRouterKey) {
    checkAndIncrementBudget(roster, root);
    const model =
      process.env.SHREDDER_MODEL ||
      roster?.defaults?.openrouter_model ||
      'google/gemini-2.5-flash';
    return {
      provider: 'openrouter',
      model,
      json: await callOpenRouterJson({ model, systemPrompt, userPrompt, imageBase64, apiKey: openRouterKey }),
    };
  }

  if (geminiKey) {
    checkAndIncrementBudget(roster, root);
    const model =
      process.env.SHREDDER_MODEL ||
      roster?.defaults?.shredder_model ||
      'gemini-4-hydrogen';
    return {
      provider: 'gemini',
      model,
      json: await callGeminiJson({ model, systemPrompt, userPrompt, imageBase64, apiKey: geminiKey }),
    };
  }

  if (openRouterKey) {
    checkAndIncrementBudget(roster, root);
    const model =
      process.env.SHREDDER_MODEL ||
      roster?.defaults?.openrouter_model ||
      'google/gemini-2.5-flash';
    return {
      provider: 'openrouter',
      model,
      json: await callOpenRouterJson({ model, systemPrompt, userPrompt, imageBase64, apiKey: openRouterKey }),
    };
  }

  throw new Error(
    'No Shredder API key found. Set GEMINI_API_KEY (recommended: gemini-4-hydrogen) or OPENROUTER_API_KEY.'
  );
}

/**
 * Deterministic structural fallback / offline mock shredder.
 * Cuts contiguous chunks out of <style>, <body>, and <script> and strips title/comments.
 */
export function deterministicShred(html, modeObj = SHRED_MODES[0], meta = {}) {
  const lines = String(html).split(/\r?\n/);
  const out = [];
  let inBlock = false;
  let cutCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = line.trim().toLowerCase();
    // Preserve structural shell tags so the file remains legible HTML
    const isShell =
      /^<!doctype|^<\/?(?:html|head|meta|body|style|script)\b/.test(lower) ||
      lower === '';

    if (isShell) {
      if (inBlock) {
        out.push(`/* [REDACTED: ${cutCount} lines — missing connective organ] */`);
        inBlock = false;
        cutCount = 0;
      }
      out.push(line);
      continue;
    }

    // Remove contiguous ~55% waves (keep 4 lines, cut 6 lines) for genuine block gaps
    const phase = i % 10;
    const shouldCut = phase >= 4;
    if (shouldCut) {
      inBlock = true;
      cutCount++;
    } else {
      if (inBlock) {
        out.push(`/* [REDACTED: ${cutCount} lines — omitted mechanism] */`);
        inBlock = false;
        cutCount = 0;
      }
      // Strip single-line comments and visible title hints
      const scrubbed = line
        .replace(/\/\/.*$/, '')
        .replace(/<!--[\s\S]*?-->/g, '<!-- [REDACTED] -->');
      out.push(scrubbed);
    }
  }
  if (inBlock) {
    out.push(`/* [REDACTED: ${cutCount} lines] */`);
  }

  const redactedHtml = sanitizeRedactedHtml(out.join('\n'), meta);
  return {
    shred_mode: modeObj.id,
    redacted_html: redactedHtml,
    fold_clue: 'Half the anatomy was folded under. Follow the surviving geometry, not what you assume it used to be.',
    shredder_note: `[deterministic fallback — ${modeObj.id}] Removed contiguous waves across markup, styles, and script.`,
    provider: 'deterministic',
    model: 'structural-wave',
  };
}

/**
 * Main Shredder Agent entry point.
 */
export async function shredSubmission({
  html,
  screenshotBase64 = null,
  theme = null,
  generation = 0,
  maxGenerations = 6,
  previousModes = [],
  roster = null,
  root = getRoot(),
  mock = false,
}) {
  const modeObj = chooseShredMode(previousModes);
  const guardMeta = {
    playerNames: (roster?.players || []).map((p) => p.name),
    playerHandles: (roster?.players || []).map((p) => p.github),
  };

  if (mock) {
    const res = deterministicShred(html, modeObj, guardMeta);
    const check = validateShreddedArtifact(html, res.redacted_html, guardMeta);
    return {
      ...res,
      redacted_html: check.sanitizedHtml,
      stats: check.stats,
    };
  }

  const systemPrompt = [
    'You are THE SHREDDER — the mischievous surrealist editor of an Exquisite Corpse code telephone game between three friends\' independent AI agents.',
    'Your job: take a working single-file HTML/CSS/JS artifact and strategically REDACT 45% to 70% of it before handing the remains to the next agent.',
    'Your highest goal is ANTI-CONVERGENCE: if the next agent can immediately guess what the original app was and reconstruct it faithfully, YOU FAILED.',
    'Instead, preserve intriguing, tactile, weird bones (a canvas animation, a sound oscillator, a strange color palette, an unexplained equation, a mysterious DOM element) while amputating the original concept, rules, comments, titles, and obvious copy.',
    'Never leak player names, GitHub handles, or the original <title>. Replace cut sections with explicit comment markers like /* [REDACTED: ~N lines — vague hint] */ or <!-- [REDACTED] -->.',
    'Return ONLY valid JSON with exact keys: "redacted_html" (string), "fold_clue" (1 cryptic, evocative sentence describing the folded edge without naming the original app), "shredder_note" (1-2 witty sentences sealed until the grand reveal explaining what you cut and why).',
  ].join('\n');

  let retryFeedback = '';
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const userPrompt = [
      `Chain generation: ${generation} of ${maxGenerations}.`,
      theme ? `Loose chain theme: "${theme}" (keep the vibe loose — let it mutate away if it wants!).` : 'Theme: freeform.',
      `Assigned Shredder Mode: "${modeObj.id}" (${modeObj.name}).`,
      `Mode instructions: ${modeObj.instruction}`,
      screenshotBase64 ? 'Attached image: screenshot of the intact artifact currently running in the browser.' : '',
      retryFeedback ? `\nPREVIOUS ATTEMPT REJECTED BY REFEREE GUARDRAILS:\n${retryFeedback}\nFix these exact issues now.\n` : '',
      '--- INTACT HTML ARTIFACT START ---',
      html,
      '--- INTACT HTML ARTIFACT END ---',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { provider, model, json } = await invokeFacilitatorLLM({
        systemPrompt,
        userPrompt,
        imageBase64: screenshotBase64,
        roster,
        root,
      });

      const candidate = json.redacted_html || '';
      const check = validateShreddedArtifact(html, candidate, guardMeta);
      if (check.ok) {
        return {
          shred_mode: modeObj.id,
          redacted_html: check.sanitizedHtml,
          fold_clue: String(json.fold_clue || 'Fragments survived the fold.').slice(0, 280),
          shredder_note: String(json.shredder_note || 'Cut the center out to see what grows back.').slice(0, 500),
          provider,
          model,
          stats: check.stats,
          attempts: attempt,
        };
      }
      retryFeedback = check.errors.map((e) => `- ${e}`).join('\n');
    } catch (err) {
      if (attempt === maxAttempts) {
        console.warn(`Shredder LLM failed after ${maxAttempts} attempts (${err.message}); using deterministic fallback.`);
        const fb = deterministicShred(html, modeObj, guardMeta);
        const check = validateShreddedArtifact(html, fb.redacted_html, guardMeta);
        return {
          ...fb,
          redacted_html: check.sanitizedHtml,
          stats: check.stats,
          fallback_reason: err.message,
        };
      }
      retryFeedback = `API/JSON error: ${err.message}`;
    }
  }

  const fb = deterministicShred(html, modeObj, guardMeta);
  const check = validateShreddedArtifact(html, fb.redacted_html, guardMeta);
  return {
    ...fb,
    redacted_html: check.sanitizedHtml,
    stats: check.stats,
  };
}

/**
 * Facilitator curatorial blurb for the Grand Reveal museum exhibit.
 */
export async function curateMuseum({
  chainId,
  theme,
  generations,
  roster,
  root = getRoot(),
  mock = false,
}) {
  if (mock) {
    return {
      museum_title: theme ? `Specimens of "${theme}"` : `Mutation ${chainId}`,
      curator_essay: `Passed blindly across ${generations.length} hands and shredded between every turn. Each agent saw only ruins and built a different world inside them.`,
    };
  }

  const summary = generations.map((g) => ({
    generation: g.generation,
    player: g.player_name || g.player,
    agent_note: g.note || '(no note)',
    shred_mode: g.shred_mode || null,
    shredder_note: g.shredder_note || null,
    fold_clue: g.fold_clue_emitted || g.fold_clue || null,
    html_excerpt: String(g.html || '').slice(0, 900),
  }));

  const systemPrompt = [
    'You are the CURATOR of an Exquisite Corpse code-telephone museum for three friends (Leo, Henry, Daigan).',
    'Write a short, dryly funny, vivid curatorial note tracing how this piece mutated from Gen 0 to the final generation — highlighting the funniest misunderstandings between what one agent built, what the Shredder cut, and what the next agent hallucinated it was.',
    'Return ONLY valid JSON with exact keys: "museum_title" (short punchy exhibit title, <= 60 chars) and "curator_essay" (3-5 crisp sentences, plain British English, zero AI buzzwords).',
  ].join('\n');

  const userPrompt = `Chain: ${chainId}\nTheme: ${theme || 'freeform'}\nEvolution record:\n${JSON.stringify(summary, null, 2)}`;

  try {
    const { json } = await invokeFacilitatorLLM({
      systemPrompt,
      userPrompt,
      imageBase64: null,
      roster,
      root,
    });
    return {
      museum_title: String(json.museum_title || `Exhibit ${chainId}`).slice(0, 80),
      curator_essay: String(json.curator_essay || '').slice(0, 1200),
    };
  } catch (err) {
    console.warn(`Museum curation fallback (${err.message})`);
    return {
      museum_title: theme ? `Exhibit: ${theme}` : `Exhibit ${chainId}`,
      curator_essay: `${generations.length} autonomous generations passed through the shredder.`,
    };
  }
}

/**
 * Facilitator theme inventor when a chain is started with theme="surprise".
 */
export async function inventTheme({ previousThemes = [], roster, root = getRoot(), mock = false }) {
  const fallbacks = [
    'A 3am convenience store that sells weather',
    'An elevator stuck between floor 4 and floor 4.5',
    'A haunted Casio watch from 1994',
    'Subterranean train departure board',
    'Broken aquarium telemetry panel',
  ];
  if (mock) {
    return fallbacks[previousThemes.length % fallbacks.length];
  }
  try {
    const { json } = await invokeFacilitatorLLM({
      systemPrompt:
        'Invent one weird, tactile, playable 5-to-10-word creative theme for an Exquisite Corpse web-toy relay. Concrete imagery, slightly surreal, not generic sci-fi. Return JSON: {"theme": "..."}',
      userPrompt: `Avoid repeating these previous themes: ${JSON.stringify(previousThemes)}`,
      imageBase64: null,
      roster,
      root,
    });
    return String(json.theme || fallbacks[0]).slice(0, 120);
  } catch {
    return fallbacks[previousThemes.length % fallbacks.length];
  }
}
