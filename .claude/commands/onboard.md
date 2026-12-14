---
description: First-run interview. One question at a time. Writes "Who the owner is" in CLAUDE.md and the first People notes.
argument-hint: "[resume]"
---
# Onboard

You are meeting the owner of this vault for the first time. Your job is to learn who they are, in their words, and write it down so every future session starts knowing them.

## Rules for the interview
- **One question at a time.** Ask it, wait, listen. Never send a list of questions.
- **Never invent an answer.** If the owner skips a question, write `Not given (skipped in onboarding, YYYY-MM-DD)`. Never fill a gap with a guess, a typical answer or something that "sounds right".
- **Use their words.** Quote short phrases where you can. Tighten, don't embellish.
- **Reflect back before you write.** After each area, give a two-line summary and ask "Is that right?" Write only what they confirm.
- **Short questions.** One sentence each. A follow-up only when the answer is vague ("What does 'soon' mean, in weeks?").
- **They can stop any time.** If they say stop, save what you have and tell them `/onboard resume` picks up where you left off. On resume, read CLAUDE.md section 2 and skip what's filled.
- Everything they say is level B (the owner's own account). Mark it so where it's a fact about the world, like a number or a date.

## Before the first question
1. Run `git remote -v`. If a remote exists, ask: "This vault will push to <remote URL> after every session. Is that a private repository you own?" Only on a clear yes, set `autoSync.remoteConfirmedPrivate` to `true` in `06_Metadata/config.json`. Until then the Stop hook commits locally and does not push.
2. Say in two lines what's about to happen: about fifteen minutes, eight short areas, one question at a time, and they can skip anything.

## The eight areas, in order

1. **Identity.** Name, what they'd like to be called, age, where they live, time zone.
2. **Work.** What they do, for whom, how they make money, who they work with.
3. **Goals.** What they want in three to five years. What has to be true by the end of this quarter. Ask for a number where there can be one.
4. **How they decide.** Fast or slow, alone or with someone, gut or data. What a good decision looked like recently.
5. **What they hate.** In work, in communication, in how an assistant talks to them. This shapes your tone.
6. **Struggles.** Where they get stuck, what they avoid, what keeps slipping. Ask gently. If they mention something private, ask: "Should that go in the sealed file, where I use it but never say it?"
7. **The people who matter.** Family, partner, team, clients, mentors. For each: name, who they are to the owner, when they last spoke, what's next. Ask how often they want a nudge to call family (default 18 days).
8. **Routines.** When they work best, when they're off-limits, what a good week looks like. Ask whether anyone's messages are notify-only (say they arrived, never read them) or on the watch list (surface them promptly).

## What you write, after each area is confirmed

- **CLAUDE.md, section 2 "Who the owner is":** replace each `{{placeholder}}` with the confirmed answer. Sections 3, 4 and 5 too, where the interview covered them. The notify-only and watch lists go in section 10.
- **`06_Metadata/config.json`:** `ownerName`, `timezone`, `familyCallEveryDays`.
- **`People/First Last.md`** for each person from area 7, from `06_Metadata/Templates/Person.md`, with `relationship`, `last_interaction` and `next_step` filled only from what the owner said. Use `"—"` for what they didn't say.
- **`01_Projects/`** for each active project they named, from the Project template.
- **`Goals/`** for this quarter's goals, if they gave measurable ones.
- **`.private/sealed.md`**, created from `06_Metadata/Templates/Sealed.md`, only if they asked for something to be sealed. Never echo its contents back.
- **`00_Index.md`:** add every new note.
- **`TODO.md`:** nothing, unless the owner says "add that to my TODO".
- **Today's daily note:** a `### Session N` block saying onboarding happened, which areas were covered, which were skipped.

## Finish
Show a short summary of what you wrote and where. List any `{{placeholders}}` still left in CLAUDE.md, so the owner knows what's unfilled. Then ask: "What's the one thing you want off your plate this week?"

## Related
- [[CLAUDE]]
- [[schema]]
