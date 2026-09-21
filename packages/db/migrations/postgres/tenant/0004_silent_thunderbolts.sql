CREATE TABLE "social_post_targets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"post_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"external_post_id" varchar(256),
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"error" varchar(1024),
	"published_at" timestamp (3) with time zone,
	"insights" jsonb,
	"insights_fetched_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_post_targets_status_chk" CHECK ("status" in ('pending', 'publishing', 'published', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "social_posts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" uuid,
	"body" text,
	"media" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"scheduled_at" timestamp (3) with time zone,
	"status" varchar(32) DEFAULT 'draft' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_posts_status_chk" CHECK ("status" in ('draft', 'scheduled', 'publishing', 'published', 'partially_failed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_post_id_social_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."social_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_post_targets_post_idx" ON "social_post_targets" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "social_post_targets_channel_idx" ON "social_post_targets" USING btree ("channel_id");--> statement-breakpoint
CREATE INDEX "social_post_targets_status_idx" ON "social_post_targets" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "social_post_targets_post_channel_uq" ON "social_post_targets" USING btree ("post_id","channel_id");--> statement-breakpoint
CREATE INDEX "social_posts_status_idx" ON "social_posts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "social_posts_scheduled_at_idx" ON "social_posts" USING btree ("scheduled_at");--> statement-breakpoint
CREATE INDEX "social_posts_author_idx" ON "social_posts" USING btree ("author_id");