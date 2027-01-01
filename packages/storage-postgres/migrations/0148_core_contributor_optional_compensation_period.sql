-- Core contributor compensation period becomes optional: a role may be
-- proposed without stating expected compensation or the period it covers.
-- Expected compensation itself needs no change: "payouts" is a jsonb list
-- that already defaults to empty.
-- Drops NOT NULL only. The CHECK on the allowed periods stays and lets NULL
-- through; no row is rewritten and existing values are kept.
-- Idempotent: DROP NOT NULL on a column that is already nullable does nothing.
-- Works with the previous version live: it always writes a period.
-- Rollback: go back in code only and leave the column nullable. The previous
--   version does not list a role whose period is NULL. To restore NOT NULL,
--   first give those rows a period, then:
--   ALTER TABLE space_core_contributors ALTER COLUMN compensation_period SET NOT NULL;
-- Hand-authored (repo convention; drizzle-kit generate/migrate/push are not
-- used for authoring).

ALTER TABLE "space_core_contributors" ALTER COLUMN "compensation_period" DROP NOT NULL;
