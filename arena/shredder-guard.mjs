/**
 * Deterministic guardrails around the Shredder agent.
 * Ensures every redaction actually cuts enough conceptual substance (so agents
 * don't converge back to the original app) while preserving real structural
 * fragments to bounce off, and prevents title / player-identity leaks.
 */

const BOILERPLATE_LINES = new Set([
  '<!doctype html>',
  '<html>',
  '</html>',
  '<head>',
  '</head>',
  '<body>',
  '</body>',
  '<style>',
  '</style>',
  '<script>',
  '</script>',
  '{',
  '}',
  '});',
  ');',
]);

export function extractTitle(html) {
  const m = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].trim() : '';
}

function meaningfulLines(html) {
  return String(html)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => {
      if (line.length < 3) return false;
      if (BOILERPLATE_LINES.has(line.toLowerCase())) return false;
      if (/redacted/i.test(line)) return false;
      return true;
    });
}

function codeTokens(html) {
  const cleaned = String(html)
    .replace(/\/\*[\s\S]*?REDACTED[\s\S]*?\*\//gi, ' ')
    .replace(/<!--[\s\S]*?REDACTED[\s\S]*?-->/gi, ' ')
    .replace(/\/\/[^\n]*REDACTED[^\n]*/gi, ' ');
  return cleaned.match(/[A-Za-z_][A-Za-z0-9_]{2,}|\d+(?:\.\d+)?/g) || [];
}

function tokenNgramOverlap(origTokens, redTokens, n = 3) {
  if (origTokens.length < n) return 0;
  const origCounts = new Map();
  for (let i = 0; i <= origTokens.length - n; i++) {
    const gram = origTokens.slice(i, i + n).join(' ');
    origCounts.set(gram, (origCounts.get(gram) || 0) + 1);
  }
  let matched = 0;
  const total = origTokens.length - n + 1;
  for (let i = 0; i <= redTokens.length - n; i++) {
    const gram = redTokens.slice(i, i + n).join(' ');
    const left = origCounts.get(gram) || 0;
    if (left > 0) {
      matched++;
      origCounts.set(gram, left - 1);
    }
  }
  return matched / total;
}

export function computeRedactionStats(originalHtml, redactedHtml) {
  const origLines = meaningfulLines(originalHtml);
  const redLines = meaningfulLines(redactedHtml);

  const redSet = new Map();
  for (const l of redLines) redSet.set(l, (redSet.get(l) || 0) + 1);

  let survivingLines = 0;
  for (const l of origLines) {
    const count = redSet.get(l) || 0;
    if (count > 0) {
      survivingLines++;
      redSet.set(l, count - 1);
    }
  }

  const lineSurvival = origLines.length > 0 ? survivingLines / origLines.length : 0;
  const ngramSurvival = tokenNgramOverlap(codeTokens(originalHtml), codeTokens(redactedHtml), 3);

  // Blend line survival and 3-gram code survival so renaming identifiers also counts as meaningful drift.
  const effectiveSurvival = Math.min(1, lineSurvival * 0.5 + ngramSurvival * 0.5);
  const redactionRatio = 1 - effectiveSurvival;

  const markerMatches =
    String(redactedHtml).match(/(?:\/\*|\/\/|<!--)[^\n]*REDACTED/gi) || [];

  return {
    originalMeaningfulLines: origLines.length,
    redactedMeaningfulLines: redLines.length,
    lineSurvival: Number(lineSurvival.toFixed(3)),
    ngramSurvival: Number(ngramSurvival.toFixed(3)),
    effectiveSurvival: Number(effectiveSurvival.toFixed(3)),
    redactionRatio: Number(redactionRatio.toFixed(3)),
    redactedMarkerCount: markerMatches.length,
    originalBytes: Buffer.byteLength(String(originalHtml), 'utf8'),
    redactedBytes: Buffer.byteLength(String(redactedHtml), 'utf8'),
  };
}

export function sanitizeRedactedHtml(redactedHtml, meta = {}) {
  let out = String(redactedHtml).trim();
  // Strip accidental markdown code fences if an LLM wrapped its output
  out = out.replace(/^```(?:html)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();

  // Force neutral title so original app name never leaks
  if (/<title[^>]*>[\s\S]*?<\/title>/i.test(out)) {
    out = out.replace(/<title[^>]*>[\s\S]*?<\/title>/i, '<title>[REDACTED]</title>');
  }

  // Scrub player names or GitHub handles if accidentally echoed
  const leaks = [...(meta.playerHandles || []), ...(meta.playerNames || [])]
    .filter((s) => s && s.length >= 3);
  for (const term of leaks) {
    const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    out = out.replace(re, '[REDACTED]');
  }

  return out;
}

export function validateShreddedArtifact(originalHtml, redactedHtml, meta = {}) {
  const errors = [];
  const clean = sanitizeRedactedHtml(redactedHtml, meta);
  const stats = computeRedactionStats(originalHtml, clean);

  const minRedaction = meta.minRedaction ?? 0.38;
  const maxRedaction = meta.maxRedaction ?? 0.88;

  if (clean.length < 120) {
    errors.push(`Redacted output is too short (${clean.length} chars); must preserve enough structure to build on.`);
  }

  if (!/<(?:html|head|body|style|script|div|canvas|svg)/i.test(clean)) {
    errors.push('Redacted output does not look like an HTML fragment/document.');
  }

  if (stats.redactedMarkerCount < 1) {
    errors.push('Redacted output must include at least one explicit REDACTED comment marker (e.g. /* [REDACTED: ...] */ or <!-- [REDACTED] -->).');
  }

  if (stats.redactionRatio < minRedaction) {
    errors.push(
      `Not shredded enough: redactionRatio=${stats.redactionRatio} (need >= ${minRedaction}). Cut larger conceptual blocks or obscure identifying labels/symbols.`
    );
  }

  if (stats.redactionRatio > maxRedaction) {
    errors.push(
      `Over-shredded: redactionRatio=${stats.redactionRatio} (need <= ${maxRedaction}). Preserve a bit more interesting skeletal code/visuals so the next agent has real material to bounce off.`
    );
  }

  const origTitle = extractTitle(originalHtml);
  if (origTitle && origTitle.length >= 4 && !/redacted|untitled/i.test(origTitle)) {
    const escaped = origTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(escaped, 'i').test(clean)) {
      errors.push(`Leaked original title "${origTitle}" inside redacted output.`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    stats,
    sanitizedHtml: clean,
  };
}
