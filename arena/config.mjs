import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function getRoot() {
  return process.env.CORPSE_ARENA_ROOT
    ? path.resolve(process.env.CORPSE_ARENA_ROOT)
    : path.resolve(__dirname, '..');
}

export function paths(root = getRoot()) {
  return {
    root,
    roster: path.join(root, 'roster.json'),
    turn: path.join(root, 'state', 'turn.json'),
    lastError: path.join(root, 'state', 'last-error.json'),
    budget: path.join(root, 'state', 'budget.json'),
    inboxDir: path.join(root, 'inbox'),
    inboxHtml: path.join(root, 'inbox', 'current.html'),
    inboxClue: path.join(root, 'inbox', 'clue.png'),
    chainsDir: path.join(root, 'chains'),
    docsDir: path.join(root, 'docs'),
  };
}

export function readJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function loadRoster(root = getRoot()) {
  const p = paths(root).roster;
  const roster = readJson(p);
  if (!roster || !Array.isArray(roster.players) || roster.players.length < 2) {
    throw new Error(`Invalid or missing roster.json at ${p}`);
  }
  return roster;
}

export function resolvePlayer(roster, identifier) {
  if (!identifier) return null;
  const needle = String(identifier).trim().toLowerCase();
  return (
    roster.players.find(
      (p) =>
        p.id.toLowerCase() === needle ||
        (p.github && p.github.toLowerCase() === needle) ||
        (p.name && p.name.toLowerCase() === needle)
    ) || null
  );
}

export function nextPlayer(roster, currentPlayerId, offset = 1) {
  const idx = roster.players.findIndex((p) => p.id === currentPlayerId);
  if (idx === -1) return roster.players[0];
  return roster.players[(idx + offset) % roster.players.length];
}

export function pagesBaseUrl(roster) {
  if (process.env.PAGES_BASE_URL) {
    return process.env.PAGES_BASE_URL.replace(/\/$/, '');
  }
  if (roster.org && roster.repo) {
    return `https://${roster.org.toLowerCase()}.github.io/${roster.repo}`;
  }
  return '';
}
