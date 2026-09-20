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
CREATE TABLE "tenant_cron_state" (
	"tenant_id" uuid NOT NULL,
	"key" varchar(120) NOT NULL,
	"last_run_at" timestamp (3) with time zone,
	"last_status" varchar(32),
	CONSTRAINT "tenant_cron_state_tenant_id_key_pk" PRIMARY KEY("tenant_id","key"),
	CONSTRAINT "tenant_cron_state_last_status_chk" CHECK ("last_status" in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "tenant_cron_state" ADD CONSTRAINT "tenant_cron_state_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;