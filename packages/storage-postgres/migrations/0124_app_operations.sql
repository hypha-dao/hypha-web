-- App operations (#3010): what an app prepared for a person, approved and signed by the person
-- on a Hypha page. Lives in every database (each channel's own), next to the rows it produces.
CREATE TABLE IF NOT EXISTS "app_operations" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"person_id" integer NOT NULL,
	"type" text NOT NULL,
	"input" jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"approved_at" timestamp with time zone,
	"user_op_hash" text,
	"tx_hash" text,
	"result" jsonb,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_operations_status_check" CHECK ("status" in ('pending', 'signing', 'submitted', 'confirmed', 'rejected', 'failed')),
	CONSTRAINT "app_operations_type_check" CHECK ("type" in ('space.create'))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "app_operations" ADD CONSTRAINT "app_operations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_operations_idempotency_unique" ON "app_operations" USING btree ("client_id","person_id","idempotency_key");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_operations_user_op_hash_unique" ON "app_operations" USING btree ("user_op_hash") WHERE "user_op_hash" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "app_operations_tx_hash_unique" ON "app_operations" USING btree ("tx_hash") WHERE "tx_hash" is not null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "app_operations_open_idx" ON "app_operations" USING btree ("client_id","person_id","type","status");
