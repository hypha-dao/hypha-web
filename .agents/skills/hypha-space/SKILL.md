---
name: hypha-space
description: Read or write in a Hypha space through the hosted Hypha MCP, signed in as the person, to list and search signals, quests, proposals; create, update, comment on, vote on and archive signals; quest drafts and updates. Use when someone says "raise a signal", "make this a signal", "put this in Hypha", "create a signal for X", "what signals are open on X", "check the space", or "/hypha-space". Writes only on request, text shown first. Also used by hypha-coherence, as a read-only soft step in hypha-task-init, and by hypha-checkpoint (which may offer to comment on or archive a resolved signal).
audience: dev
---

# hypha-space — coherence in a Hypha space via the hosted MCP (satellite skill for hypha-web)

**Triggers:** "raise a signal", "make this a signal", "put this in Hypha", "create a signal for X",
"what signals are open on X", "close/archive this signal", "check the space", "/hypha-space".

**Who it's for:** anyone with the `hypha` block in their general `AGENTS.local.md` **and** the
`hypha_*` MCP tools present in this session. Tools missing: say so once, give the connect steps
from the procedure, and draft to `.local/` instead.

**Golden rule:** reads are free; every write shows the exact text and waits for a yes. The team
space (`hypha-platform`) is public: no secrets, no private material.

**What the tools can do today:** the capability table in the procedure. The tools actually present
in the session win over the table.

---

## Canonical procedure

Lives in `hypha-context`; read it, do not duplicate it here:
[`workflow/hypha-space.md`](../../../../hypha-context/workflow/hypha-space.md)

Resolve `hypha-context` from `.hypha-context.local/pointers.md` (`hypha_context_root`) when the
satellite exists; otherwise `../hypha-context`.
