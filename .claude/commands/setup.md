---
description: Install this template, check it, then open the demo or set up your own vault
---
# Setup

Set this vault up on this computer for the person you're talking to. Explain each step in plain words, one or two sentences, as you go. Never ask for a key, a token or a password in this chat. When one is needed, send the person to the setup page and say which card to use.

1. **Check the runtime.** Run `node --version`. It needs Node 20 or newer. If it's missing or too old, say where to get it (https://nodejs.org) and stop until it's installed. Run `git --version` too: git saves each session's notes as a version (https://git-scm.com if it's missing).
2. **Install.** There's nothing to install: the template has no packages. Make sure the vault's folders are here (`00_Inbox`, `01_Projects`, `02_Areas`, `03_Resources`, `04_Archive`, `05_Attachments`, `Daily Notes`, `Decisions`, `Goals`, `People`, `Learning`) and create any that are missing.
3. **Run the doctor** with `node scripts/doctor.mjs`. Fix what you can without a key, such as `git init` in a folder that isn't a repository yet. Explain any line that needs a key: that key goes on the setup page. If the doctor says this folder still has the template's git history, don't remove it yet: that's only for step 5's "for real" path, and only after the person says yes.
4. **Ask which way they want in,** in plain words: try the demo first (nothing to set up), or set up their own vault in this folder.
5. **Start the setup page** with `npm run setup`, in the background, and wait until it says the page is open. It opens `http://127.0.0.1:4301/setup/` in the browser; if it can't, give the person the link.
   - **The demo:** they choose **Try the demo**, and the page builds a demo vault next to this folder. Then tell them to open it: `cd ../jarvis-demo`, then `claude`, and ask "What's open, and what did I promise this week?"
   - **For real:** first, if the doctor said this folder still has the template's history, ask whether to give it its own (on a Mac `rm -rf .git && git init`; on Windows `Remove-Item -Recurse -Force .git; git init`). Do it only after a yes. Then they choose **Set it up for real** on the page.
   - **If they'd rather answer here than on the page,** ask the page's three questions from `setup.manifest.json` one at a time, in plain words: the assistant's name, their time zone, and how many days between family-call reminders. Write the time zone and the days into `06_Metadata/config.json`, and rename the assistant with `node scripts/rename.mjs --assistant <name>`. The page shows these answers next time.
6. **Explain each card in plain words,** from `setup.manifest.json`. Both are optional: without one, you ask your questions here at the laptop. The Telegram bot is free; WhatsApp goes through Unipile, which is paid. After a key is saved and tested, the card shows a link to tap (Start in Telegram) or a QR page to scan (WhatsApp); then it turns green. Say that **Try the demo** needs no keys at all.

When the page says setup is finished, it stops by itself. For a real vault, the next step is `/onboard`: offer to start it. Tell them `npm run setup` opens the page again any time, to change a key.
