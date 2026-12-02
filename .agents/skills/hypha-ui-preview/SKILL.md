---
name: hypha-ui-preview
description: Render UI before/after screenshots (or design mockups of two or more options) for every page and state touched, in light, dark and phone width, and share them as one private comparison page for review; then apply the developer's notes and republish to the same link. Use when someone says "show me screenshots", "before and after", "mock this up", "UI check", "let me see it", "what does it look like", or a brief asks for visual review of a UI change.
audience: dev
---

# hypha-ui-preview — before/after screenshots & mockups (satellite skill for hypha-web)

**Triggers:** "show me screenshots", "before and after", "mock this up", "UI check", "let me see
it", "what does it look like", or a brief / ticket that asks for visual review.

**Two modes:** **Before/after** (current UI before, the change after) and **Mockup** (option A / option B,
rendered with the real components, before building).

**Canonical procedure:** `workflow/ui-preview.md` in `hypha-context`. Read it and follow it
exactly. Find it at `hypha_context_root` from `.hypha-context.local/pointers.md` (fallback:
`../hypha-context`). Don't duplicate it here.

**In this repo (quick reminders; the procedure has the detail):**
- Shoot "before" before editing anything. Phone width (390 px) always; light + dark when the change
  touches colours, surfaces or the theme.
- Hard-to-reach states (host-gated, needs a DB or a session) → a local `…/preview-local/page.tsx`
  inside the right route group, rendering real components with invented sample data. Add it to
  `.git/info/exclude`, `notFound()` in production, move it out of the tree before `next build`.
  Never commit it.
- Dev server: `pnpm exec next dev --turbopack --port <free port>` in `apps/web`. New Tailwind classes
  need `pnpm --filter @hypha-platform/ui-utils build` (apps/web imports the prebuilt
  `packages/ui-utils/dist/global.css`).
- Playwright from the root `@playwright/test`, installed Chrome, theme via `localStorage['theme']`
  in an init script, full-page shots, console checked for hydration warnings. Output under
  `.local/ui-preview/<ticket>/` (gitignored).
- The comparison page is private: never link it or post screenshots in GitHub text. Mockups use the
  stack in [`hypha-ui-stack`](../hypha-ui-stack/SKILL.md).
