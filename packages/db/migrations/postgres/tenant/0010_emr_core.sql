CREATE TABLE "catalog_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"catalog" varchar(32) NOT NULL,
	"code" varchar(64) NOT NULL,
	"organization_id" uuid,
	"labels" jsonb NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"meta" jsonb,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "icd10_codes" (
	"code" varchar(8) PRIMARY KEY NOT NULL,
	"description_en" varchar(512) NOT NULL,
	"description_es" varchar(512),
	"billable" boolean NOT NULL,
	"chapter" integer NOT NULL,
	"needs_7th_char" boolean NOT NULL,
	"program_subset" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_links" (
	"local_org_id" uuid NOT NULL,
	"partner_org_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_links_local_org_id_partner_org_id_pk" PRIMARY KEY("local_org_id","partner_org_id")
);
--> statement-breakpoint
CREATE TABLE "organization_members" (
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_members_user_id_organization_id_pk" PRIMARY KEY("user_id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" varchar(200) NOT NULL,
	"kind" varchar(32) NOT NULL,
	"country" varchar(2) NOT NULL,
	"city_municipality_code" varchar(64),
	"timezone" varchar(64) NOT NULL,
	"default_locale" varchar(10) NOT NULL,
	"mrn_prefix" varchar(8) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_kind_chk" CHECK ("kind" in ('local', 'partner'))
);
--> statement-breakpoint
CREATE TABLE "user_specialties" (
	"user_id" uuid NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	CONSTRAINT "user_specialties_user_id_specialty_code_pk" PRIMARY KEY("user_id","specialty_code")
);
--> statement-breakpoint
CREATE TABLE "candidacy_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"status" varchar(32) NOT NULL,
	"hold_reason_code" varchar(64),
	"notes" text,
	"round_id" uuid,
	"changed_by" uuid,
	"changed_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidacy_events_status_chk" CHECK ("status" in ('candidate', 'on_hold', 'ready', 'scheduled', 'operated'))
);
--> statement-breakpoint
CREATE TABLE "clinical_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	"author_id" uuid,
	"note_type" varchar(32) NOT NULL,
	"title" varchar(200),
	"body" text,
	"body_locale" varchar(10),
	"encounter_date" varchar(10) NOT NULL,
	"round_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clinical_notes_note_type_chk" CHECK ("note_type" in ('evaluation', 'progress', 'procedure', 'other'))
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"type" varchar(32) NOT NULL,
	"file_id" uuid,
	"signed_by_contact_id" uuid,
	"signed_at" timestamp (3) with time zone NOT NULL,
	"round_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consents_type_chk" CHECK ("type" in ('surgery', 'photo_data_use'))
);
--> statement-breakpoint
CREATE TABLE "external_providers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"kind" varchar(32) NOT NULL,
	"place" varchar(200),
	"phone" varchar(40),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_providers_kind_chk" CHECK ("kind" in ('health_post', 'health_center', 'public_doctor', 'private_doctor'))
);
--> statement-breakpoint
CREATE TABLE "next_steps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"what" varchar(300) NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	"assignee_type" varchar(32) NOT NULL,
	"assignee_user_id" uuid,
	"external_provider_id" uuid,
	"due_date" varchar(10),
	"status" varchar(32) NOT NULL,
	"created_from" varchar(32) NOT NULL,
	"done_at" timestamp (3) with time zone,
	"done_by" uuid,
	"done_note" text,
	"created_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "next_steps_assignee_type_chk" CHECK ("assignee_type" in ('user', 'external', 'unassigned')),
	CONSTRAINT "next_steps_status_chk" CHECK ("status" in ('open', 'done', 'cancelled')),
	CONSTRAINT "next_steps_created_from_chk" CHECK ("created_from" in ('hold', 'protocol', 'discharge', 'manual'))
);
--> statement-breakpoint
CREATE TABLE "observations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"code" varchar(16) NOT NULL,
	"value" varchar(64) NOT NULL,
	"unit" varchar(16),
	"specialty_code" varchar(64) NOT NULL,
	"effective_at" timestamp (3) with time zone NOT NULL,
	"round_id" uuid,
	"recorded_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patient_allergies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"substance" varchar(200) NOT NULL,
	"reaction" varchar(300),
	"severity" varchar(32),
	"status" varchar(32) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patient_allergies_severity_chk" CHECK ("severity" in ('mild', 'moderate', 'severe')),
	CONSTRAINT "patient_allergies_status_chk" CHECK ("status" in ('active', 'inactive', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "patient_conditions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"icd10_code" varchar(8) NOT NULL,
	"side" varchar(32),
	"status" varchar(32) NOT NULL,
	"is_cleft_diagnosis" boolean DEFAULT false NOT NULL,
	"onset_date" varchar(10),
	"notes" text,
	"notes_locale" varchar(10),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patient_conditions_side_chk" CHECK ("side" in ('left', 'right', 'bilateral')),
	CONSTRAINT "patient_conditions_status_chk" CHECK ("status" in ('pending', 'active', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "patient_contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"relationship_code" varchar(16) NOT NULL,
	"name" varchar(200) NOT NULL,
	"phone" varchar(40),
	"whatsapp" boolean DEFAULT false NOT NULL,
	"email" varchar(320),
	"is_legal_guardian" boolean DEFAULT false NOT NULL,
	"is_emergency" boolean DEFAULT false NOT NULL,
	"lives_with_patient" boolean DEFAULT false NOT NULL,
	"same_address" boolean DEFAULT false NOT NULL,
	"whatsapp_opted_out_at" timestamp (3) with time zone,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patient_identifiers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"type" varchar(32) NOT NULL,
	"country" varchar(2) NOT NULL,
	"value" varchar(64) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patient_identifiers_type_chk" CHECK ("type" in ('ci', 'birth_certificate', 'passport', 'ti', 'cc', 'other'))
);
--> statement-breakpoint
CREATE TABLE "patient_media" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"kind" varchar(32) NOT NULL,
	"view_code" varchar(64),
	"session" varchar(32) NOT NULL,
	"round_id" uuid,
	"taken_at" timestamp (3) with time zone NOT NULL,
	"created_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patient_media_kind_chk" CHECK ("kind" in ('photo', 'video')),
	CONSTRAINT "patient_media_session_chk" CHECK ("session" in ('registration', 'screening', 'pre_op', 'post_op', 'feeding', 'speech'))
);
--> statement-breakpoint
CREATE TABLE "patients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"mrn" varchar(32) NOT NULL,
	"given_names" varchar(200) NOT NULL,
	"father_family" varchar(120) NOT NULL,
	"mother_family" varchar(120),
	"family" varchar(250) NOT NULL,
	"name_use" varchar(200),
	"birth_date" varchar(10) NOT NULL,
	"sex" varchar(32) NOT NULL,
	"phone" varchar(40),
	"email" varchar(320),
	"preferred_locale" varchar(10),
	"interpreter_needed" boolean DEFAULT false NOT NULL,
	"photo_file_id" uuid,
	"deceased_at" timestamp (3) with time zone,
	"notes" text,
	"notes_locale" varchar(10),
	"country" varchar(2) NOT NULL,
	"region_code" varchar(16),
	"municipality_code" varchar(64),
	"address_line" varchar(300),
	"neighborhood_reference" varchar(300),
	"postal_code" varchar(20),
	"needs_lodging" boolean DEFAULT false NOT NULL,
	"needs_transport" boolean DEFAULT false NOT NULL,
	"needs_financial" boolean DEFAULT false NOT NULL,
	"support_notes" text,
	"candidacy_status" varchar(32) NOT NULL,
	"hold_reason_code" varchar(64),
	"hold_notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patients_sex_chk" CHECK ("sex" in ('female', 'male', 'unknown')),
	CONSTRAINT "patients_candidacy_status_chk" CHECK ("candidacy_status" in ('candidate', 'on_hold', 'ready', 'scheduled', 'operated'))
);
--> statement-breakpoint
CREATE TABLE "prescriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	"prescriber_id" uuid,
	"medication" varchar(200) NOT NULL,
	"dose" varchar(200) NOT NULL,
	"duration" varchar(100),
	"status" varchar(32) NOT NULL,
	"prescribed_on" varchar(10) NOT NULL,
	"notes" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prescriptions_status_chk" CHECK ("status" in ('active', 'ended'))
);
--> statement-breakpoint
CREATE TABLE "saved_lists" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"owner_user_id" uuid,
	"name" varchar(120) NOT NULL,
	"filter" jsonb NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "studies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"kind" varchar(32) NOT NULL,
	"file_id" uuid,
	"url" varchar(2048),
	"physical_location" varchar(300),
	"study_type" varchar(120) NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	"study_date" varchar(10) NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "studies_kind_chk" CHECK ("kind" in ('file', 'link', 'physical'))
);
--> statement-breakpoint
CREATE TABLE "followup_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"procedure_code" varchar(64),
	"offset_days" integer NOT NULL,
	"labels" jsonb NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "operative_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"surgeon_id" uuid,
	"procedure_performed" varchar(300) NOT NULL,
	"findings" text,
	"findings_locale" varchar(10),
	"complications" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pacu_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text,
	"body_locale" varchar(10),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "protocol_steps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid,
	"cleft_type" varchar(16) NOT NULL,
	"step_code" varchar(64) NOT NULL,
	"labels" jsonb NOT NULL,
	"specialty_code" varchar(64) NOT NULL,
	"age_from_months" integer NOT NULL,
	"age_to_months" integer NOT NULL,
	"procedure_code" varchar(64),
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_day_patients" (
	"review_day_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"notified_at" timestamp (3) with time zone,
	CONSTRAINT "review_day_patients_review_day_id_patient_id_pk" PRIMARY KEY("review_day_id","patient_id")
);
--> statement-breakpoint
CREATE TABLE "review_days" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"date" varchar(10) NOT NULL,
	"time" varchar(5),
	"place" varchar(200) NOT NULL,
	"doctor_user_id" uuid,
	"notes" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "round_candidates" (
	"round_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"source" varchar(32) NOT NULL,
	"added_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_candidates_round_id_patient_id_pk" PRIMARY KEY("round_id","patient_id"),
	CONSTRAINT "round_candidates_source_chk" CHECK ("source" in ('preloaded', 'walk_in'))
);
--> statement-breakpoint
CREATE TABLE "round_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"round_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"kind" varchar(32) NOT NULL,
	"category_code" varchar(64) NOT NULL,
	"title" varchar(200) NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_documents_kind_chk" CHECK ("kind" in ('pdf', 'image', 'video', 'other'))
);
--> statement-breakpoint
CREATE TABLE "round_procedure_durations" (
	"round_id" uuid NOT NULL,
	"procedure_code" varchar(64) NOT NULL,
	"minutes" integer NOT NULL,
	CONSTRAINT "round_procedure_durations_round_id_procedure_code_pk" PRIMARY KEY("round_id","procedure_code")
);
--> statement-breakpoint
CREATE TABLE "round_stations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"round_id" uuid NOT NULL,
	"code" varchar(64) NOT NULL,
	"labels" jsonb NOT NULL,
	"kind" varchar(32) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort" integer NOT NULL,
	"is_custom" boolean DEFAULT false NOT NULL,
	CONSTRAINT "round_stations_kind_chk" CHECK ("kind" in ('required', 'optional'))
);
--> statement-breakpoint
CREATE TABLE "screening_station_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"visit_id" uuid NOT NULL,
	"station_code" varchar(64) NOT NULL,
	"user_id" uuid,
	"started_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp (3) with time zone,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "screening_visits" (
	"id" uuid PRIMARY KEY NOT NULL,
	"round_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"current_station_code" varchar(64),
	"result" varchar(32),
	"arrived_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp (3) with time zone,
	CONSTRAINT "screening_visits_result_chk" CHECK ("result" in ('approved', 'on_hold'))
);
--> statement-breakpoint
CREATE TABLE "surgery_case_procedures" (
	"case_id" uuid NOT NULL,
	"procedure_code" varchar(64) NOT NULL,
	"minutes" integer NOT NULL,
	CONSTRAINT "surgery_case_procedures_case_id_procedure_code_pk" PRIMARY KEY("case_id","procedure_code")
);
--> statement-breakpoint
CREATE TABLE "surgery_cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"round_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"case_date" varchar(10),
	"table_no" integer,
	"sort" integer DEFAULT 0 NOT NULL,
	"planned_start" varchar(5),
	"duration_minutes" integer NOT NULL,
	"duration_adjusted" boolean DEFAULT false NOT NULL,
	"adjust_reason" varchar(300),
	"status" varchar(32) NOT NULL,
	"not_operated_reason" varchar(64),
	"cleared_at" timestamp (3) with time zone,
	"cleared_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "surgery_cases_status_chk" CHECK ("status" in ('planned', 'not_operated', 'done'))
);
--> statement-breakpoint
CREATE TABLE "surgery_rounds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"partner_org_id" uuid,
	"type" varchar(32) NOT NULL,
	"name" varchar(200) NOT NULL,
	"hospital" varchar(200) NOT NULL,
	"city_municipality_code" varchar(64),
	"screening_date" varchar(10),
	"surgery_start_date" varchar(10) NOT NULL,
	"surgery_end_date" varchar(10) NOT NULL,
	"tables_count" integer NOT NULL,
	"first_case_time" varchar(5) NOT NULL,
	"close_time" varchar(5) NOT NULL,
	"turnover_minutes" integer NOT NULL,
	"status" varchar(32) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "surgery_rounds_type_chk" CHECK ("type" in ('mission', 'local')),
	CONSTRAINT "surgery_rounds_status_chk" CHECK ("status" in ('planning', 'active', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "emr_wa_campaigns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"sender_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"created_by" uuid,
	"source" jsonb NOT NULL,
	"only_replied_before" boolean DEFAULT false NOT NULL,
	"status" varchar(32) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emr_wa_campaigns_status_chk" CHECK ("status" in ('queued', 'sending', 'done', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "emr_wa_inbound" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sender_id" uuid NOT NULL,
	"phone" varchar(40) NOT NULL,
	"body" text NOT NULL,
	"received_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emr_wa_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"patient_id" uuid,
	"contact_id" uuid,
	"phone" varchar(40) NOT NULL,
	"variant_id" uuid,
	"rendered_body" text NOT NULL,
	"status" varchar(32) NOT NULL,
	"skip_reason" varchar(64),
	"sent_at" timestamp (3) with time zone,
	"error" varchar(500),
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emr_wa_messages_status_chk" CHECK ("status" in ('queued', 'sent', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "emr_wa_senders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"phone" varchar(40) NOT NULL,
	"label" varchar(120) NOT NULL,
	"status" varchar(32) NOT NULL,
	"auth_state" "bytea",
	"rate_messages" integer NOT NULL,
	"rate_seconds" integer NOT NULL,
	"jitter_min_s" integer NOT NULL,
	"jitter_max_s" integer NOT NULL,
	"last_seen_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emr_wa_senders_status_chk" CHECK ("status" in ('unlinked', 'linking', 'connected', 'disconnected'))
);
--> statement-breakpoint
CREATE TABLE "emr_wa_template_variants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"template_id" uuid NOT NULL,
	"body" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emr_wa_templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"locale" varchar(10) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_entries" ADD CONSTRAINT "catalog_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_links" ADD CONSTRAINT "organization_links_local_org_id_organizations_id_fk" FOREIGN KEY ("local_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_links" ADD CONSTRAINT "organization_links_partner_org_id_organizations_id_fk" FOREIGN KEY ("partner_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_specialties" ADD CONSTRAINT "user_specialties_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidacy_events" ADD CONSTRAINT "candidacy_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidacy_events" ADD CONSTRAINT "candidacy_events_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidacy_events" ADD CONSTRAINT "candidacy_events_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinical_notes" ADD CONSTRAINT "clinical_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinical_notes" ADD CONSTRAINT "clinical_notes_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinical_notes" ADD CONSTRAINT "clinical_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_signed_by_contact_id_patient_contacts_id_fk" FOREIGN KEY ("signed_by_contact_id") REFERENCES "public"."patient_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_providers" ADD CONSTRAINT "external_providers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_external_provider_id_external_providers_id_fk" FOREIGN KEY ("external_provider_id") REFERENCES "public"."external_providers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_allergies" ADD CONSTRAINT "patient_allergies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_allergies" ADD CONSTRAINT "patient_allergies_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_conditions" ADD CONSTRAINT "patient_conditions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_conditions" ADD CONSTRAINT "patient_conditions_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_contacts" ADD CONSTRAINT "patient_contacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_contacts" ADD CONSTRAINT "patient_contacts_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_identifiers" ADD CONSTRAINT "patient_identifiers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_identifiers" ADD CONSTRAINT "patient_identifiers_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_media" ADD CONSTRAINT "patient_media_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_media" ADD CONSTRAINT "patient_media_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_media" ADD CONSTRAINT "patient_media_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_media" ADD CONSTRAINT "patient_media_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_photo_file_id_files_id_fk" FOREIGN KEY ("photo_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_prescriber_id_users_id_fk" FOREIGN KEY ("prescriber_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_lists" ADD CONSTRAINT "saved_lists_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_lists" ADD CONSTRAINT "saved_lists_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "followup_rules" ADD CONSTRAINT "followup_rules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operative_notes" ADD CONSTRAINT "operative_notes_case_id_surgery_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."surgery_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operative_notes" ADD CONSTRAINT "operative_notes_surgeon_id_users_id_fk" FOREIGN KEY ("surgeon_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pacu_notes" ADD CONSTRAINT "pacu_notes_case_id_surgery_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."surgery_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pacu_notes" ADD CONSTRAINT "pacu_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protocol_steps" ADD CONSTRAINT "protocol_steps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_day_patients" ADD CONSTRAINT "review_day_patients_review_day_id_review_days_id_fk" FOREIGN KEY ("review_day_id") REFERENCES "public"."review_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_day_patients" ADD CONSTRAINT "review_day_patients_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_days" ADD CONSTRAINT "review_days_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_days" ADD CONSTRAINT "review_days_doctor_user_id_users_id_fk" FOREIGN KEY ("doctor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_candidates" ADD CONSTRAINT "round_candidates_round_id_surgery_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."surgery_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_candidates" ADD CONSTRAINT "round_candidates_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_documents" ADD CONSTRAINT "round_documents_round_id_surgery_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."surgery_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_documents" ADD CONSTRAINT "round_documents_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_documents" ADD CONSTRAINT "round_documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_procedure_durations" ADD CONSTRAINT "round_procedure_durations_round_id_surgery_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."surgery_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_stations" ADD CONSTRAINT "round_stations_round_id_surgery_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."surgery_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screening_station_events" ADD CONSTRAINT "screening_station_events_visit_id_screening_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."screening_visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screening_station_events" ADD CONSTRAINT "screening_station_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screening_visits" ADD CONSTRAINT "screening_visits_round_id_surgery_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."surgery_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screening_visits" ADD CONSTRAINT "screening_visits_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_case_procedures" ADD CONSTRAINT "surgery_case_procedures_case_id_surgery_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."surgery_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_cases" ADD CONSTRAINT "surgery_cases_round_id_surgery_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."surgery_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_cases" ADD CONSTRAINT "surgery_cases_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_cases" ADD CONSTRAINT "surgery_cases_cleared_by_users_id_fk" FOREIGN KEY ("cleared_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_rounds" ADD CONSTRAINT "surgery_rounds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_rounds" ADD CONSTRAINT "surgery_rounds_partner_org_id_organizations_id_fk" FOREIGN KEY ("partner_org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_campaigns" ADD CONSTRAINT "emr_wa_campaigns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_campaigns" ADD CONSTRAINT "emr_wa_campaigns_sender_id_emr_wa_senders_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."emr_wa_senders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_campaigns" ADD CONSTRAINT "emr_wa_campaigns_template_id_emr_wa_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."emr_wa_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_campaigns" ADD CONSTRAINT "emr_wa_campaigns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_inbound" ADD CONSTRAINT "emr_wa_inbound_sender_id_emr_wa_senders_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."emr_wa_senders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_messages" ADD CONSTRAINT "emr_wa_messages_campaign_id_emr_wa_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."emr_wa_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_messages" ADD CONSTRAINT "emr_wa_messages_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_messages" ADD CONSTRAINT "emr_wa_messages_contact_id_patient_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."patient_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_senders" ADD CONSTRAINT "emr_wa_senders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_template_variants" ADD CONSTRAINT "emr_wa_template_variants_template_id_emr_wa_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."emr_wa_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emr_wa_templates" ADD CONSTRAINT "emr_wa_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_entries_uq" ON "catalog_entries" USING btree ("catalog","organization_id","code");--> statement-breakpoint
CREATE INDEX "catalog_entries_catalog_idx" ON "catalog_entries" USING btree ("catalog","sort");--> statement-breakpoint
CREATE INDEX "icd10_codes_subset_idx" ON "icd10_codes" USING btree ("program_subset","code");--> statement-breakpoint
CREATE INDEX "organization_links_partner_idx" ON "organization_links" USING btree ("partner_org_id");--> statement-breakpoint
CREATE INDEX "organization_members_org_idx" ON "organization_members" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organizations_mrn_prefix_uq" ON "organizations" USING btree ("mrn_prefix");--> statement-breakpoint
CREATE INDEX "candidacy_events_patient_idx" ON "candidacy_events" USING btree ("patient_id","changed_at");--> statement-breakpoint
CREATE INDEX "clinical_notes_patient_idx" ON "clinical_notes" USING btree ("patient_id","encounter_date");--> statement-breakpoint
CREATE INDEX "clinical_notes_org_idx" ON "clinical_notes" USING btree ("organization_id","updated_at");--> statement-breakpoint
CREATE INDEX "consents_patient_idx" ON "consents" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "external_providers_org_idx" ON "external_providers" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "next_steps_patient_idx" ON "next_steps" USING btree ("patient_id","status");--> statement-breakpoint
CREATE INDEX "next_steps_org_due_idx" ON "next_steps" USING btree ("organization_id","status","due_date");--> statement-breakpoint
CREATE INDEX "observations_patient_idx" ON "observations" USING btree ("patient_id","code","effective_at");--> statement-breakpoint
CREATE INDEX "patient_allergies_patient_idx" ON "patient_allergies" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "patient_conditions_patient_idx" ON "patient_conditions" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "patient_contacts_patient_idx" ON "patient_contacts" USING btree ("patient_id","sort");--> statement-breakpoint
CREATE INDEX "patient_contacts_phone_idx" ON "patient_contacts" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "patient_identifiers_patient_idx" ON "patient_identifiers" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "patient_media_patient_idx" ON "patient_media" USING btree ("patient_id","taken_at");--> statement-breakpoint
CREATE UNIQUE INDEX "patients_mrn_uq" ON "patients" USING btree ("mrn");--> statement-breakpoint
CREATE INDEX "patients_org_status_idx" ON "patients" USING btree ("organization_id","candidacy_status");--> statement-breakpoint
CREATE INDEX "patients_org_family_idx" ON "patients" USING btree ("organization_id","family");--> statement-breakpoint
CREATE INDEX "prescriptions_patient_idx" ON "prescriptions" USING btree ("patient_id","status");--> statement-breakpoint
CREATE INDEX "saved_lists_org_idx" ON "saved_lists" USING btree ("organization_id","owner_user_id");--> statement-breakpoint
CREATE INDEX "studies_patient_idx" ON "studies" USING btree ("patient_id","study_date");--> statement-breakpoint
CREATE INDEX "followup_rules_org_idx" ON "followup_rules" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "operative_notes_case_uq" ON "operative_notes" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "pacu_notes_case_idx" ON "pacu_notes" USING btree ("case_id","created_at");--> statement-breakpoint
CREATE INDEX "protocol_steps_org_idx" ON "protocol_steps" USING btree ("organization_id","sort");--> statement-breakpoint
CREATE INDEX "review_days_org_idx" ON "review_days" USING btree ("organization_id","date");--> statement-breakpoint
CREATE INDEX "round_candidates_patient_idx" ON "round_candidates" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "round_documents_round_idx" ON "round_documents" USING btree ("round_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "round_stations_uq" ON "round_stations" USING btree ("round_id","code");--> statement-breakpoint
CREATE INDEX "screening_station_events_visit_idx" ON "screening_station_events" USING btree ("visit_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "screening_visits_uq" ON "screening_visits" USING btree ("round_id","patient_id");--> statement-breakpoint
CREATE INDEX "surgery_cases_board_idx" ON "surgery_cases" USING btree ("round_id","case_date","table_no","sort");--> statement-breakpoint
CREATE INDEX "surgery_cases_patient_idx" ON "surgery_cases" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "surgery_rounds_org_idx" ON "surgery_rounds" USING btree ("organization_id","surgery_start_date");--> statement-breakpoint
CREATE INDEX "emr_wa_campaigns_org_idx" ON "emr_wa_campaigns" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "emr_wa_inbound_phone_idx" ON "emr_wa_inbound" USING btree ("phone","received_at");--> statement-breakpoint
CREATE INDEX "emr_wa_messages_campaign_idx" ON "emr_wa_messages" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE INDEX "emr_wa_messages_phone_idx" ON "emr_wa_messages" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "emr_wa_senders_phone_uq" ON "emr_wa_senders" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "emr_wa_template_variants_tpl_idx" ON "emr_wa_template_variants" USING btree ("template_id","sort");--> statement-breakpoint
CREATE INDEX "emr_wa_templates_org_idx" ON "emr_wa_templates" USING btree ("organization_id");