-- Renumbered from 0118 after main took that slot. Constraints must be
-- idempotent: preview Neon branches already applied the old 0118 tag.
CREATE TABLE IF NOT EXISTS "space_quest_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"quest_id" integer NOT NULL,
	"milestone_id" integer NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'todo' NOT NULL,
	"type" text DEFAULT 'engineering' NOT NULL,
	"created_by_person_id" integer,
	"created_by_name" text,
	"chat_room_id" text,
	"message_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "space_quest_task_assignees" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "space_quest_task_checklist_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" integer NOT NULL,
	"text" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "space_quest_task_activity" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" integer NOT NULL,
	"actor_person_id" integer,
	"actor_name" text NOT NULL,
	"kind" text NOT NULL,
	"from_value" text,
	"to_value" text,
	"assignee_person_id" integer,
	"assignee_name" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_tasks" ADD CONSTRAINT "space_quest_tasks_quest_id_space_quests_id_fk" FOREIGN KEY ("quest_id") REFERENCES "public"."space_quests"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_tasks" ADD CONSTRAINT "space_quest_tasks_milestone_id_space_quest_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."space_quest_milestones"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_tasks" ADD CONSTRAINT "space_quest_tasks_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_task_assignees" ADD CONSTRAINT "space_quest_task_assignees_task_id_space_quest_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."space_quest_tasks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_task_assignees" ADD CONSTRAINT "space_quest_task_assignees_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_task_checklist_items" ADD CONSTRAINT "space_quest_task_checklist_items_task_id_space_quest_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."space_quest_tasks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_task_activity" ADD CONSTRAINT "space_quest_task_activity_task_id_space_quest_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."space_quest_tasks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_task_activity" ADD CONSTRAINT "space_quest_task_activity_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "space_quest_task_activity" ADD CONSTRAINT "space_quest_task_activity_assignee_person_id_people_id_fk" FOREIGN KEY ("assignee_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_quest_tasks_quest_slug_unique" ON "space_quest_tasks" USING btree ("quest_id","slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_tasks_quest_id_idx" ON "space_quest_tasks" USING btree ("quest_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_tasks_milestone_id_idx" ON "space_quest_tasks" USING btree ("milestone_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_tasks_status_idx" ON "space_quest_tasks" USING btree ("quest_id","status");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "space_quest_task_assignees_task_person_unique" ON "space_quest_task_assignees" USING btree ("task_id","person_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_task_assignees_task_id_idx" ON "space_quest_task_assignees" USING btree ("task_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_task_assignees_person_id_idx" ON "space_quest_task_assignees" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_task_checklist_items_task_id_idx" ON "space_quest_task_checklist_items" USING btree ("task_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "space_quest_task_activity_task_id_idx" ON "space_quest_task_activity" USING btree ("task_id");
