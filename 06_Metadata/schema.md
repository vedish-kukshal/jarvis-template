---
tags: [metadata]
purpose: The frontmatter contract for every note type in the vault
updated: 2026-12-09
---
# Vault schema

Every note has YAML frontmatter that matches its type below. `node scripts/doctor.mjs` checks it.

General rules:
1. Dates are `YYYY-MM-DD`. No exceptions.
2. Tags are arrays: `tags: [people, client]`, never `tags: people`.
3. A field you genuinely don't know gets `"—"`. Never leave a required field empty, and never guess.
4. Checkboxes for actions: `- [ ]` open, `- [x]` done.
5. Every note ends with `## Related` holding `[[wikilinks]]`, and the links go both ways.

---

## People (`People/First Last.md`)

```yaml
name: String            # required
role: String            # required, e.g. "Client", "Mentor", "Mother"
company: String         # required, "—" if none
relationship: Enum      # required: family, friend, partner, team, client, prospect, mentor, investor, supplier, other
last_interaction: Date  # required, YYYY-MM-DD, or "—" if never
next_step: String       # required, one line, or "—" if none
next_step_due: Date     # optional
location: String        # optional
tags: Array             # required, always includes "people"
```

Body: `## Context` (who they are, how you know them) · `## Relationship` · `## Key notes` · `## Open commitments` (`- [ ]` items, both directions) · `## Related`.

---

## Projects (`01_Projects/Name.md`)

```yaml
name: String       # required
status: Enum       # required: active, paused, done, archived
priority: Enum     # required: high, medium, low
started: Date      # required
due: Date          # optional
owner: String      # required, who drives it
tags: Array        # required, always includes "project"
```

Body: `## Goal` (one line) · `## Current status` · `## Key numbers` · `## Key decisions` (links) · `## Actions` · `## Related`.

---

## Areas (`02_Areas/Name.md`)

```yaml
status: Enum     # required: on-track, needs-attention, neglected
updated: Date    # required, last reviewed
tags: Array      # required, always includes "area"
```

Body: `## Current state` · `## What good looks like` · `## Notes` · `## Related`.

---

## Daily notes (`Daily Notes/YYYY-MM-DD.md`)

```yaml
date: Date       # required
energy: Enum     # optional: high, medium, low (the owner's, if they say)
tags: Array      # required, always includes "daily"
```

Body: `## Priorities` · `## Session log` (one `### Session N` per session: worked on, decisions, commitments) · `## Done` · `## Decisions` · `## Commitments` · `## Relay` (only if the relay ran) · `## Open loops` · `## Tomorrow` · `## Related`.

## Weekly syntheses (`Daily Notes/YYYY-Www-weekly.md`)

```yaml
week: String     # required, e.g. "2026-W47"
start: Date      # required, the Monday
tags: Array      # required, always includes "weekly"
```

Body: `## Wins` · `## Patterns` · `## Learnings promoted to CLAUDE.md` · `## Pruned from CLAUDE.md` · `## Drift` · `## Next week` · `## Related`.

---

## Decisions (`Decisions/YYYY-MM-DD-topic.md`)

```yaml
date: Date       # required
topic: String    # required
status: Enum     # required: decided, revisiting, reversed
decided_by: String  # required, usually the owner; "relay" if made through the decision relay
project: String  # optional, a wikilink
tags: Array      # required, always includes "decision"
```

Body: `## Context` · `## Options` · `## Decision` · `## Reasoning` · `## Outcome` (filled in later) · `## Related`.

## Relay logs (`Decisions/Relay/YYYY-MM-DD-askid.md`)

Written only by `modules/messaging/relay.mjs`. One file per ask: the numbered questions, then each reply verbatim with its time. Each reply is the owner's word for that item only, at proof level A.

```yaml
date: Date       # required, the day the questions were sent
ask_id: String   # required, four characters
channel: Enum    # required: telegram, whatsapp, mock
tags: Array      # required, always includes "relay"
```

Body: `## Questions` (numbered) · `## Answers` (one line per reply: item, time, kind, the reply in quotes) · `## Related`.

---

## Goals (`Goals/Period.md`)

```yaml
period: String   # required, e.g. "2027-Q1"
status: Enum     # required: active, done, abandoned
tags: Array      # required, always includes "goals"
```

Body: one `##` per area, each goal with a measurable target and `- [ ]` items · `## Related`.

---

## Resources (`03_Resources/Topic.md`) and Learning (`Learning/Topic.md`)

```yaml
purpose: String  # required
updated: Date    # required
tags: Array      # required, includes "resource" or "learning"
```

No fixed body. Ends with `## Related`.

---

## Related
- [[CLAUDE]]
- [[00_Index]]
