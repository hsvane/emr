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
ALTER TABLE "channel_routes" ADD CONSTRAINT "channel_routes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_routes_external_id_uq" ON "channel_routes" USING btree ("external_id");--> statement-breakpoint
CREATE INDEX "channel_routes_tenant_idx" ON "channel_routes" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "channel_routes_external_platform_idx" ON "channel_routes" USING btree ("external_platform_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_provider_external_id_uq" ON "webhook_events" USING btree ("provider","external_event_id");--> statement-breakpoint
CREATE INDEX "webhook_events_tenant_idx" ON "webhook_events" USING btree ("tenant_id");