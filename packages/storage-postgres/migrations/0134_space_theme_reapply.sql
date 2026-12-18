-- Re-apply 0132_space_theme. Production applied 0133 before 0132 was merged, and
-- drizzle-kit migrate skips any migration whose journal timestamp is older than the
-- newest one applied, so 0132 never ran there. Idempotent everywhere else.
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "theme" jsonb;
