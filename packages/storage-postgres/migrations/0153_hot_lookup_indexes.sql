-- Indexes for lookups that ran as sequential scans: "documents" had only its primary key and the
-- full-text index, "spaces" nothing on parent_id or web3_space_id, "memberships" only
-- (person_id, space_id), and "people" only lower(btrim(web3_address)), which does not serve the
-- upper(web3_address) form most queries use.
-- Additive only: no query or constraint changes. Not CONCURRENTLY (migrations run in a transaction),
-- so each CREATE INDEX blocks writes to its table while it builds.
-- Rollback: DROP INDEX IF EXISTS "documents_slug_idx", "documents_space_id_idx",
--   "documents_web3_proposal_id_idx", "spaces_parent_id_idx", "spaces_web3_space_id_idx",
--   "memberships_space_id_person_id_idx", "people_web3_address_upper_idx";
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE INDEX IF NOT EXISTS "documents_slug_idx" ON "documents" USING btree ("slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documents_space_id_idx" ON "documents" USING btree ("space_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documents_web3_proposal_id_idx" ON "documents" USING btree ("web3_proposal_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "spaces_parent_id_idx" ON "spaces" USING btree ("parent_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "spaces_web3_space_id_idx" ON "spaces" USING btree ("web3_space_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memberships_space_id_person_id_idx" ON "memberships" USING btree ("space_id","person_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "people_web3_address_upper_idx" ON "people" USING btree (upper("web3_address"));
