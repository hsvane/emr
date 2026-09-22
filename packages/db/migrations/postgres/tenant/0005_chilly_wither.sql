CREATE TABLE "ai_interactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" varchar(32) NOT NULL,
	"task_key" varchar(120),
	"task_id" uuid,
	"conversation_id" uuid,
	"provider" varchar(64) NOT NULL,
	"model" varchar(120) NOT NULL,
	"request" jsonb,
	"response" jsonb,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"status" varchar(32) NOT NULL,
	"error_code" varchar(64),
	"error" text,
	"rating" varchar(32),
	"correction" text,
	"feedback_by" uuid,
	"feedback_at" timestamp (3) with time zone,
	"requested_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_interactions_kind_chk" CHECK ("kind" in ('chat', 'vision', 'stt', 'tts', 'agent', 'test')),
	CONSTRAINT "ai_interactions_status_chk" CHECK ("status" in ('succeeded', 'failed', 'timeout', 'cancelled')),
	CONSTRAINT "ai_interactions_rating_chk" CHECK ("rating" in ('up', 'down'))
);
--> statement-breakpoint
CREATE TABLE "ai_lessons" (
	"id" uuid PRIMARY KEY NOT NULL,
	"task_key" varchar(120),
	"trigger" varchar(32) NOT NULL,
	"summary" varchar(500) NOT NULL,
	"instruction" text NOT NULL,
	"source_interaction_id" uuid,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_lessons_trigger_chk" CHECK ("trigger" in ('failure', 'feedback', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "ai_interactions" ADD CONSTRAINT "ai_interactions_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_interactions" ADD CONSTRAINT "ai_interactions_feedback_by_users_id_fk" FOREIGN KEY ("feedback_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_interactions" ADD CONSTRAINT "ai_interactions_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_lessons" ADD CONSTRAINT "ai_lessons_source_interaction_id_ai_interactions_id_fk" FOREIGN KEY ("source_interaction_id") REFERENCES "public"."ai_interactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_lessons" ADD CONSTRAINT "ai_lessons_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_interactions_kind_idx" ON "ai_interactions" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "ai_interactions_conversation_idx" ON "ai_interactions" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "ai_interactions_task_idx" ON "ai_interactions" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "ai_interactions_requested_by_idx" ON "ai_interactions" USING btree ("requested_by","created_at");