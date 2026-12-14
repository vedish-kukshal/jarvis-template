// Tests for node/setup-kit.mjs. Run: node --test test/setup-kit.test.mjs
// The @next/env round-trips need @next/env installed in the repo (a Next.js app); they skip otherwise.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLocalRequest, localRequestProblem, readEnvFile, writeEnvLocal } from "../node/setup-kit.mjs";

const req = (headers = {}, remote = "127.0.0.1") => ({ socket: { remoteAddress: remote }, headers: { host: "127.0.0.1:3000", ...headers } });

test("a plain local request passes", () => {
  assert.equal(isLocalRequest(req()), true);
  assert.equal(localRequestProblem(req()), null);
  assert.equal(isLocalRequest(req({ host: "localhost:3000", origin: "http://localhost:3000" }, "::1")), true);
});

test("remote address, host and origin are refused", () => {
  assert.equal(isLocalRequest(req({}, "203.0.113.5")), false);
  assert.equal(isLocalRequest(req({ host: "rebind.example" })), false);
  assert.equal(isLocalRequest(req({ origin: "https://evil.example" })), false);
});

for (const h of ["forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip"]) {
  test(`tunnel header ${h} is refused`, () => {
    const r = req({ [h]: "127.0.0.1" });
    assert.equal(isLocalRequest(r), false);
    assert.match(localRequestProblem(r), /tunnel or proxy/);
  });
}

test("the headers Next.js adds itself pass", () => {
  for (const ip of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "127.0.0.1, ::1", "127.1.2.3,::ffff:127.0.0.1", "[::1]:3000", "127.0.0.1:3000"]) {
    const r = req({ "x-forwarded-for": ip, "x-forwarded-host": "127.0.0.1:3000", "x-forwarded-proto": "http", "x-forwarded-port": "3000" });
    assert.equal(isLocalRequest(r), true, ip);
  }
  assert.equal(isLocalRequest(req({ "x-forwarded-host": "localhost:3000" })), true);
  assert.equal(isLocalRequest(req({ "x-forwarded-host": "[::1]:3000" }, "::1")), true);
});

test("x-forwarded-proto and x-forwarded-port are ignored", () => {
  assert.equal(isLocalRequest(req({ "x-forwarded-proto": "https", "x-forwarded-port": "443" })), true);
});

test("x-forwarded-for with any non-loopback address is refused", () => {
  for (const ip of ["203.0.113.9", "127.0.0.1, 203.0.113.9", "203.0.113.9, 127.0.0.1", "10.0.0.1", "::2", "128.0.0.1", ""]) {
    const r = req({ "x-forwarded-for": ip });
    assert.equal(isLocalRequest(r), false, ip);
    assert.match(localRequestProblem(r), /tunnel or proxy/);
  }
});

test("x-forwarded-host that is not local is refused", () => {
  for (const host of ["evil.example", "evil.example:3000", "localhost.evil.example", "127.0.0.1, evil.example"]) {
    assert.equal(isLocalRequest(req({ "x-forwarded-host": host })), false, host);
  }
});

for (const [value, ok] of [["same-origin", true], ["none", true], ["same-site", false], ["cross-site", false], ["", false]]) {
  test(`sec-fetch-site "${value}" is ${ok ? "allowed" : "refused"}`, () => {
    assert.equal(isLocalRequest(req({ "sec-fetch-site": value })), ok);
  });
}

const tmp = () => join(mkdtempSync(join(tmpdir(), "kit-")), ".env.local");
const nextEnv = (() => {
  try {
    return createRequire(import.meta.url)("@next/env");
  } catch {
    try {
      // To run the round-trips from a folder without Next, point NEXT_ENV_FROM at any Next app's package.json.
      return process.env.NEXT_ENV_FROM ? createRequire(process.env.NEXT_ENV_FROM)("@next/env") : null;
    } catch {
      return null;
    }
  }
})();
const nextParse = (dir) => {
  nextEnv.loadEnvConfig(dir, true, { info() {}, error() {} }, true);
  return process.env;
};

const GOOD = ["abc", "a b", "a#b", 'a"b', "a\\b", "a'b", "=x=", "héllo ✓ 日本", "a$", "a b$ c", "x".repeat(4096)];

for (const value of GOOD) {
  const label = value.length > 40 ? `${value.length} characters` : JSON.stringify(value);
  test(`round-trips ${label} through readEnvFile`, () => {
    const path = tmp();
    writeEnvLocal(path, { A_KEY: value, B_KEY: "after" });
    assert.deepEqual(readEnvFile(path), { A_KEY: value, B_KEY: "after" });
  });
  test(`round-trips ${label} through @next/env`, { skip: !nextEnv && "@next/env not installed" }, () => {
    const path = tmp();
    writeEnvLocal(path, { ZZ_A_KEY: value, ZZ_B_KEY: "after" });
    const dir = join(path, "..");
    delete process.env.ZZ_A_KEY;
    delete process.env.ZZ_B_KEY;
    const env = nextParse(dir);
    assert.equal(env.ZZ_A_KEY, value);
    assert.equal(env.ZZ_B_KEY, "after");
  });
}

test("quoting style: bare, single, double", () => {
  const path = tmp();
  writeEnvLocal(path, { A_KEY: "abc", B_KEY: "a b", C_KEY: "a'b" });
  const text = readFileSync(path, "utf8");
  assert.match(text, /^A_KEY=abc$/m);
  assert.match(text, /^B_KEY='a b'$/m);
  assert.match(text, /^C_KEY="a'b"$/m);
});

test("a value that can't read back the same is refused, and nothing is written", () => {
  const path = tmp();
  writeFileSync(path, "KEEP=1\n");
  for (const bad of [`a'b"c`, "a'b\\c", "it's $5", "a$HOME", "a${HOME}", "x".repeat(4097), "two\nlines"]) {
    assert.throws(() => writeEnvLocal(path, { A_KEY: bad }), (e) => /^[A-Z][^\n]*[.]$/.test(e.message) && !e.message.includes(bad));
  }
  assert.equal(readFileSync(path, "utf8"), "KEEP=1\n");
});

test("a $ followed by a name is refused, because @next/env would expand it even when quoted", { skip: !nextEnv && "@next/env not installed" }, () => {
  const path = tmp();
  writeFileSync(path, "ZZ_X='a$HOME'\n");
  process.env.HOME ||= "/h";
  delete process.env.ZZ_X;
  assert.notEqual(nextParse(join(path, "..")).ZZ_X, "a$HOME");
});
