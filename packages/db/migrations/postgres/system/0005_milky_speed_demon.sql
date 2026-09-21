CREATE TABLE "cache_entries" (
	"key" varchar(255) PRIMARY KEY NOT NULL,
	"value" "bytea" NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "encryption_keys" (
	"kid" varchar(64) PRIMARY KEY NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp (3) with time zone,
	"rotated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"topic" varchar(120) NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "locks" (
	"name" varchar(255) PRIMARY KEY NOT NULL,
	"owner" varchar(128) NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" varchar(255) PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"window_start" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cron_schedules" (
	"key" varchar(120) PRIMARY KEY NOT NULL,
	"scope" varchar(32) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"schedule" varchar(120),
	"timezone" varchar(64) DEFAULT 'UTC' NOT NULL,
	"tenant_adjustable" boolean DEFAULT true NOT NULL,
	"orphaned" boolean DEFAULT false NOT NULL,
	"next_run_at" timestamp (3) with time zone,
	"last_run_at" timestamp (3) with time zone,
	"updated_by" uuid,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cron_schedules_scope_chk" CHECK ("scope" in ('platform', 'tenant'))
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"queue" varchar(32) NOT NULL,
	"data" jsonb NOT NULL,
	"run_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"max_attempts" integer NOT NULL,
	"singleton_key" varchar(255),
	"started_at" timestamp (3) with time zone,
	"lease_until" timestamp (3) with time zone,
	"last_error" varchar(2000),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant_cron_state" (
	"tenant_id" uuid NOT NULL,
	"key" varchar(120) NOT NULL,
	"last_run_at" timestamp (3) with time zone,
	"last_status" varchar(32),
	CONSTRAINT "tenant_cron_state_tenant_id_key_pk" PRIMARY KEY("tenant_id","key"),
	CONSTRAINT "tenant_cron_state_last_status_chk" CHECK ("last_status" in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "channel_routes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"external_id" varchar(256) NOT NULL,
	"external_platform_id" varchar(256) NOT NULL,
	"tenant_channel_id" varchar(36) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" varchar(32) NOT NULL,
	"external_event_id" varchar(256) NOT NULL,
	"tenant_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"subject" varchar(128) NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp (3) with time zone,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "impersonation_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"platform_user_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"role_key" varchar(64) NOT NULL,
	"reason" varchar(500) NOT NULL,
	"started_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp (3) with time zone,
	"end_reason" varchar(64)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"impersonator_user_id" uuid,
	"role_key" varchar(64),
	"state" varchar(32) NOT NULL,
	"mfa_verified_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp (3) with time zone NOT NULL,
	"absolute_expires_at" timestamp (3) with time zone NOT NULL,
	"ip" varchar(64),
	"user_agent" varchar(512),
	"reason" varchar(500),
	CONSTRAINT "sessions_state_chk" CHECK ("state" in ('active', 'pending_mfa'))
);
--> statement-breakpoint
CREATE TABLE "tenant_migration_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" varchar(32) NOT NULL,
	"step" varchar(200),
	"from_version" integer NOT NULL,
	"to_version" integer NOT NULL,
	"status" varchar(32) NOT NULL,
	"error" text,
	"started_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp (3) with time zone,
	CONSTRAINT "tenant_migration_runs_kind_chk" CHECK ("kind" in ('provision', 'migrate', 'deprovision')),
	CONSTRAINT "tenant_migration_runs_status_chk" CHECK ("status" in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" varchar(64) NOT NULL,
	"name" varchar(200) NOT NULL,
	"status" varchar(32) NOT NULL,
	"db_mode" varchar(32) NOT NULL,
	"db_url_enc" text,
	"db_readonly_url_enc" text,
	"schema_version" integer DEFAULT 0 NOT NULL,
	"default_locale" varchar(10) NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"owner_email" varchar(254),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"suspended_at" timestamp (3) with time zone,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "tenants_status_chk" CHECK ("status" in ('provisioning', 'active', 'suspended', 'deleting', 'deleted')),
	CONSTRAINT "tenants_db_mode_chk" CHECK ("db_mode" in ('managed', 'external'))
);
--> statement-breakpoint
ALTER TABLE "tenant_cron_state" ADD CONSTRAINT "tenant_cron_state_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_routes" ADD CONSTRAINT "channel_routes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_attempts" ADD CONSTRAINT "auth_attempts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "impersonation_sessions" ADD CONSTRAINT "impersonation_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_migration_runs" ADD CONSTRAINT "tenant_migration_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cache_entries_expires_idx" ON "cache_entries" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "events_topic_created_idx" ON "events" USING btree ("topic","created_at");--> statement-breakpoint
CREATE INDEX "jobs_queue_status_run_at" ON "jobs" USING btree ("queue","run_at","id");--> statement-breakpoint
CREATE INDEX "jobs_singleton_key" ON "jobs" USING btree ("singleton_key");--> statement-breakpoint
CREATE UNIQUE INDEX "channel_routes_external_id_uq" ON "channel_routes" USING btree ("external_id");--> statement-breakpoint
CREATE INDEX "channel_routes_tenant_idx" ON "channel_routes" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "channel_routes_external_platform_idx" ON "channel_routes" USING btree ("external_platform_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_provider_external_id_uq" ON "webhook_events" USING btree ("provider","external_event_id");--> statement-breakpoint
CREATE INDEX "webhook_events_tenant_idx" ON "webhook_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_attempts_subject_uq" ON "auth_attempts" USING btree ("tenant_id","subject");--> statement-breakpoint
CREATE INDEX "impersonation_sessions_tenant_idx" ON "impersonation_sessions" USING btree ("tenant_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_hash_uq" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "sessions_absolute_expires_idx" ON "sessions" USING btree ("absolute_expires_at");--> statement-breakpoint
CREATE INDEX "tenant_migration_runs_tenant_idx" ON "tenant_migration_runs" USING btree ("tenant_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tenants_slug_uq" ON "tenants" USING btree ("slug");