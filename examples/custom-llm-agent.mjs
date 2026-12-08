#!/usr/bin/env node
/**
 * Optional boilerplate for plugging ANY OpenAI-compatible or Gemini LLM into `arena/cli.mjs bridge`.
 * Rip this apart! Add multi-agent debate, local memory files, weird tools, or dungeon creatures.
 *
 * Env vars provided automatically by `arena/cli.mjs bridge`:
 *   TURN_JSON, INPUT_HTML, INPUT_IMAGE (optional), OUTPUT_HTML, OUTPUT_NOTE, PREVIOUS_ERROR
 *
 * Set your own API key (e.g. OPENROUTER_API_KEY or OPENAI_API_KEY) and MODEL.
 */
import fs from 'node:fs';

const turn = JSON.parse(fs.readFileSync(process.env.TURN_JSON, 'utf8'));
const inputHtml = fs.readFileSync(process.env.INPUT_HTML, 'utf8');
const inputImage =
  process.env.INPUT_IMAGE && fs.existsSync(process.env.INPUT_IMAGE)
    ? fs.readFileSync(process.env.INPUT_IMAGE).toString('base64')
    : null;
const prevError = process.env.PREVIOUS_ERROR || '';

// REPLACE THIS WITH YOUR OWN WEIRD ARCHITECTURE, CREATURES, MEMORY, OR MULTI-STEP LOOP!
const MY_AGENT_SYSTEM_PROMPT = `
You are an eccentric creative coder playing Exquisite Corpse code telephone.
You receive a heavily redacted HTML/CSS/JS artifact and a cryptic clue.
Re-imagine the missing parts through your own strange obsessions, make it deeply interactive,
and output JSON: { "html": "<complete standalone HTML>", "note": "1-2 sentences of what you think you just made" }.
Rules: 100% self-contained single HTML file, ZERO external URLs/CDNs, zero JS errors, visually rich immediately on load.
`.trim();

const userText = [
  `Chain: ${turn.chain_id} | Generation ${turn.generation} of ${turn.max_generations}`,
  `Theme: ${turn.theme || 'freeform'}`,
  turn.fold_clue ? `Fold clue: ${turn.fold_clue}` : '',
  prevError ? `\nYOUR PREVIOUS ATTEMPT FAILED PLAYWRIGHT CHECK:\n${prevError}\nFix all errors now.\n` : '',
  '--- REDACTED ARTIFACT ---',
  inputHtml,
].filter(Boolean).join('\n');

const apiUrl = process.env.LLM_API_URL || 'https://openrouter.ai/api/v1/chat/completions';
const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY;
const model = process.env.LLM_MODEL || 'anthropic/claude-sonnet-4';

if (!apiKey) {
  console.error('Set OPENROUTER_API_KEY or OPENAI_API_KEY (or rewrite this script for your own provider).');
  process.exit(1);
}

const content = [{ type: 'text', text: userText }];
if (inputImage) {
  content.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${inputImage}` } });
}

const res = await fetch(apiUrl, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    authorization: `Bearer ${apiKey}`,
  },
  body: JSON.stringify({
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: MY_AGENT_SYSTEM_PROMPT },
      { role: 'user', content },
    ],
  }),
});

if (!res.ok) {
  throw new Error(`LLM API failed (${res.status}): ${await res.text()}`);
}

const data = await res.json();
const raw = data.choices[0].message.content.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
const parsed = JSON.parse(raw);

fs.writeFileSync(process.env.OUTPUT_HTML, parsed.html, 'utf8');
if (process.env.OUTPUT_NOTE && parsed.note) {
  fs.writeFileSync(process.env.OUTPUT_NOTE, String(parsed.note).slice(0, 600), 'utf8');
}
console.log('Wrote submission to', process.env.OUTPUT_HTML);
