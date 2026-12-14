// Relay state lives in .private/relay-state.json, which git ignores: it holds the
// owner's chat id, polling offsets and the questions waiting for an answer.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function statePath(vault) {
  return path.join(vault, '.private', 'relay-state.json');
}

export function emptyState() {
  return {
    telegram: {},
    whatsapp: {},
    mock: {},
    active: null,
    history: [],
    sendLog: [],
  };
}

export function loadState(vault) {
  const file = statePath(vault);
  if (!fs.existsSync(file)) return emptyState();
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`.private/relay-state.json is damaged and can't be read (${e.message}). It holds the linked chat and the open questions: fix the file by hand, or rename it to relay-state.broken.json and run "node modules/messaging/relay.mjs connect" again.`);
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error('.private/relay-state.json does not hold relay state. Rename it to relay-state.broken.json and run "node modules/messaging/relay.mjs connect" again.');
  }
  return { ...emptyState(), ...saved };
}

export function saveState(vault, state) {
  const file = statePath(vault);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** A short fingerprint of some settings, to tell whether a link or a test result still belongs to them. Never the values. */
export function fingerprint(values) {
  return crypto.createHash('sha256').update(values.map((v) => String(v ?? '')).join('\u0000')).digest('hex').slice(0, 16);
}
