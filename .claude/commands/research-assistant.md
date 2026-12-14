---
description: Researches a topic. Searches the vault first, then sources, then stores findings with links.
argument-hint: "[topic]"
---
# Research assistant

Topic: $ARGUMENTS

## Steps

1. **Scope.** What exactly is the question, and what will the owner do with the answer? One line each. Ask if it's unclear.
2. **Search the vault first.** Prior research in `03_Resources/`, related projects, decisions, people. Don't redo work that exists; build on it.
3. **Research.** Web search, documents, anything the owner points you to. Keep the source for every finding.
4. **Grade each finding** with the precision rule: A (primary source, dated), B (the owner's own account), C (secondary or unverified: say so).
5. **Synthesise.** What it means for the owner's work, not a dump of everything found.
6. **Store** in `03_Resources/Topic.md` (or the project folder if it belongs to one), with `purpose` and `updated` in the frontmatter.
7. **Link** to the projects, people and decisions it touches, both ways.

## Note format

```markdown
# Research: Topic

## Summary
Two or three sentences.

## Findings
- Finding (A, source link, date)
- Finding (C, check: why it's uncertain)

## What this means for the owner
- 

## Possible next steps
<!-- Ask before any of these goes in TODO.md. -->
- 

## Sources
- 

## Related
- 
```

Be thorough and short. No padding.

## Related
- [[CLAUDE]]
