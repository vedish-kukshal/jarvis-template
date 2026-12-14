// Mock backend: the default in tests and the demo. Sends go to
// .private/mock/outbox.jsonl; replies are typed with `relay mock-reply "..."`,
// which writes .private/mock/inbox.jsonl. No network, no account.

import fs from 'node:fs';
import path from 'node:path';

export class MockChannel {
  constructor({ state, dir, now = () => new Date() }) {
    this.backend = 'mock';
    this.s = state.mock || (state.mock = {});
    this.dir = dir;
    this.now = now;
    this.handlers = [];
    this.s.cursor ??= 0;
  }

  get outbox() { return path.join(this.dir, 'outbox.jsonl'); }
  get inbox() { return path.join(this.dir, 'inbox.jsonl'); }

  ownerChatId() { return this.s.chatId ?? null; }
  onMessage(handler) { this.handlers.push(handler); }
  offMessage(handler) { this.handlers = this.handlers.filter((h) => h !== handler); }

  async connect({ print = console.log } = {}) {
    this.s.chatId = 'mock-owner';
    this.s.linkedAt = this.now().toISOString();
    print('Linked to the mock chat. Messages go to .private/mock/outbox.jsonl.');
    return { as: 'mock', chatId: this.s.chatId };
  }

  async status() {
    return { backend: 'mock', connected: Boolean(this.s.chatId), as: 'mock', owner: this.s.chatId ? 'mock owner' : null };
  }

  async send(to, text, options = {}) {
    fs.mkdirSync(this.dir, { recursive: true });
    const id = `out-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    fs.appendFileSync(this.outbox, JSON.stringify({ id, to, text, buttons: options.buttons || [], at: this.now().toISOString() }) + '\n');
    return { id };
  }

  /** Puts a reply from the owner in the inbox, as if typed in the chat. */
  reply(text, { button = null, voiceFile = null } = {}) {
    fs.mkdirSync(this.dir, { recursive: true });
    const entry = { id: `in-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at: this.now().toISOString(), from: this.s.chatId };
    if (button) Object.assign(entry, { kind: 'button', button });
    else if (voiceFile) Object.assign(entry, { kind: 'voice', text: text || '', file: { path: voiceFile, mime: 'audio/ogg' } });
    else Object.assign(entry, { kind: 'text', text });
    fs.appendFileSync(this.inbox, JSON.stringify(entry) + '\n');
    return entry;
  }

  async poll() {
    if (!this.s.chatId) throw new Error('No owner chat is linked yet. Run: relay connect');
    if (!fs.existsSync(this.inbox)) return { received: 0, ignored: 0 };
    const lines = fs.readFileSync(this.inbox, 'utf8').split('\n').filter(Boolean);
    let received = 0;
    let ignored = 0;
    for (const [i, line] of lines.entries()) {
      if (i < this.s.cursor) continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        throw new Error(`.private/mock/inbox.jsonl, line ${i + 1}, is damaged and can't be read. Delete that line, or delete the file to empty the mock inbox.`);
      }
      this.s.cursor++;
      if (e.from !== this.s.chatId) { ignored++; continue; }
      received++;
      const msg = { ...e, chatId: e.from, at: new Date(e.at) };
      for (const h of this.handlers) await h(msg);
    }
    return { received, ignored };
  }
}
