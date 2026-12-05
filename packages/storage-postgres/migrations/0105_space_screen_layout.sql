-- Naming choice for in-space wording. Existing rows keep `{}`, which means Space.
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "screen_layout" jsonb DEFAULT '{}'::jsonb NOT NULL;
