# Messaging: the decision relay

When Jarvis needs a decision and you're away from the laptop, it sends you a short numbered list on your phone. You reply in the chat. Each reply goes into the vault word for word, with the time, as your answer to that one item and nothing else. Answer the same item again and the new answer is added under the first, with its own time; the later one stands.

```
Jarvis needs 2 decisions.

1. Send Clara the change order for the extra labels, at €1,200? [Yes / No]
2. Book the print run for 2 Dec, or wait a week?

Reply with the number first, one answer per line. Example: "1 yes"
```

You reply `1 yes` and `2 wait a week, I want to see the proofs first`. The relay writes:

- `Decisions/Relay/2026-11-23-k3f9.md`: the questions, then each answer with its time.
- Today's daily note, under `## Relay`: one line per answer, linked to the relay log.

Node 20 or later. No dependencies. Telegram is the default backend; WhatsApp goes through Unipile; a mock backend needs no account at all.

## Commands

Run from the vault root:

| Command | What it does |
|---|---|
| `node modules/messaging/relay.mjs connect` | Links your chat. |
| `node modules/messaging/relay.mjs ask "Question one" "Question two [Yes\|No]"` | Sends a numbered list. `[A\|B]` at the end adds buttons (Telegram) or a list of options (WhatsApp). |
| `node modules/messaging/relay.mjs ask --file questions.md` | Takes the questions from a markdown list. |
| `node modules/messaging/relay.mjs collect` | Reads your replies and writes them into the vault. `--wait 30` waits up to 30 seconds for one. |
| `node modules/messaging/relay.mjs notify "Proofs are in your inbox"` | Sends you one line. |
| `node modules/messaging/relay.mjs status` | Says whether it's connected, as whom, and through which backend. |

Add `--backend telegram`, `--backend whatsapp` or `--backend mock` to override the backend set in `.env.local` (`RELAY_BACKEND`) or `06_Metadata/config.json` (`relay.backend`).

## How replies are read

The rules are strict on purpose, because an answer recorded against the wrong question is worse than no answer.

- A line that starts with a number is for that item: `2 wait a week`, `2. wait`, `2) wait`, `2: wait`.
- Several answers go on separate lines, or with semicolons between them: `1 yes; 2 no`.
- A semicolon that isn't followed by a number stays inside the answer: `2 wait a week; I want the proofs first` is one answer.
- A reply with no number goes to the open item only if exactly one is open. Otherwise it's written down as unassigned, and Jarvis has to ask which item it's for.
- A button press names its item, so it's never ambiguous.
- A voice note is saved to `05_Attachments/relay/` (git-ignored) and linked. It isn't transcribed. A caption that starts with a number ties it to that item.
- Numbers refer to the latest list. If you send a new list while items are still open, the open ones are carried to the top of the new list.

## Safety

- **Only you.** The relay links one chat, yours. Messages from anyone else are ignored and never written down.
- **Nothing goes to anyone else.** The relay can only send to your linked chat. In code, sending elsewhere throws unless the call carries your own words, "send X to Y", and CLAUDE.md tells Jarvis to do that only when you've said it in the session.
- **Rate-limited.** At most `relay.maxSendsPerHour` messages an hour (30 by default), at least `relay.minSecondsBetweenSends` apart.
- **No secrets in git.** Tokens and keys live in `.env.local`, where the setup page puts them (an older `.env` is read too). The chat id and polling state live in `.private/relay-state.json`. Both are git-ignored.

## Telegram (default, free)

1. In Telegram, message **@BotFather**, send `/newbot`, pick a name. It gives you a token.
2. Run `npm run setup` in the vault, choose **Set it up for real**, paste the token on the Telegram card and press **Test**. The page saves it to `.env.local`.
3. The card shows a link like `https://t.me/your_bot?start=Xq3...`. Open it on your phone and tap **Start**.
4. The relay sees the one-time code, saves your chat id and says "Linked". The card turns green.

With the token saved, `node modules/messaging/relay.mjs connect` does steps 3 and 4 in the terminal instead.

It uses long polling, so it works on a laptop with no public URL. Buttons are inline keyboards. Voice notes download through `getFile`.

## WhatsApp, through Unipile

This links your WhatsApp as a linked device, the way WhatsApp Web does, not through Meta's official API. Use it the way a person would: low volume, never bulk.

[Unipile](https://www.unipile.com) is a paid service, billed per connected account; see their [pricing page](https://www.unipile.com/pricing-api/). You use your own Unipile account.

1. Run `npm run setup` in the vault, choose **Set it up for real**, and paste `UNIPILE_DSN` and `UNIPILE_API_KEY` from your Unipile dashboard on the WhatsApp card. Press **Test**. The page saves both to `.env.local`.
2. The card asks Unipile for a hosted auth link (`POST /api/v1/hosted/accounts/link`, WhatsApp only, expiring in 30 minutes) and shows it as **Connect WhatsApp**.
3. Open it and scan the QR code from WhatsApp: **Settings > Linked devices > Link a device**. Unipile sends you back to the page.
4. The card shows a code like `link-4f9a2c`. In WhatsApp, open the chat with yourself ("Message yourself") and send it, then press **Test**. That chat becomes the relay chat, and the card turns green.
5. When you finish setup, the relay is set to WhatsApp (`relay.backend` in `06_Metadata/config.json`).

With the keys saved, `node modules/messaging/relay.mjs connect --backend whatsapp` does steps 2 to 4 in the terminal instead. If you've set `UNIPILE_NOTIFY_URL`, Unipile also calls it with the `account_id`.

**Messages in.** By default `collect` polls `GET /api/v1/chats/{chat_id}/messages`, so no tunnel is needed. For instant delivery, run `node modules/messaging/relay.mjs serve --port 8787`. It listens on 127.0.0.1 only, so nothing else on your network can reach it. Expose it with a tunnel that runs on the same computer, such as `cloudflared tunnel --url http://127.0.0.1:8787`, and register `https://<tunnel>/?secret=<RELAY_WEBHOOK_SECRET>` as a `message_received` webhook in Unipile. Only your own messages in the relay chat are taken.

WhatsApp has no inline buttons through Unipile, so options are written out as text.

## Mock (for trying it out and for tests)

```
node modules/messaging/relay.mjs connect --backend mock
node modules/messaging/relay.mjs ask "Send the proposal today? [Yes|No]" --backend mock
node modules/messaging/relay.mjs mock-reply "yes, before lunch" --backend mock
node modules/messaging/relay.mjs collect --backend mock
```

Sends go to `.private/mock/outbox.jsonl`. Open `Decisions/Relay/` and today's daily note to see what was written.

## The Channel interface

Every backend implements the same five methods, so adding one (Signal, email, SMS) means one new file in `src/`:

- `connect()` links the owner's chat.
- `send(to, text, { buttons, image, voice })`.
- `onMessage(handler)` receives text, voice (as a downloaded file) and button presses, from the owner only.
- `poll()` fetches new messages once.
- `status()` says whether it's connected, as whom, and through which backend.

`src/channel.mjs` wraps every backend in the owner-only and rate-limit checks.

## Tests

```
cd modules/messaging
npm test
```

Every backend is tested against recorded-shape fixtures in `fixtures/`. The fixtures are fictional. No test makes a network call; an unexpected request fails the test.
