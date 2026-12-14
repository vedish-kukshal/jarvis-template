// The Channel interface every backend implements, and the safety wrapper that
// sits in front of all of them.
//
// A Channel:
//   connect(opts)               links the owner's chat. Resolves { as, chatId }.
//   send(to, text, options)     options: { buttons: [[{ label, data }]], image: path, voice: path }.
//                               Resolves { id }.
//   onMessage(handler)          handler(msg) gets every inbound message from the owner
//                               (offMessage(handler) removes it):
//                               { id, chatId, at: Date, kind: 'text' | 'voice' | 'button',
//                                 text, file: { path, mime, seconds }, button: { data, label } }
//   status()                    resolves { backend, connected, as, owner }.
//   poll(opts)                  fetches new inbound once and hands each to the handlers.
//                               Resolves { received, ignored }.
//   ownerChatId()               the linked chat, or null.
//
// Messages from anyone who isn't the linked owner never reach a handler.

import { sleep } from './time.mjs';

export class SendRefused extends Error {}

export class SafeChannel {
  /**
   * @param {object} inner   a backend Channel
   * @param {object} state   relay state (sendLog is kept in it)
   * @param {object} limits  { maxSendsPerHour, minSecondsBetweenSends }
   */
  constructor(inner, state, limits = {}, { now = () => Date.now(), wait = sleep } = {}) {
    this.inner = inner;
    this.state = state;
    this.maxPerHour = limits.maxSendsPerHour ?? 30;
    this.minGapMs = Math.round((limits.minSecondsBetweenSends ?? 1.5) * 1000);
    this.now = now;
    this.wait = wait;
    this.backend = inner.backend;
  }

  connect(opts) { return this.inner.connect(opts); }
  onMessage(handler) { return this.inner.onMessage(handler); }
  offMessage(handler) { return this.inner.offMessage(handler); }
  poll(opts) { return this.inner.poll(opts); }
  status() { return this.inner.status(); }
  ownerChatId() { return this.inner.ownerChatId(); }

  /**
   * Sends only to the linked owner. Anything else needs options.confirmedByOwner:
   * the owner's own words, "send X to Y", which the caller must log.
   */
  async send(to, text, options = {}) {
    const owner = this.inner.ownerChatId();
    if (!owner) throw new SendRefused('No owner chat is linked yet. Run: relay connect');
    const target = to ?? owner;
    if (String(target) !== String(owner) && !options.confirmedByOwner) {
      throw new SendRefused(
        'Refused: this goes to someone other than the owner, and the owner has not said "send X to Y".',
      );
    }

    const t = this.now();
    const log = (this.state.sendLog || []).filter((ts) => t - ts < 3600_000);
    if (log.length >= this.maxPerHour) {
      throw new SendRefused(`Refused: ${this.maxPerHour} messages already sent in the last hour.`);
    }
    const last = log.length ? log[log.length - 1] : 0;
    const gap = t - last;
    if (last && gap < this.minGapMs) await this.wait(this.minGapMs - gap);

    const result = await this.inner.send(target, text, options);
    log.push(this.now());
    this.state.sendLog = log;
    return result;
  }
}
