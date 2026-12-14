// Telegram backend, on the official Bot API. Free, and long polling means it runs
// on a laptop with no public URL.
//
// Connect: the owner makes a bot with @BotFather and pastes the token. The relay
// shows https://t.me/<bot>?start=<one-time-code>. The owner taps Start, and the
// relay saves their chat id. Only that chat is ever read or written to.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fingerprint } from './state.mjs';

const API = 'https://api.telegram.org';

export class TelegramChannel {
  constructor({ token, state, attachmentsDir, fetch = globalThis.fetch, log = () => {}, now = () => new Date() }) {
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set. Make a bot with @BotFather in Telegram, then paste its token on the setup page: npm run setup.');
    this.backend = 'telegram';
    this.token = token;
    this.s = state.telegram || (state.telegram = {});
    this.attachmentsDir = attachmentsDir;
    this.fetch = fetch;
    this.log = log;
    this.now = now;
    this.handlers = [];
  }

  async api(method, params = {}) {
    const res = await this.fetch(`${API}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    const body = await res.json();
    if (!body.ok) throw new Error(`Telegram ${method} failed: ${body.description || res.status}`);
    return body.result;
  }

  async apiMultipart(method, form) {
    const res = await this.fetch(`${API}/bot${this.token}/${method}`, { method: 'POST', body: form });
    const body = await res.json();
    if (!body.ok) throw new Error(`Telegram ${method} failed: ${body.description || res.status}`);
    return body.result;
  }

  ownerChatId() {
    return this.s.chatId ?? null;
  }

  onMessage(handler) {
    this.handlers.push(handler);
  }

  offMessage(handler) {
    this.handlers = this.handlers.filter((h) => h !== handler);
  }

  async connect({ wait = 300, print = console.log, code = crypto.randomBytes(9).toString('base64url') } = {}) {
    const me = await this.api('getMe');
    this.s.botUsername = me.username;
    print(`Open this link on your phone and tap Start:\n\n  https://t.me/${me.username}?start=${code}\n`);
    print(`Waiting up to ${wait} seconds...`);

    const deadline = Date.now() + wait * 1000;
    while (Date.now() < deadline) {
      const timeout = Math.max(0, Math.min(25, Math.floor((deadline - Date.now()) / 1000)));
      const linked = await this.checkStart(code, { timeout });
      if (linked) return linked;
      if (timeout === 0) break;
    }
    throw new Error('No /start received in time. Run connect again for a fresh link.');
  }

  /**
   * One look at new messages for "/start <code>" from a private chat. When it's there, that
   * chat becomes the owner's: it's saved, thanked, and returned. Otherwise resolves null.
   */
  async checkStart(code, { timeout = 0 } = {}) {
    let offset = this.s.offset ?? 0;
    const updates = await this.api('getUpdates', { offset, timeout, allowed_updates: ['message'] });
    for (const u of updates) {
      offset = u.update_id + 1;
      const m = u.message;
      if (m?.chat?.type === 'private' && m.text?.trim() === `/start ${code}`) {
        this.s.chatId = m.chat.id;
        this.s.ownerName = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ');
        this.s.linkedAt = this.now().toISOString();
        this.s.tokenFp = fingerprint([this.token]);
        this.s.offset = offset;
        await this.api('sendMessage', {
          chat_id: m.chat.id,
          text: 'Linked. Decisions will come here as a short numbered list. Reply with the number first.',
        });
        return { as: `@${this.s.botUsername}`, chatId: m.chat.id, owner: this.s.ownerName };
      }
    }
    this.s.offset = offset;
    return null;
  }

  async status() {
    const out = { backend: 'telegram', connected: false, as: null, owner: null };
    try {
      const me = await this.api('getMe');
      out.as = `@${me.username}`;
      out.connected = Boolean(this.s.chatId);
      out.owner = this.s.chatId ? this.s.ownerName || 'linked' : null;
    } catch (e) {
      out.error = e.message;
    }
    return out;
  }

  async send(to, text, options = {}) {
    const chatId = to ?? this.s.chatId;
    if (options.voice || options.image) {
      const form = new FormData();
      form.set('chat_id', String(chatId));
      const file = options.voice || options.image;
      const blob = new Blob([fs.readFileSync(file)]);
      if (options.voice) {
        form.set('voice', blob, path.basename(file));
        if (text) form.set('caption', text);
        const r = await this.apiMultipart('sendVoice', form);
        return { id: String(r.message_id) };
      }
      form.set('photo', blob, path.basename(file));
      if (text) form.set('caption', text);
      const r = await this.apiMultipart('sendPhoto', form);
      return { id: String(r.message_id) };
    }
    const params = { chat_id: chatId, text };
    if (options.buttons?.length) {
      params.reply_markup = {
        inline_keyboard: options.buttons.map((row) => row.map((b) => ({ text: b.label, callback_data: b.data }))),
      };
    }
    const r = await this.api('sendMessage', params);
    return { id: String(r.message_id) };
  }

  async download(fileId, name) {
    const f = await this.api('getFile', { file_id: fileId });
    const res = await this.fetch(`${API}/file/bot${this.token}/${f.file_path}`);
    if (!res.ok) throw new Error(`Telegram file download failed: ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(this.attachmentsDir, { recursive: true });
    const ext = path.extname(f.file_path) || '.oga';
    const out = path.join(this.attachmentsDir, `${name}${ext}`);
    fs.writeFileSync(out, bytes);
    return out;
  }

  /** Turns one update into a normalized message, or null if it isn't from the owner. */
  async normalize(u) {
    const owner = String(this.s.chatId);
    if (u.callback_query) {
      const cq = u.callback_query;
      if (String(cq.message?.chat?.id) !== owner || String(cq.from?.id) !== owner) return null;
      await this.api('answerCallbackQuery', { callback_query_id: cq.id, text: 'Recorded' });
      const label = (cq.message?.reply_markup?.inline_keyboard || [])
        .flat()
        .find((b) => b.callback_data === cq.data)?.text;
      return {
        id: `cb${cq.id}`,
        chatId: owner,
        at: this.now(),
        kind: 'button',
        button: { data: cq.data, label },
      };
    }
    const m = u.message;
    if (!m || String(m.chat?.id) !== owner) return null;
    const at = new Date(m.date * 1000);
    const voice = m.voice || m.audio;
    if (voice) {
      const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
      const file = await this.download(voice.file_id, `${stamp}-tg${m.message_id}`);
      return {
        id: String(m.message_id),
        chatId: owner,
        at,
        kind: 'voice',
        text: m.caption || '',
        file: { path: file, mime: voice.mime_type || 'audio/ogg', seconds: voice.duration },
      };
    }
    if (typeof m.text === 'string') {
      if (m.text.startsWith('/start')) return null;
      return { id: String(m.message_id), chatId: owner, at, kind: 'text', text: m.text };
    }
    return null;
  }

  async poll({ wait = 0 } = {}) {
    if (!this.s.chatId) throw new Error('No owner chat is linked yet. Run: relay connect');
    const updates = await this.api('getUpdates', {
      offset: this.s.offset ?? 0,
      timeout: wait,
      allowed_updates: ['message', 'callback_query'],
    });
    let received = 0;
    let ignored = 0;
    for (const u of updates) {
      this.s.offset = u.update_id + 1;
      const msg = await this.normalize(u);
      if (!msg) { ignored++; continue; }
      received++;
      for (const h of this.handlers) await h(msg);
    }
    return { received, ignored };
  }
}
