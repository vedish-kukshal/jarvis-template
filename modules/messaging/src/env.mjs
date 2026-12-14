// Loads settings for the relay: .env.local and .env in the vault root (git ignores
// both; the setup page writes .env.local) and 06_Metadata/config.json. Values already
// in the process environment win, then .env.local, then .env.

import fs from 'node:fs';
import path from 'node:path';

export function parseDotEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(' #');
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    out[key] = value;
  }
  return out;
}

export function loadEnv(vault, processEnv = process.env) {
  const merged = {};
  for (const name of ['.env', '.env.local']) {
    const file = path.join(vault, name);
    if (fs.existsSync(file)) Object.assign(merged, parseDotEnv(fs.readFileSync(file, 'utf8')));
  }
  for (const [k, v] of Object.entries(processEnv)) if (v !== undefined && v !== '') merged[k] = v;
  return merged;
}

export function loadConfig(vault) {
  const file = path.join(vault, '06_Metadata', 'config.json');
  const defaults = {
    productName: 'Jarvis',
    assistantName: 'Jarvis',
    timezone: '',
    relay: { backend: 'telegram', maxSendsPerHour: 30, minSecondsBetweenSends: 1.5 },
  };
  if (!fs.existsSync(file)) return defaults;
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`06_Metadata/config.json isn't valid JSON (${e.message}): fix it, or copy it again from the template.`);
  }
  return { ...defaults, ...cfg, relay: { ...defaults.relay, ...(cfg.relay || {}) } };
}
