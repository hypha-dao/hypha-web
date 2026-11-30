-- One wallet address per person. Case-insensitive; rows without an address are left out.
-- Applies only when no two people hold the same address (check before running, read-only):
--   select lower(btrim(web3_address)), count(*) from people
--   where web3_address is not null and btrim(web3_address) <> ''
--   group by 1 having count(*) > 1;
-- Rollback: DROP INDEX IF EXISTS "people_web3_address_lower_unique";
-- Hand-authored (repo convention: IF NOT EXISTS; drizzle-kit generate/migrate/push are not used for authoring).

CREATE UNIQUE INDEX IF NOT EXISTS "people_web3_address_lower_unique" ON "people" (lower(btrim("web3_address"))) WHERE "web3_address" IS NOT NULL AND btrim("web3_address") <> '';
