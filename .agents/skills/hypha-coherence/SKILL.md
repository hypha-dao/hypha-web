---
name: hypha-coherence
description: Capture a realisation, breakthrough or decision that touches several fronts as the right set of linked items (signals or quests in the Hypha space, GitHub issues, and context-repo updates). Plans first, confirms, then executes through hypha-space and hypha-github. Use when someone says "capture this", "this changes things", "we should record this", "make this coherent across the board", or "/hypha-coherence". Not for a single direct action (use hypha-space or hypha-github).
audience: dev
---

# hypha-coherence — one realisation, every front (satellite skill for hypha-web)

**Triggers:** "capture this", "this changes things", "we should record this", "make this coherent
across the board", "/hypha-coherence".

**Who it's for:** anyone. The Hypha part needs the hosted Hypha MCP connected (see `hypha-space`);
the GitHub part needs `github.enabled` (see `hypha-github`). Fronts that are not available are
drafted or skipped, and said so.

**What it does:** restates the realisation, looks at what already exists (space, GitHub, context),
proposes a short plan (signal / quest / issue(s) / context update / "in the app" steps) with the
links between them, confirms, executes through `hypha-space` and `hypha-github`, then answers
"what context does this change?" and records the links in the ticket's `spec.md` header
(`Signals:`).

---

## Canonical procedure

Lives in `hypha-context`; read it, do not duplicate it here:
[`workflow/coherence.md`](../../../../hypha-context/workflow/coherence.md)

Resolve `hypha-context` from `.hypha-context.local/pointers.md` (`hypha_context_root`) when the
satellite exists; otherwise `../hypha-context`.
