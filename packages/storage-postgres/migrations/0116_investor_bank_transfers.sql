-- Investor bank-transfer purchases of HYPHA (#2821).
-- At most one OPEN pending row per person; received rows are kept as
-- history. Each pending row has a unique HYPHA-XXXXXXXX reference. Bridge
-- deposits are matched by that reference; unmatched deposits are stored for
-- a manual match. Hand-authored (repo convention: drizzle-kit generate is
-- not used for authoring). DROP + CREATE keeps the person unique index
-- idempotent when this file is edited in place before it is applied.
CREATE TABLE IF NOT EXISTS "investor_bank_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" integer,
	"wallet_address" text,
	"transfer_reference" text,
	"status" text NOT NULL,
	"intended_amount" numeric(18, 2),
	"intended_currency" text,
	"intended_hypha_amount" numeric(18, 2),
	"intended_eur_usd_rate" numeric(18, 6),
	"received_amount" numeric(18, 2),
	"received_currency" text,
	"bridge_activity_id" text,
	"submitted_at" timestamp,
	"received_at" timestamp,
	"notified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "investor_bank_transfers_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "people"("id"),
	CONSTRAINT "investor_bank_transfers_status_check" CHECK ("status" IN ('pending', 'received', 'unmatched'))
);
--> statement-breakpoint
DROP INDEX IF EXISTS "investor_bank_transfers_person_id_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "investor_bank_transfers_person_id_unique" ON "investor_bank_transfers" ("person_id") WHERE "person_id" IS NOT NULL AND "status" = 'pending';
--> statement-breakpoint
DROP INDEX IF EXISTS "investor_bank_transfers_reference_unique";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "investor_bank_transfers_reference_unique" ON "investor_bank_transfers" ("transfer_reference") WHERE "transfer_reference" IS NOT NULL AND "person_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "investor_bank_transfers_bridge_activity_unique" ON "investor_bank_transfers" ("bridge_activity_id") WHERE "bridge_activity_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "investor_bank_transfers_status_idx" ON "investor_bank_transfers" ("status");
--> statement-breakpoint
ALTER TABLE "investor_bank_transfers" ADD COLUMN IF NOT EXISTS "intended_eur_usd_rate" numeric(18, 6);
