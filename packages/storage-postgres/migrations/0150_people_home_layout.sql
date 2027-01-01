-- #3108: each person's own Home layout (widget order, hidden widgets, right-rail widgets,
-- mobile-only hides). Shape and sanitizing: packages/core/src/people/home-layout.ts.
-- Additive only: a new nullable column, no row is changed. NULL means the default layout.
-- Works with the previous version live, which never names it.
-- Rollback: go back in code only and leave the column.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "home_layout" jsonb;
