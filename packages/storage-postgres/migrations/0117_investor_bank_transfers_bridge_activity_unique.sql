-- #2961: a Bridge activity must live on at most one investor_bank_transfers row.
-- 0116 already created this index; IF NOT EXISTS keeps the file safe if 0116 applied.
CREATE UNIQUE INDEX IF NOT EXISTS "investor_bank_transfers_bridge_activity_unique"
  ON "investor_bank_transfers" ("bridge_activity_id")
  WHERE "bridge_activity_id" IS NOT NULL;
