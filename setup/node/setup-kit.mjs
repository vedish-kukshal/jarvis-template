// Node helpers for the shared setup page. Copy this file unchanged; it has no dependencies.
//
//   isLocalRequest(req)        the request came from this computer, to a local address, from a local page
//   localRequestProblem(req)   the same check, as a plain sentence saying why it was refused, or null
//   writeEnvLocal(path, vals)  set keys in .env.local, keeping every other line and comment
//   readEnvFile(path)          the keys in an env file, as an object
//   applyEnv(vals, env)        put new values into process.env, for a live reload without a restart
//   mask(value)                the last 4 characters, for showing that a key is saved
//   isSecretName(name)         whether a variable holds a secret (KEY, TOKEN, SECRET, PASSWORD, PASSCODE, DSN, or PIN as a word)
//   publicValues(names, env)   what status may show for each variable: masked secrets, plain settings
//   readJsonBody(req)          a small JSON body, or an error with a plain sentence
//   serveSetupPage(req, res, dir)  serves index.html, setup.css and setup.js under /setup
//   sendJson(res, status, body)    JSON with no-store and nosniff

import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

// Refused whenever present: only a proxy or tunnel adds them.
const PROXY_HEADERS = ["forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip"];

// Next.js fills in X-Forwarded-For (the socket address), -Host (the Host header), -Proto and -Port on every
// request itself (next/dist/server/base-server.js), so those can't be refused outright. -For must be all
// loopback and -Host must be a local host; -Proto and -Port say nothing about who is asking and are ignored.
// A tunnel (ngrok, cloudflared) puts the real client address in X-Forwarded-For or CF-Connecting-IP, so it is still refused.
function isLoopbackAddress(value) {
  let a = value.trim();
  const bracketed = /^\[([^\]]*)\](?::\d+)?$/.exec(a);
  if (bracketed) a = bracketed[1];
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(a)) a = a.slice(0, a.lastIndexOf(":"));
  return /^127(\.\d{1,3}){3}$/.test(a) && a.split(".").every((n) => Number(n) <= 255) ||
    a === "::1" ||
    /^::ffff:127(\.\d{1,3}){3}$/i.test(a) && a.slice(7).split(".").every((n) => Number(n) <= 255);
}

/**
 * Why the request isn't from this computer, as one plain sentence, or null when it is. Checks the socket,
 * the Host and Origin headers (so a web page elsewhere can't get in with a DNS trick), proxy headers (a
 * tunnel such as cloudflared or ngrok forwards the internet to 127.0.0.1) and Sec-Fetch-Site.
 */
export function localRequestProblem(req) {
  const remote = req.socket?.remoteAddress ?? "";
  if (!LOOPBACK.has(remote)) return "This only opens on the computer running the app.";
  const host = String(req.headers?.host ?? "");
  if (!LOCAL_HOST.test(host)) return "This only opens at localhost or 127.0.0.1.";
  const proxied = PROXY_HEADERS.find((h) => req.headers?.[h] !== undefined);
  const via = "This request came through a tunnel or proxy, so it can't change setup. Open it on the computer running the app.";
  if (proxied) return via;
  const fwdFor = req.headers?.["x-forwarded-for"];
  if (fwdFor !== undefined && !String(fwdFor).split(",").every(isLoopbackAddress)) return via;
  const fwdHost = req.headers?.["x-forwarded-host"];
  if (fwdHost !== undefined && !LOCAL_HOST.test(String(fwdHost).trim())) return via;
  const site = req.headers?.["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") return "This request came from another site or port, so it can't change setup.";
  const origin = req.headers?.origin;
  if (origin && origin !== "null") {
    try {
      if (!LOCAL_HOST.test(new URL(origin).host)) return "This request came from another site, so it can't change setup.";
    } catch {
      return "This request came from another site, so it can't change setup.";
    }
  }
  return null;
}

/** True when the request came from this computer, directly, from the app's own page. See localRequestProblem for the reason when it isn't. */
export function isLocalRequest(req) {
  return localRequestProblem(req) === null;
}

export function isSecretName(name) {
  return /KEY|TOKEN|SECRET|PASSWORD|PASSCODE|DSN|(^|_)PIN(_|$)/i.test(name);
}

/** "…ab12": enough to recognise a key, never enough to use it. Short values show nothing at all. */
export function mask(value) {
  const v = String(value ?? "");
  if (!v) return "";
  return v.length >= 12 ? `…${v.slice(-4)}` : "…";
}

