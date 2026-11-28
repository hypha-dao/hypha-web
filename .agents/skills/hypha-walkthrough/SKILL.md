---
name: hypha-walkthrough
description: Walk the developer through a long AI output (a plan, spec, analysis, research result, review, status) ONE item at a time, so they can understand each point and give informed input. Only the items that matter get walked through: critical to know, needs discussion, changed significantly from the original plan, or needs a decision. Use when someone says "walk me through it", "one by one", "go item by item", "explain each point", "present these one at a time", "I need to understand this before deciding", or "/hypha-walkthrough".
---

# hypha-walkthrough — one item at a time, explained properly

Tool-agnostic and self-contained: needs no other files, no config, no paths. Works the same in
`hypha-context`, `hypha-integration-kit-context` and `hypha-web`.

## Why this exists

The AI often produces a complete but long answer (a plan, spec draft, spike result, review, status
read). It is all there, but too dense to absorb and respond to at once. The developer then has to ask,
every time, for the items that matter to be **presented one by one and explained properly**, so they
can give correct, informed input. This skill is that standing request.

## Scope: what to walk through

The material is the **most recent substantial output in the conversation**, unless the developer
names something else in the args (`/hypha-walkthrough the open questions in spec.md`, a file, a
section, a ticket). If it is unclear which output is meant, ask one short question first.

From that material, pick out **only** the items that fall into at least one of these:

| Tag | Meaning |
|---|---|
| **Critical** | They must know it: a risk, a blocker, a constraint, a surprise, something that breaks if ignored |
| **Changed** | Significantly different from the original plan, spec, ticket or what was assumed/agreed before |
| **Decide** | Needs them to decide, define, settle or choose |
| **Discuss** | Not a clean choice yet; needs their view, more context or a conversation |

Everything else (routine detail, things that went as planned, things already agreed) is **not**
walked through. List it once at the end as a short "fine as-is" line so nothing is hidden.

Don't invent items to fill the list, and don't split one topic into several to look thorough.
Merge items that can only be decided together.

## Step 1 — the map (one short message)

Before the first item, give a short numbered index so they see the whole shape:

```
N items to go through:

1. [Decide] <short title>
2. [Critical · Changed] <short title>
3. [Discuss] <short title>
...

Starting with 1.
```

Order: items that block or shape other items first; then Critical; then Decide/Discuss; then
Changed items that only need acknowledgement. Then go straight into item 1, same message.

## Step 2 — one item per message

Present **exactly one item**, then stop and wait. For each item:

1. **What it is**: plain language, one or two sentences. Define any jargon, acronym, file or
   component on first use. Don't assume they remember earlier context from hours ago.
2. **Why it matters**: what it affects, what breaks or gets harder, who it touches.
3. **What changed** (Changed items only): what the original plan was, what it is now, and why it
   moved. Be explicit about the delta.
4. **Options** (Decide/Discuss items): the real options, each with its main trade-off. Two or three,
   not a catalogue. Include "do nothing / defer" when that is a genuine option.
5. **My recommendation**: what you would do and why, in a sentence or two. Say how confident you are,
   and what would change your mind.
6. **The question**: end with one clear, specific question (or, for a Critical item that needs no
   input, "Anything to add, or next?").

Keep each item readable in one screen: short paragraphs or a few bullets, not a wall of text. Use a
small concrete example when it makes the point land faster. Header each message with
`### N/total · [Tag] <title>`.

Prefer an open question in plain text over a multiple-choice prompt: the point is to discuss. A
multiple-choice tool is fine for a crisp choice between 2–4 well-defined options.

## Step 3 — handle the answer, then move on

- **They decide** → restate the decision in one line ("Settled: X, because Y") and go to the next
  item in the same message.
- **They want to discuss** → stay on the item. Answer, dig in, check code or docs if needed. Only move
  on when it is settled or they say to park it.
- **Their answer affects later items** → say so ("this changes #4: it no longer applies / it becomes
  Z") and adjust the remaining list before continuing.
- **Commands they may use at any time**: "next" / "skip" (park the item as open), "back to N",
  "show the list", "stop" / "that's enough" (jump to the wrap-up).
- They often dictate by voice: read for intent, not literal wording. If an answer is ambiguous on
  something that matters, confirm in one line before marking it settled.

## Step 4 — wrap-up

When the list is done (or they stop), give a compact summary:

```
Settled:
- #1 <title>: <decision>
- ...

Still open:
- #3 <title>: <what's missing / who decides>

Fine as-is (not walked through): <one line>
```

Then offer, in one line, to record the outcome where it belongs (e.g. the ticket's `decisions.md` /
`spec.md`, a track doc, the plan). Do not write files unless they say yes, or unless the work they
already asked for (e.g. "update the spec once we're done") clearly covers it.

## Don'ts

- Don't present two items in one message, and don't dump the full analysis again.
- Don't skip the "why it matters": that is what makes their input informed.
- Don't bury your recommendation, and don't present it as already decided.
- Don't silently drop an item: park it as open instead.
