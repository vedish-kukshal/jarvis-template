<p align="center">
  <img src="./assets/readme/hero.webp" width="100%" alt="Jarvis. A chief of staff that remembers what you said yesterday. A white briefing sheet for Friday 27 November, from the demo vault, between two engraved hands: two outreach emails today before 10:00, a pét-nat barcode owed by 30 Nov, call Mum on Sunday, invoice 15 sent Thursday. It matters most that the two emails go out before 10:00.">
</p>

Jarvis turns [Claude Code](https://code.claude.com/docs), Anthropic's AI assistant that works on the files on your computer, into a chief of staff that remembers what you told it. Its memory is a vault: a folder of plain-text notes in markdown, the simple text format this page is written in. Every session starts by reading the notes and ends by writing today's, so a new account, a new laptop or a newer model picks up where the last one stopped. You can try it now on made-up notes, with no keys or accounts.

The whole project on one board, from why I built it to how to try it. Click it to open the live board, where you can zoom in and move around.

<p align="center">
  <a href="https://jarvis.vedishkukshal.com/board/"><picture><source media="(prefers-color-scheme: dark)" srcset="./assets/readme/board-dark.webp"><img src="./assets/readme/board.webp" width="100%" alt="A board that maps Jarvis: why it was built, what it does, how it works, who it is for and how to try it."></picture></a>
</p>

<p align="center">
  <img src="./assets/readme/section-01-run.svg" width="100%" alt="01 See it run">
</p>

Jarvis has no window of its own, so what you can see is the setup page, the lines its scripts print, and the notes it writes. The pictures below come from a fresh run on the demo vault: two weeks of notes from Leonor, a made-up designer in Lisbon.

<p align="center">
  <img src="./assets/readme/demo.gif" width="100%" alt="A recording of the setup page: the welcome screen, Get started, then Open the demo, and the page that says the demo vault is ready with three steps: go to the demo folder, start Claude Code there, and ask it what's open and what you promised this week.">
</p>

<p align="center">
  <img src="./assets/readme/proof-01-setup.webp" width="100%" alt="Two screens of the setup page. One: how do you want to start, with Try the demo (no keys and no accounts) and Set it up for real. Two: keys and connections, with the Telegram bot card open showing its three steps and an empty token field.">
</p>

<p align="center">
  <img src="./assets/readme/proof-02-phone.webp" width="100%" alt="The setup page on a phone, four screens: welcome, how do you want to start, keys and connections with the Telegram card open, and the demo vault is ready with three steps.">
</p>

<p align="center">
  <img src="./assets/readme/proof-03-session.webp" width="100%" alt="A real run on the demo vault. A terminal shows the session-start line, 'Jarvis, 8 open loops', then two questions sent through the relay and the two replies collected. A phone chat shows the numbered question message and the replies '1 yes' and '2 wait, the paper sample isn't in'. A second terminal shows the doctor checking the install, and a third shows the lines the replies add to today's note.">
</p>

<p align="center">
  <img src="./assets/readme/proof-04-vault.webp" width="100%" alt="What the vault keeps. Left: the daily note for 26 November with what was done, the commitments with their dates, and tomorrow's first steps. Right: TODO.md with the eight open loops, each with a due date.">
</p>

<p align="center">
  <img src="./assets/readme/section-02-remember.svg" width="100%" alt="02 How it remembers">
</p>

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="The memory loop in four steps. One, session start: read CLAUDE.md, the index, the latest note and TODO.md. Two, the work: a note for each decision and person, promises with dates. Three, session end: write today's note. Four, every week: keep what lasts. An arrow runs from step three back to step one, because the next session reads today's note first.">
</p>

[Interactive figure](docs/figures/memory-loop.html) (point at a day to pull it out) · [one loop as a GIF](docs/figures/memory-loop.gif)

### What it does

- **Remembers.** Each day gets a note. Decisions get their own notes. People get notes with the fields a contact list keeps: how you know them, when you last spoke, what happens next.
- **Holds you to what you said.** Promises are written down with their date and raised once when they slip. Open loops (things started and not finished) live in `TODO.md`, and only you add or close one. When a week's work drifts from your goals, it says so, with numbers.
- **Sticks to what's written.** Every fact it states has to come from a file it read in that session. Each fact is graded by how good its source is. A blank placeholder like `{{name}}` makes it stop and ask. When two notes disagree, it shows you both and lets you pick.
- **Keeps your secrets.** A sealed file it may use but never quote. Contacts it may say messaged you but never read. Nothing secret goes into git, and the check that runs at the end of each reply refuses to save anything that looks like a password or key.
- **Survives switching accounts.** All memory is in plain files under git, so whoever opens the folder next reads the same files.

### The loop

1. **Session start.** Claude Code runs the SessionStart hook (a small script it runs at a set moment), which says whether today's note exists and how many open loops there are. Claude then reads `CLAUDE.md`, `00_Index.md`, `06_Metadata/schema.md`, the latest daily note and `TODO.md`, in that order, and says in two or three lines what matters today.
2. **The work.** Decisions go to `Decisions/YYYY-MM-DD-topic.md`. New people go to `People/`. Promises are added to today's note with a due date. Every note ends with a `## Related` list of links to other notes, written `[[Note name]]`, and links go both ways.
3. **Session end.** Claude always writes or adds to `Daily Notes/YYYY-MM-DD.md`: what was done, the decisions, the open loops and tomorrow's first step. The Stop hook, which runs each time Claude finishes a reply, saves a version with git.
4. **Every week.** `/weekly-synthesis` reads the week, moves what will still be true next month into `CLAUDE.md` and drops what has gone stale.

<details>
<summary><b>The precision rule</b></summary>

The standing order that does the most work: every fact Claude states comes from a file it read in this session, and it names the file when it matters.

- **Proof levels.** A: a record made at the time, such as a message, an invoice, a daily note written that day or a relay reply. B: your own account after the fact. C: anything else, including Claude's own guesses. C gets checked before anyone acts on it or anything is sent. B and C facts are marked in the notes, like `(B, owner's word, 2026-01-14)`.
- **Blanks are hard stops.** A `{{...}}`, `TBD`, `XXX` or `[name]` in a file it's about to rely on or send makes it stop and ask.
- **Conflicts are shown.** Two notes that disagree are shown side by side with their proof levels. You pick, and the pick is written down.

</details>

<details>
<summary><b>The privacy model</b></summary>

- **Sealed context.** `.private/sealed.md` is never saved by git. It holds what you want the assistant to know and never say: health, family, money, things told in confidence. It may shape its judgment, but it never quotes, paraphrases or hints at it.
- **Notify-only contacts.** For people on this list in `CLAUDE.md`, it may say a message arrived and from whom. It never opens, reads, summarises or stores it.
- **Watch list.** Messages from these people are mentioned at the start of a session, one line each, when a tool gives Claude access to your messages.
- **Sending.** It sends a message to another person only when you say "send X to Y" in that session, and it logs it. Messages to you need no confirmation.
- **Secrets never go into git.** Keys live in `.env.local`, which only the setup page writes. The Stop hook leaves out everything `.gitignore` lists, even a file that was saved before, and refuses to save a change that looks like an API key, a token or a private key.

</details>

<details>
<summary><b>What's in the folder</b></summary>

| Path | What it is |
|---|---|
| `CLAUDE.md` | The brain file. It says what to read first, who you are and how to talk, then sets out the memory loop, the folder and link rules, privacy, the thinking modes, the standing orders and the commands. |
| `.claude/commands/` | `/setup`, `/onboard`, `/daily-review`, `/weekly-synthesis`, `/inbox-processor`, `/thinking-partner`, `/research-assistant`, `/open-loops`. |
| `.claude/settings.json` | The two hooks: SessionStart, and Stop (end of each reply). |
| `scripts/` | The doctor, the setup page's small server, the hook scripts for bash and PowerShell, the demo builder, a rename script and the tests' runner. |
| `setup/`, `setup.manifest.json` | The setup page, shared with the other templates in this family and copied here unchanged, and what it shows for Jarvis: the demo, the phone relay's two cards and three questions. |
| `06_Metadata/` | `schema.md` (the fields at the top of each kind of note), `config.json` (settings) and the note templates. |
| `modules/messaging/` | The decision relay: Telegram, WhatsApp through Unipile, or the pretend connection. |
| `examples/demo-vault/` | The fictional demo: two weeks of a designer's notes. |
| `docs/` | The memory-loop figure, and the look: [docs/design.md](docs/design.md) says what it takes from where, and why each colour. |
| `site/` | The project's web page. `npm run site` builds it into `site/dist`, a folder that works from any address. `site/capture.mjs` records the run on its first screen and `site/walkthrough.mjs` the setup video. |

The folders follow the PARA method by Tiago Forte: Projects, Areas, Resources and Archive.

</details>

<p align="center">
  <img src="./assets/readme/section-03-try.svg" width="100%" alt="03 Try it in two minutes">
</p>

You need three free tools: [Claude Code](https://code.claude.com/docs), [git](https://git-scm.com) (it keeps every version of your notes) and [Node.js](https://nodejs.org) 20 or later (it runs the small scripts in this folder). No keys and no accounts: the demo runs on made-up notes.

**Let Claude set it up.** Paste this into Claude Code:

```
Clone https://github.com/vedish-kukshal/jarvis-template.git into a folder called jarvis, then set it up for me by following jarvis/.claude/commands/setup.md.
```

**Or by hand.** The commands are the same in Terminal on a Mac and in PowerShell on Windows:

```
git clone https://github.com/vedish-kukshal/jarvis-template.git jarvis
cd jarvis
npm run setup
```

The setup page opens in your browser. Choose **Try the demo**. It builds a demo vault next to the `jarvis` folder: two weeks of notes from Leonor, a fictional designer in Lisbon who runs a small studio. Then open it in Claude Code (in the Claude desktop app, open the `jarvis-demo` folder instead):

```
cd ../jarvis-demo
claude
```

Ask it something:

```
What's open, and what did I promise this week?
```

It reads the notes before it answers, and it names the files its answers come from. Then try `/open-loops` to list what's unfinished, or `/daily-review` to write today's note.

**Make it yours.** Go back to the `jarvis` folder, give your vault its own private history, and open the setup page again.

On a Mac:

```
cd ../jarvis
rm -rf .git && git init
npm run setup
```

On Windows (PowerShell):

```
cd ../jarvis
Remove-Item -Recurse -Force .git; git init
npm run setup
```

This time choose **Set it up for real**. The page asks for the phone relay's keys, which you can skip, and three questions. Then start Claude Code in the folder (`claude`) and type `/onboard`. It interviews you one question at a time and writes down who you are.

<p align="center">
  <img src="./assets/readme/section-04-real.svg" width="100%" alt="04 Use it for real">
</p>

### Your vault

`/onboard` asks about who you are, your work, your goals, how you decide, what you hate, where you struggle, the people who matter and your routines. Your answers go into the "Who the owner is" section of `CLAUDE.md`, the file Claude reads first in every session, and into one note per person in `People/`. It never fills a gap with a guess.

After that, just work. Claude reads the vault at the start of each session and writes to it as it goes. Run `node scripts/doctor.mjs` whenever something looks off.

### Your phone: the decision relay

When Claude needs a decision and you're away from the laptop, the relay sends you a short numbered list on your phone:

```
Jarvis needs 2 decisions.

