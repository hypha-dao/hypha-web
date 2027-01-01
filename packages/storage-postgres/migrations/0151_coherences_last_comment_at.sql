-- #3108: when a person last commented on a signal, so Home can list signals by latest activity.
-- Written with `messages` by the discussion recount, which already reads the room on every comment.
-- Additive only: a new empty column, no row is changed. NULL means no comment recorded yet, and
-- Home then orders the signal by when it was raised. Works with the previous version live, which
-- never names it.
-- Rollback: go back in code only and leave the column.
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

ALTER TABLE "coherences" ADD COLUMN IF NOT EXISTS "last_comment_at" timestamptz;
