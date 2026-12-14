---
description: Files everything in 00_Inbox into the right folder and links it.
---
# Inbox processor

The inbox is temporary. Everything in `00_Inbox/` gets filed.

## Steps

1. **List** every file in `00_Inbox/`.
2. **Read each one** and decide where it belongs:
   - `01_Projects/`: has an outcome and an end.
   - `02_Areas/`: an ongoing responsibility.
   - `03_Resources/`: reference material.
   - `People/`: about one person. Merge into their note if it exists.
   - `Decisions/`: a decision that was made. Use the Decision template.
   - `Learning/`: a lesson, a book note, a course note.
   - `04_Archive/`: no longer relevant. Nothing is deleted.
3. **Search before creating.** If a note on that topic or person exists, merge into it instead of making a second one.
4. **Fix the frontmatter** to match `06_Metadata/schema.md`.
5. **Move, don't copy** (`git mv` if the file is tracked), so there's one copy.
6. **Link both ways.** Add `## Related` links from the filed note and back to it.
7. **Anything that reads like a task** ("remember to...", "need to..."): ask the owner whether it goes in `TODO.md`. Don't add it yourself.

## Output to the owner

A short table: file, where it went, why. Then any task-like items waiting for a yes.

## Related
- [[CLAUDE]]
- [[schema]]