1. Send the change order for the extra labels? [Yes / No]
2. Book the print run for 2 Dec, or wait a week?

Reply with the number first, one answer per line. Example: "1 yes"
```

Each reply is written word for word, with the time, into `Decisions/Relay/` and today's note, as your answer to that one item only. A reply without a number counts only when a single question is open; otherwise it's kept aside and Claude asks again. If you answer the same item twice, both answers are kept, each with its time, and the later one stands. This is on purpose, so a change of mind stays on record.

Try it first with no account, in the demo folder and on the pretend connection, so your own notes stay clean:

```
cd ../jarvis-demo
node modules/messaging/relay.mjs connect --backend mock
node modules/messaging/relay.mjs ask "Send the proposal today? [Yes|No]" --backend mock
node modules/messaging/relay.mjs mock-reply "1 yes" --backend mock
node modules/messaging/relay.mjs collect --backend mock
```

Then connect a real one on the setup page: run `npm run setup` and choose **Set it up for real**.

- **Telegram** is free. In Telegram, message @BotFather and send `/newbot` to make a bot. Paste the token it gives you (the bot's password) on the Telegram card and press **Test**. Then tap the link the card shows and press **Start** in Telegram, and the card turns green. Replies are fetched from Telegram when Claude runs `collect`, so it works on a laptop with no public web address.
- **WhatsApp** goes through [Unipile](https://www.unipile.com), a paid service that connects messaging accounts, on your own Unipile account; see their [pricing page](https://www.unipile.com/pricing-api/) for what it costs. Paste the DSN and an access token on the WhatsApp card and press **Test**, scan the QR code it shows from WhatsApp, then send yourself the short code it gives you. This links your WhatsApp as a linked device, the way WhatsApp Web does, not through Meta's official API, so let it send like a person would: a few messages, never bulk.

The page saves keys in a file called `.env.local`, which git never saves, so a key never goes into a chat or a note. The relay only talks to the chat you linked, ignores everyone else and limits how often it sends. Full setup and the reply rules: [modules/messaging/README.md](modules/messaging/README.md).

<details>
<summary><b>Back it up, and Windows</b></summary>

**Back it up.** The Stop hook saves a version of the vault with git each time Claude finishes a reply. To keep a copy off your computer, create a private repository on GitHub or anywhere else, then connect it:

```
git remote add origin <your-private-repo-url>
```

Versions are pushed there only after you confirm the repository is private: `/onboard` asks, or set `"remoteConfirmedPrivate": true` in `06_Metadata/config.json`. That stops a copy of this public template from sending your notes somewhere public.

**Windows.** Claude Code on Windows runs the hooks in Git Bash, which comes with [Git for Windows](https://git-scm.com). To run them in PowerShell instead, copy the `hooks` block from `scripts/hooks.powershell.json` into `.claude/settings.json`.

</details>

<details>
<summary><b>The printed output, as text</b></summary>

Copied from a run on the demo vault. The line Claude Code shows when a session starts:

```
Jarvis · 2026-12-14 · today's note: not yet (latest 2026-11-26) · open loops: 8
```

The doctor (`node scripts/doctor.mjs`):

```
ok    Node.js 22.14.0 is installed.
ok    Each session ends with your notes saved as a version in git.
ok    Notes are versioned on this computer only. To back them up too, make a private repository and run git remote add origin <its address>.
ok    The claude command isn't on this computer. That's fine in the Claude desktop app; otherwise install Claude Code from https://code.claude.com/docs.
ok    The session hooks can run: bash is available.
ok    CLAUDE.md knows who you are.
ok    All 21 notes are in order.
demo  Phone relay: not connected, so Claude asks its questions at the laptop. To get them on your phone, add a Telegram bot on the setup page (npm run setup, in the template folder). It's free.

