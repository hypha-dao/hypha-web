-- Saved space look. Null keeps the default (Energy for an energy community, otherwise Hypha).
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "theme" jsonb;
