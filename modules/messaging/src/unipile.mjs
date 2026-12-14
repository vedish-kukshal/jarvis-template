// WhatsApp backend, through Unipile, on the owner's own Unipile account.
//
// This links the owner's WhatsApp as a linked device (like WhatsApp Web), not
// through Meta's official API. Use it like a person would: low volume, never bulk.
//
// Connect:
//   1. Ask Unipile for a hosted auth link (POST /api/v1/hosted/accounts/link).
//   2. The owner opens it and scans the QR code with WhatsApp.
//   3. Unipile calls notify_url with the account_id, if one is set. Without a
//      public URL, the relay polls GET /api/v1/accounts until the new account shows up.
//   4. The owner sends a one-time code to themself ("Message yourself" chat).
//      The relay finds that chat and uses it for the relay, and nothing else.
//
// Messages in: poll GET /api/v1/chats/{chat_id}/messages (the default, no tunnel
// needed), or Unipile's message_received webhook through `relay serve`.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sleep } from './time.mjs';

export class UnipileChannel {
  constructor({ dsn, apiKey, state, attachmentsDir, fetch = globalThis.fetch, log = () => {}, now = () => new Date(), wait = sleep }) {
    if (!dsn || !apiKey) throw new Error('UNIPILE_DSN and UNIPILE_API_KEY are not set. Paste both on the setup page: npm run setup.');
    this.backend = 'whatsapp';
    this.base = (dsn.startsWith('http') ? dsn : `https://${dsn}`).replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.s = state.whatsapp || (state.whatsapp = {});
    this.s.sentIds ||= [];
    this.attachmentsDir = attachmentsDir;
    this.fetch = fetch;
    this.log = log;
    this.now = now;
    this.wait = wait;
    this.handlers = [];
  }