All set. Anything marked demo keeps running on made-up data until you set it up.
```

What two relay replies add to today's note:

```
## Relay
- 19:30 · sent 2 questions on mock: [[2026-12-14-6uvc]]
- 19:30 · [[2026-12-14-6uvc]] item 1 ("Send the change order for the extra labels?") · owner: "1 yes" (text, mock)
- 19:30 · [[2026-12-14-6uvc]] item 2 ("Book the print run for 2 Dec, or wait a week?") · owner: "2 wait, the paper sample isn't in" (text, mock)
```

</details>

<details>
<summary><b>Limits</b></summary>

- It's only as good as what gets written down. If a session ends suddenly, before the daily note, that session's notes are lost. The next session should notice the gap, but it can't recover what wasn't written.
- The hooks remind; they don't enforce. Whether Claude follows the standing orders depends on the model reading `CLAUDE.md`.
- Voice notes from the relay are saved and linked, not transcribed.
- WhatsApp needs Unipile, a paid service, and WhatsApp's linked-device feature.
- The vault grows. Weekly reviews keep `CLAUDE.md` short, but daily notes are never deleted, only moved to `04_Archive/`.
- Tested on Windows, with Git Bash and Windows PowerShell 5.1. The bash scripts are written for Mac too, but haven't been run on one.
- The Telegram and WhatsApp connections are tested against recorded replies, not live accounts.

</details>

<details>
<summary><b>FAQ</b></summary>

**Do I need Obsidian?** No. The notes are plain markdown. [Obsidian](https://obsidian.md), a free notes app, is a good way to read them and follow the links.

**Does it work with a model other than Claude?** The commands and hooks are Claude Code's. The vault and `CLAUDE.md` are plain text that any capable model can read.

**What happens when I switch accounts?** Nothing changes. Log in with the new account, open the same folder, and the reading order at session start puts it where the last one left off. Anything Claude Code remembers on the side is a convenience copy, and the vault wins.

**Will it put my notes on GitHub?** Only on a remote (an online copy of the repository) that you added and confirmed is private. With no remote it saves versions on your computer and stops there.

**Can I rename the assistant?** Run `node scripts/rename.mjs --assistant Friday`. The product name is `productName` in `06_Metadata/config.json`, and `--product` renames it in the README and docs.

**Why can't it tick my TODO items?** Because an open loop is a promise you made, so you close it. It can say an item looks done and ask.

**How do I run the tests?** `npm test` runs the relay's tests against recorded replies and the hook tests on a scratch copy of the demo vault. `npm run build` also runs the note checks on this folder and the demo.

</details>

## Credits and licence

- The memory-loop figure is drawn with [Hairline](https://github.com/lucasmarkes/hairline) by lucasmarkes (MIT).
- The site's two engraved hands are public domain (an 1813 etching from the Rijksmuseum, CC0, and a 1588 drawing by Hendrick Goltzius). Its motion uses [GSAP](https://gsap.com) under GSAP's own no-charge licence, not MIT.
- The folder layout follows the PARA method by Tiago Forte.
- Built for [Claude Code](https://code.claude.com/docs) by Anthropic. Messaging through the [Telegram Bot API](https://core.telegram.org/bots/api) and [Unipile](https://www.unipile.com).

The template is under the MIT licence: see [LICENSE](LICENSE). The images, fonts and GSAP files keep their own licences, listed file by file in [docs/credits.md](docs/credits.md).
