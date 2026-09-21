CREATE TABLE "channels" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" varchar(32) NOT NULL,
	"external_id" varchar(256) NOT NULL,
	"external_platform_id" varchar(256) NOT NULL,
	"name" varchar(256) NOT NULL,
	"picture" varchar(2048),
	"access_token_enc" text NOT NULL,
	"status" varchar(32) DEFAULT 'active' NOT NULL,
	"mfa_sender" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "channels_type_chk" CHECK ("type" in ('whatsapp', 'facebook', 'instagram')),
	CONSTRAINT "channels_status_chk" CHECK ("status" in ('active', 'needs_reauth', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "contact_identities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contact_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"external_contact_id" varchar(256) NOT NULL,
	"external_platform_id" varchar(256) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" varchar(256),
	"picture" varchar(2048),
	"source_locale" varchar(5) DEFAULT 'en',
	"timezone" varchar(40),
	"notes" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contact_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"status" varchar(32) DEFAULT 'open' NOT NULL,
	"assigned_to_id" uuid,
	"last_message_at" timestamp (3) with time zone,
	"window_expires_at" timestamp (3) with time zone,
	"unread_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_status_chk" CHECK ("status" in ('open', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "message_attachments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"message_id" uuid NOT NULL,
	"type" varchar(32) NOT NULL,
	"mime_type" varchar(64),
	"size" integer,
	"url" varchar(2048),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_attachments_type_chk" CHECK ("type" in ('image', 'video', 'audio', 'document'))
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"direction" varchar(32) NOT NULL,
	"type" varchar(32) NOT NULL,
	"body" text,
	"payload" jsonb,
	"external_id" varchar(256),
	"status" varchar(32) DEFAULT 'queued' NOT NULL,
	"error_message" varchar(1024),
	"idempotency_key" varchar(256),
	"received_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_direction_chk" CHECK ("direction" in ('inbound', 'outbound')),
	CONSTRAINT "messages_type_chk" CHECK ("type" in ('text', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'template', 'interactive', 'reaction', 'unsupported')),
	CONSTRAINT "messages_status_chk" CHECK ("status" in ('queued', 'sent', 'delivered', 'read', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "wa_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"channel_id" uuid NOT NULL,
	"name" varchar(256) NOT NULL,
	"language_code" varchar(5) DEFAULT 'en' NOT NULL,
	"status" varchar(32) DEFAULT 'pending' NOT NULL,
	"category" varchar(64),
	"parameter_count" integer DEFAULT 0,
	"external_id" varchar(256),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_templates_status_chk" CHECK ("status" in ('approved', 'rejected', 'pending', 'disabled', 'paused'))
);
--> statement-breakpoint
ALTER TABLE "contact_identities" ADD CONSTRAINT "contact_identities_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_identities" ADD CONSTRAINT "contact_identities_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_assigned_to_id_users_id_fk" FOREIGN KEY ("assigned_to_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_templates" ADD CONSTRAINT "wa_templates_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channels_type_external_idx" ON "channels" USING btree ("type","external_id");--> statement-breakpoint
CREATE INDEX "channels_mfa_sender_idx" ON "channels" USING btree ("mfa_sender");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_identities_channel_external_uq" ON "contact_identities" USING btree ("channel_id","external_contact_id");--> statement-breakpoint
CREATE INDEX "contact_identities_contact_idx" ON "contact_identities" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "contacts_created_idx" ON "contacts" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_contact_channel_uq" ON "conversations" USING btree ("contact_id","channel_id");--> statement-breakpoint
CREATE INDEX "conversations_status_idx" ON "conversations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "conversations_assigned_to_idx" ON "conversations" USING btree ("assigned_to_id");--> statement-breakpoint
CREATE INDEX "conversations_last_message_idx" ON "conversations" USING btree ("last_message_at");--> statement-breakpoint
CREATE INDEX "message_attachments_message_idx" ON "message_attachments" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "messages_conversation_idx" ON "messages" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "messages_direction_status_idx" ON "messages" USING btree ("direction","status");--> statement-breakpoint
CREATE INDEX "messages_external_id_idx" ON "messages" USING btree ("external_id");--> statement-breakpoint
CREATE INDEX "messages_idempotency_key_idx" ON "messages" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "messages_received_at_idx" ON "messages" USING btree ("received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wa_templates_channel_name_language_uq" ON "wa_templates" USING btree ("channel_id","name","language_code");--> statement-breakpoint
CREATE INDEX "wa_templates_status_idx" ON "wa_templates" USING btree ("status");