  async req(method, route, { query, json, form, raw = false } = {}) {
    const url = new URL(`${this.base}${route}`);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const headers = { 'X-API-KEY': this.apiKey, accept: raw ? '*/*' : 'application/json' };
    let body;
    if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
    if (form) body = form;
    const res = await this.fetch(url.toString(), { method, headers, body });
    if (!res.ok) {
      let detail = '';
      try { detail = JSON.stringify(await res.json()); } catch { /* not JSON */ }
      throw new Error(`Unipile ${method} ${route} failed: ${res.status} ${detail}`);
    }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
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

  async whatsappAccountIds() {
    const r = await this.req('GET', '/api/v1/accounts', { query: { limit: 100 } });
    return (r.items || []).filter((a) => a.type === 'WHATSAPP').map((a) => a.id);
  }

  hostedLinkBody({ notifyUrl, minutes = 30 } = {}) {
    const body = {
      type: 'create',
      providers: ['WHATSAPP'],
      api_url: this.base,
      expiresOn: new Date(this.now().getTime() + minutes * 60_000).toISOString(),
      name: 'relay-owner',
    };
    if (notifyUrl) body.notify_url = notifyUrl;
    return body;
  }

  async connect({ wait = 300, print = console.log, accountId, chatId, notifyUrl, pollMs = 5000,
    code = `link-${crypto.randomBytes(3).toString('hex')}` } = {}) {
    const deadline = this.now().getTime() + wait * 1000;

    // 1-3. The WhatsApp account.
    if (accountId) this.s.accountId = accountId;
    if (!this.s.accountId) {
      const before = new Set(await this.whatsappAccountIds());
      const link = await this.req('POST', '/api/v1/hosted/accounts/link', { json: this.hostedLinkBody({ notifyUrl }) });
      print(`Open this link and scan the QR code with WhatsApp (Settings > Linked devices):\n\n  ${link.url}\n`);
      while (!this.s.accountId) {
        if (this.now().getTime() > deadline) throw new Error('No WhatsApp account linked in time. Run connect again.');
        await this.wait(pollMs);
        const fresh = (await this.whatsappAccountIds()).filter((id) => !before.has(id));
        if (fresh.length) this.s.accountId = fresh[0];
      }
      print('WhatsApp linked.');
    }

    // 4. The owner's own chat.
    if (chatId) this.s.chatId = chatId;
    if (!this.s.chatId) {
      print(`In WhatsApp, open the chat with yourself ("Message yourself") and send exactly:\n\n  ${code}\n`);
      while (!this.s.chatId) {
        if (this.now().getTime() > deadline) throw new Error('Did not see the code in time. Run connect again.');
        await this.wait(pollMs);
        this.s.chatId = await this.findChatWithCode(code);
      }
    }
    this.s.linkedAt = this.now().toISOString();
    this.s.lastSeenAt = this.now().toISOString();
    await this.send(this.s.chatId, 'Linked. Decisions will come here as a short numbered list. Reply with the number first.');
    return { as: `WhatsApp account ${this.s.accountId}`, chatId: this.s.chatId };
  }

  async findChatWithCode(code) {
    const chats = await this.req('GET', '/api/v1/chats', { query: { account_id: this.s.accountId, limit: 10 } });
    for (const chat of chats.items || []) {
      const msgs = await this.req('GET', `/api/v1/chats/${encodeURIComponent(chat.id)}/messages`, { query: { limit: 5 } });
      if ((msgs.items || []).some((m) => m.is_sender && (m.text || '').trim() === code)) return chat.id;
    }
    return null;
  }

  async status() {
    const out = { backend: 'whatsapp', connected: false, as: null, owner: null };
    if (!this.s.accountId) return out;
    try {
      const acct = await this.req('GET', `/api/v1/accounts/${encodeURIComponent(this.s.accountId)}`);
      const sourceOk = (acct.sources || []).every((s) => s.status === 'OK');
      out.as = `WhatsApp (${acct.name || this.s.accountId})`;
      out.connected = Boolean(this.s.chatId) && sourceOk;
      out.owner = this.s.chatId ? 'own chat' : null;
      if (!sourceOk) out.error = 'Unipile reports the account needs reconnecting.';
    } catch (e) {
      out.error = e.message;
    }
    return out;
  }

  async send(to, text, options = {}) {
    const chatId = to ?? this.s.chatId;
    // WhatsApp through Unipile has no inline buttons, so options become text.
    let body = text || '';
    if (options.buttons?.length) {
      const lines = options.buttons.map((row) => row.map((b) => b.label).join('   '));
      body += `\n\nOr reply with one of:\n${lines.join('\n')}`;
    }
    const form = new FormData();
    if (body) form.set('text', body);
    if (options.image) form.append('attachments', new Blob([fs.readFileSync(options.image)]), path.basename(options.image));
    if (options.voice) form.set('voice_message', new Blob([fs.readFileSync(options.voice)]), path.basename(options.voice));
    const r = await this.req('POST', `/api/v1/chats/${encodeURIComponent(chatId)}/messages`, { form });
    const id = r.message_id || r.id;
    if (id) {
      this.s.sentIds.push(id);
      this.s.sentIds = this.s.sentIds.slice(-200);
    }
    return { id };
  }

  async normalize(m) {
    const at = new Date(m.timestamp);
    const voice = (m.attachments || []).find((a) => a.type === 'audio' && !a.unavailable);
    if (voice) {
      const stamp = at.toISOString().slice(0, 19).replace(/[-:T]/g, '');
      const bytes = await this.req('GET', `/api/v1/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(voice.id)}`, { raw: true });
      fs.mkdirSync(this.attachmentsDir, { recursive: true });
      const ext = (voice.mimetype || '').includes('mpeg') ? '.mp3' : '.ogg';
      const file = path.join(this.attachmentsDir, `${stamp}-wa${m.id.slice(0, 8).replace(/[^A-Za-z0-9]/g, '')}${ext}`);
      fs.writeFileSync(file, bytes);
      return { id: m.id, chatId: this.s.chatId, at, kind: 'voice', text: m.text || '', file: { path: file, mime: voice.mimetype, seconds: voice.duration } };
    }
    if (m.text) return { id: m.id, chatId: this.s.chatId, at, kind: 'text', text: m.text };
    return null;
  }

  /** The owner's own messages in the linked chat, minus anything the relay sent. */
  isFromOwner(m) {
    return m.chat_id === this.s.chatId && Boolean(m.is_sender) && !this.s.sentIds.includes(m.id);
  }

  async poll() {
    if (!this.s.chatId) throw new Error('No owner chat is linked yet. Run: relay connect');
    const r = await this.req('GET', `/api/v1/chats/${encodeURIComponent(this.s.chatId)}/messages`, { query: { limit: 50 } });
    const since = this.s.lastSeenAt ? Date.parse(this.s.lastSeenAt) : 0;
    const fresh = (r.items || [])
      .filter((m) => Date.parse(m.timestamp) > since)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    let received = 0;
    let ignored = 0;
    for (const m of fresh) {
      this.s.lastSeenAt = new Date(Date.parse(m.timestamp)).toISOString();
      if (!this.isFromOwner(m)) { ignored++; continue; }
      const msg = await this.normalize(m);
      if (!msg) { ignored++; continue; }
      received++;
      for (const h of this.handlers) await h(msg);
    }
    return { received, ignored };
  }

  /** For `relay serve`: one message_received webhook payload. */
  async handleWebhook(p) {
    if (p?.event !== 'message_received') return { received: 0, ignored: 1 };
    if (p.account_id !== this.s.accountId || p.chat_id !== this.s.chatId) return { received: 0, ignored: 1 };
    const fromOwner = p.sender?.attendee_provider_id && p.sender.attendee_provider_id === p.account_info?.user_id;
    if (!fromOwner || this.s.sentIds.includes(p.message_id)) return { received: 0, ignored: 1 };
    const m = {
      id: p.message_id,
      chat_id: p.chat_id,
      text: p.message,
      timestamp: p.timestamp,
      attachments: p.attachments || [],
    };
    const msg = await this.normalize(m);
    if (!msg) return { received: 0, ignored: 1 };
    this.s.lastSeenAt = new Date(Date.parse(p.timestamp)).toISOString();
    for (const h of this.handlers) await h(msg);
    return { received: 1, ignored: 0 };
  }
}
