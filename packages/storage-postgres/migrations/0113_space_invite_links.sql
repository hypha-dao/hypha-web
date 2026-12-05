-- Shareable space invite links (Discord-style). One short code per space.
-- Layout, language, and appearance travel on the URL, not in this row.
-- Personal invites also remember the defaults chosen when they were sent,
-- so the dashboard link opens the same way as the email.
-- Hand-authored (repo convention; drizzle-kit generate is not used for authoring).

ALTER TABLE "space_member_invites" ADD COLUMN IF NOT EXISTS "layout" text;
--> statement-breakpoint
ALTER TABLE "space_member_invites" ADD COLUMN IF NOT EXISTS "locale" text;
--> statement-breakpoint
ALTER TABLE "space_member_invites" ADD COLUMN IF NOT EXISTS "theme" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "space_invite_links" (
  "id" serial PRIMARY KEY NOT NULL,
  "space_id" integer NOT NULL,
  "inviter_person_id" integer NOT NULL,
  "code" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "space_invite_links_space_id_spaces_id_fk"
    FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE no action ON UPDATE no action,
  CONSTRAINT "space_invite_links_inviter_person_id_people_id_fk"
    FOREIGN KEY ("inviter_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_invite_links_code_unique"
  ON "space_invite_links" USING btree ("code");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_invite_links_space_unique"
  ON "space_invite_links" USING btree ("space_id");
