-- One transaction can carry the user operations of several people (an ERC-4337 bundle), so two
-- operations may share a transaction hash.
DROP INDEX IF EXISTS "app_operations_tx_hash_unique";--> statement-breakpoint
-- A reported user operation hash is a lookup handle: it belongs to one operation only once the
-- chain confirmed it.
DROP INDEX IF EXISTS "app_operations_user_op_hash_unique";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_operations_confirmed_user_op_unique" ON "app_operations" USING btree ("user_op_hash") WHERE "status" = 'confirmed';--> statement-breakpoint
-- The next block to look for the user operation in; null before the first search.
ALTER TABLE "app_operations" ADD COLUMN IF NOT EXISTS "search_block" bigint;
