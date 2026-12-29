-- Space-wide Task Board tab. Additive only: off for every space until it turns the screen on.
-- Works with the previous version live: it never names this column.
ALTER TABLE "spaces" ADD COLUMN IF NOT EXISTS "task_board_enabled" boolean DEFAULT false NOT NULL;