/** For status: secrets masked to their last 4 characters, plain settings (a model name) as they are. Unset names are left out. */
export function publicValues(names, env = process.env) {
  const out = {};
  for (const name of names) {
    const v = env[name];
    if (v) out[name] = isSecretName(name) ? mask(v) : v;
  }
  return out;
}

const NAME = /^[A-Z][A-Z0-9_]*$/;

const MAX_VALUE = 4096;

// Checked against @next/env (dotenv 16.3.1 + dotenv-expand): it expands $NAME and ${NAME} in every value,
// single-quoted ones too, so a value with that shape can't be saved and read back the same.
const EXPANDS = /\$\{?\w/;

/**
 * One value as it goes in the file, or null when no quoting reads back the same in dotenv, Python and
 * readEnvFile. Plain values stay bare; anything else is single-quoted (read literally); a value with a
 * single quote and no " or \ goes in double quotes.
 */
function quote(value) {
  if (/^[\w@%+:,./~-]*$/.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!/["\\$]/.test(value)) return `"${value}"`;
  return null;
}

/**
 * Sets each name in the env file. The line for that name is replaced where it stands (a second line
 * for the same name is dropped); every other line and every comment is kept as it was. New names go at
 * the end. An empty value removes the name. The file is created when missing, readable only by you,
 * and written in one step.
 */
export function writeEnvLocal(path, values) {
  for (const [k, v] of Object.entries(values)) {
    if (!NAME.test(k)) throw new Error(`${k} isn't a valid setting name.`);
    if (typeof v !== "string" || /[\r\n\0]/.test(v)) throw new Error(`The value for ${k} has a line break in it. Paste it again as one line.`);
    if (v.length > MAX_VALUE) throw new Error(`The value for ${k} is too long to be a key. Paste just the key.`);
    if (EXPANDS.test(v)) throw new Error(`The value for ${k} has a $ followed by a name, and the app's env loader would swap it for another variable. Ask for a key without a $.`);
    if (quote(v) === null) throw new Error(`The value for ${k} mixes a single quote with a double quote, a backslash or a $, and it can't be saved so every loader reads it back the same. Ask for a different key.`);
  }
  const before = existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : ["# Written by the setup page. Keep this file private; git ignores it."];
  if (before.length && before[before.length - 1] === "") before.pop();
  const out = [];
  const placed = new Set();
  for (const line of before) {
    const name = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line)?.[1];
    if (name && name in values) {
      if (!placed.has(name) && values[name] !== "") out.push(`${name}=${quote(values[name])}`);
      placed.add(name);
      continue;
    }
    out.push(line);
  }
  for (const [k, v] of Object.entries(values)) if (!placed.has(k) && v !== "") out.push(`${k}=${quote(v)}`);
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${out.join("\n")}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

/** The settings in an env file, as an object. Comments and blank lines are skipped. */
export function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    else if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

/** Puts values into the environment (an empty value removes the name), so the app can rebuild its config without a restart. */
export function applyEnv(values, env = process.env) {
  for (const [k, v] of Object.entries(values)) {
    if (v === "") delete env[k];
    else env[k] = v;
  }
  return env;
}

/** Reads a JSON body up to 64 KB. Throws an Error with a plain sentence when it isn't one. */
export function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("That request is too big."));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(v && typeof v === "object" && !Array.isArray(v) ? v : {});
      } catch {
        reject(new Error("That request isn't valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

export function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(body));
}

const FILES = { "": "index.html", "index.html": "index.html", "setup.css": "setup.css", "setup.js": "setup.js" };
const TYPES = { "index.html": "text/html; charset=utf-8", "setup.css": "text/css; charset=utf-8", "setup.js": "text/javascript; charset=utf-8" };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";

/** Serves the page at /setup and /setup/. Returns false for any other path, so your router carries on. */
export function serveSetupPage(req, res, dir) {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/setup") {
    res.writeHead(308, { location: "/setup/" });
    res.end();
    return true;
  }
  if (!path.startsWith("/setup/")) return false;
  const file = FILES[path.slice("/setup/".length)];
  if (!file || (req.method !== "GET" && req.method !== "HEAD")) return false;
  const body = readFileSync(join(dir, file));
  res.writeHead(200, { "content-type": TYPES[file], "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": CSP, "referrer-policy": "no-referrer" });
  res.end(req.method === "HEAD" ? undefined : body);
  return true;
}
