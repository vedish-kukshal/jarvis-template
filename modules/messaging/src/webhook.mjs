// The webhook receiver for WhatsApp (Unipile), used by `relay.mjs serve`.
//
// It listens on 127.0.0.1 only, so nothing else on the network can reach it.
// To let Unipile reach it, run a tunnel on this computer (such as cloudflared)
// that forwards to this address. Every request must carry ?secret=<RELAY_WEBHOOK_SECRET>,
// and a body over MAX_BODY_BYTES is refused before it is read in full.

import http from 'node:http';
import { collect } from './service.mjs';

export const HOST = '127.0.0.1';
export const MAX_BODY_BYTES = 1_000_000;

export function createWebhookServer({ secret, inner, vault, state, config, persist = () => {} }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${HOST}`);
    if (req.method !== 'POST' || url.searchParams.get('secret') !== secret) {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        res.writeHead(413, { connection: 'close' }).end('Too large.');
        req.destroy();
        return;
      }
      chunks.push(chunk);
    }
    try {
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const oneShot = {
        backend: inner.backend,
        onMessage: (h) => inner.onMessage(h),
        offMessage: (h) => inner.offMessage(h),
        poll: () => inner.handleWebhook(payload),
      };
      const r = await collect({ channel: oneShot, vault, state, config });
      persist();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ received: r.received }));
    } catch (e) {
      res.writeHead(400).end(String(e.message));
    }
  });
}

/** Starts listening on 127.0.0.1 and resolves with the address actually bound. */
export function listenLocal(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve(server.address()));
  });
}
