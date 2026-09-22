CREATE TABLE "content_translations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"entity_type" varchar(64) NOT NULL,
	"entity_id" uuid NOT NULL,
	"field" varchar(64) NOT NULL,
	"source_locale" varchar(10) NOT NULL,
	"target_locale" varchar(10) NOT NULL,
	"source_hash" varchar(64) NOT NULL,
	"text" text NOT NULL,
	"provider" varchar(32) NOT NULL,
	"status" varchar(32) NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_translations_status_chk" CHECK ("status" in ('machine', 'reviewed'))
);
--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "notes_locale" varchar(10);--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "body_locale" varchar(10);--> statement-breakpoint
ALTER TABLE "content_translations" ADD CONSTRAINT "content_translations_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_translations_entity_uq" ON "content_translations" USING btree ("entity_type","entity_id","field","target_locale");--> statement-breakpoint
CREATE INDEX "content_translations_search_idx" ON "content_translations" USING btree ("entity_type","field","target_locale");--> statement-breakpoint
CREATE INDEX "content_translations_review_idx" ON "content_translations" USING btree ("status","updated_at");--> statement-breakpoint
-- The seed stored translation.provider/mode with values of an earlier enum (none|deepl|google|ai,
-- manual|automatic, spec §15.4 now: inherit|none|libretranslate|deepl|llm, off|on_demand|eager).
-- Nothing could use them before Stage 11; dropping the rows makes readers use the new defaults.
DELETE FROM "settings" WHERE "key" IN ('translation.provider', 'translation.mode');
