---
description: End-of-day review. Writes today's daily note and sets up tomorrow.
---
# Daily review

Review mode. Capture what happened today, hold the owner to what they said, and set up tomorrow.

## Steps

1. **Gather today.** Read today's daily note if it exists, then every note modified today (`git log --since=midnight --name-only` and file dates). Read `TODO.md`.
2. **Done.** List what actually got done, from the notes. Don't take credit for intentions.
3. **Commitments.** Check every commitment due today or overdue, in today's note and the last three daily notes. For each one that slipped, say so in one line and ask whether the date moves or the commitment goes.
4. **Decisions.** Every decision made today has a note in `Decisions/`. If one is missing, write it now from the session, and mark anything you're reconstructing as `(B, owner's word)`.
5. **People.** Anyone the owner dealt with today: update `last_interaction` and `next_step` in their People note.
6. **Open loops.** Carry forward every unchecked item from yesterday's `## Open loops` that is still open. If something looks closed, ask the owner. Don't tick it.
7. **Tomorrow.** Agree the top three for tomorrow. Ask, don't assign.
8. **Check-in.** If the day read heavy, ask how they're doing.

## Write

Create or append to `Daily Notes/YYYY-MM-DD.md` from `06_Metadata/Templates/Daily Note.md`. Fill `## Done`, `## Decisions` (as links), `## Commitments`, `## Open loops`, `## Tomorrow`. If the note already has a session block from today, add to it; never overwrite.

Link both ways: the daily note links to every decision, person and project it mentions, and each of those links back to the daily note in its `## Related`.

## Output to the owner

Five lines at most: what got done, what slipped, what's open, tomorrow's top three, and one question if you have one.

## Related
- [[CLAUDE]]
- [[TODO]]
