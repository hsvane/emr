CREATE TABLE `catalog_entries` (
	`id` char(36) NOT NULL,
	`catalog` varchar(32) NOT NULL,
	`code` varchar(64) NOT NULL,
	`organization_id` char(36),
	`labels` json NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	`meta` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `catalog_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `catalog_entries_uq` UNIQUE(`catalog`,`organization_id`,`code`)
);
--> statement-breakpoint
CREATE TABLE `icd10_codes` (
	`code` varchar(8) NOT NULL,
	`description_en` varchar(512) NOT NULL,
	`description_es` varchar(512),
	`billable` boolean NOT NULL,
	`chapter` int NOT NULL,
	`needs_7th_char` boolean NOT NULL,
	`program_subset` boolean NOT NULL DEFAULT false,
	CONSTRAINT `icd10_codes_code` PRIMARY KEY(`code`)
);
--> statement-breakpoint
CREATE TABLE `organization_links` (
	`local_org_id` char(36) NOT NULL,
	`partner_org_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `organization_links_local_org_id_partner_org_id_pk` PRIMARY KEY(`local_org_id`,`partner_org_id`)
);
--> statement-breakpoint
CREATE TABLE `organization_members` (
	`user_id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `organization_members_user_id_organization_id_pk` PRIMARY KEY(`user_id`,`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` char(36) NOT NULL,
	`name` varchar(200) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`country` varchar(2) NOT NULL,
	`city_municipality_code` varchar(64),
	`timezone` varchar(64) NOT NULL,
	`default_locale` varchar(10) NOT NULL,
	`mrn_prefix` varchar(8) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `organizations_id` PRIMARY KEY(`id`),
	CONSTRAINT `organizations_mrn_prefix_uq` UNIQUE(`mrn_prefix`),
	CONSTRAINT `organizations_kind_chk` CHECK(`kind` in ('local', 'partner'))
);
--> statement-breakpoint
CREATE TABLE `user_specialties` (
	`user_id` char(36) NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	CONSTRAINT `user_specialties_user_id_specialty_code_pk` PRIMARY KEY(`user_id`,`specialty_code`)
);
--> statement-breakpoint
CREATE TABLE `candidacy_events` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`status` varchar(32) NOT NULL,
	`hold_reason_code` varchar(64),
	`notes` mediumtext,
	`round_id` char(36),
	`changed_by` char(36),
	`changed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `candidacy_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `candidacy_events_status_chk` CHECK(`status` in ('candidate', 'on_hold', 'ready', 'scheduled', 'operated'))
);
--> statement-breakpoint
CREATE TABLE `clinical_notes` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	`author_id` char(36),
	`note_type` varchar(32) NOT NULL,
	`title` varchar(200),
	`body` mediumtext,
	`body_locale` varchar(10),
	`encounter_date` varchar(10) NOT NULL,
	`round_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `clinical_notes_id` PRIMARY KEY(`id`),
	CONSTRAINT `clinical_notes_note_type_chk` CHECK(`note_type` in ('evaluation', 'progress', 'procedure', 'other'))
);
--> statement-breakpoint
CREATE TABLE `consents` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`type` varchar(32) NOT NULL,
	`file_id` char(36),
	`signed_by_contact_id` char(36),
	`signed_at` datetime(3) NOT NULL,
	`round_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `consents_id` PRIMARY KEY(`id`),
	CONSTRAINT `consents_type_chk` CHECK(`type` in ('surgery', 'photo_data_use'))
);
--> statement-breakpoint
CREATE TABLE `external_providers` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`name` varchar(200) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`place` varchar(200),
	`phone` varchar(40),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `external_providers_id` PRIMARY KEY(`id`),
	CONSTRAINT `external_providers_kind_chk` CHECK(`kind` in ('health_post', 'health_center', 'public_doctor', 'private_doctor'))
);
--> statement-breakpoint
CREATE TABLE `next_steps` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`what` varchar(300) NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	`assignee_type` varchar(32) NOT NULL,
	`assignee_user_id` char(36),
	`external_provider_id` char(36),
	`due_date` varchar(10),
	`status` varchar(32) NOT NULL,
	`created_from` varchar(32) NOT NULL,
	`done_at` datetime(3),
	`done_by` char(36),
	`done_note` mediumtext,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `next_steps_id` PRIMARY KEY(`id`),
	CONSTRAINT `next_steps_assignee_type_chk` CHECK(`assignee_type` in ('user', 'external', 'unassigned')),
	CONSTRAINT `next_steps_status_chk` CHECK(`status` in ('open', 'done', 'cancelled')),
	CONSTRAINT `next_steps_created_from_chk` CHECK(`created_from` in ('hold', 'protocol', 'discharge', 'manual'))
);
--> statement-breakpoint
CREATE TABLE `observations` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`code` varchar(16) NOT NULL,
	`value` varchar(64) NOT NULL,
	`unit` varchar(16),
	`specialty_code` varchar(64) NOT NULL,
	`effective_at` datetime(3) NOT NULL,
	`round_id` char(36),
	`recorded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `observations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `patient_allergies` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`substance` varchar(200) NOT NULL,
	`reaction` varchar(300),
	`severity` varchar(32),
	`status` varchar(32) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_allergies_id` PRIMARY KEY(`id`),
	CONSTRAINT `patient_allergies_severity_chk` CHECK(`severity` in ('mild', 'moderate', 'severe')),
	CONSTRAINT `patient_allergies_status_chk` CHECK(`status` in ('active', 'inactive', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE `patient_conditions` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`icd10_code` varchar(8) NOT NULL,
	`side` varchar(32),
	`status` varchar(32) NOT NULL,
	`is_cleft_diagnosis` boolean NOT NULL DEFAULT false,
	`onset_date` varchar(10),
	`notes` mediumtext,
	`notes_locale` varchar(10),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_conditions_id` PRIMARY KEY(`id`),
	CONSTRAINT `patient_conditions_side_chk` CHECK(`side` in ('left', 'right', 'bilateral')),
	CONSTRAINT `patient_conditions_status_chk` CHECK(`status` in ('pending', 'active', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE `patient_contacts` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`relationship_code` varchar(16) NOT NULL,
	`name` varchar(200) NOT NULL,
	`phone` varchar(40),
	`whatsapp` boolean NOT NULL DEFAULT false,
	`email` varchar(320),
	`is_legal_guardian` boolean NOT NULL DEFAULT false,
	`is_emergency` boolean NOT NULL DEFAULT false,
	`lives_with_patient` boolean NOT NULL DEFAULT false,
	`same_address` boolean NOT NULL DEFAULT false,
	`whatsapp_opted_out_at` datetime(3),
	`sort` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_contacts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `patient_identifiers` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`type` varchar(32) NOT NULL,
	`country` varchar(2) NOT NULL,
	`value` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_identifiers_id` PRIMARY KEY(`id`),
	CONSTRAINT `patient_identifiers_type_chk` CHECK(`type` in ('ci', 'birth_certificate', 'passport', 'ti', 'cc', 'other'))
);
--> statement-breakpoint
CREATE TABLE `patient_media` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`file_id` char(36) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`view_code` varchar(64),
	`session` varchar(32) NOT NULL,
	`round_id` char(36),
	`taken_at` datetime(3) NOT NULL,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patient_media_id` PRIMARY KEY(`id`),
	CONSTRAINT `patient_media_kind_chk` CHECK(`kind` in ('photo', 'video')),
	CONSTRAINT `patient_media_session_chk` CHECK(`session` in ('registration', 'screening', 'pre_op', 'post_op', 'feeding', 'speech'))
);
--> statement-breakpoint
CREATE TABLE `patients` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`mrn` varchar(32) NOT NULL,
	`given_names` varchar(200) NOT NULL,
	`father_family` varchar(120) NOT NULL,
	`mother_family` varchar(120),
	`family` varchar(250) NOT NULL,
	`name_use` varchar(200),
	`birth_date` varchar(10) NOT NULL,
	`sex` varchar(32) NOT NULL,
	`phone` varchar(40),
	`email` varchar(320),
	`preferred_locale` varchar(10),
	`interpreter_needed` boolean NOT NULL DEFAULT false,
	`photo_file_id` char(36),
	`deceased_at` datetime(3),
	`notes` mediumtext,
	`notes_locale` varchar(10),
	`country` varchar(2) NOT NULL,
	`region_code` varchar(16),
	`municipality_code` varchar(64),
	`address_line` varchar(300),
	`neighborhood_reference` varchar(300),
	`postal_code` varchar(20),
	`needs_lodging` boolean NOT NULL DEFAULT false,
	`needs_transport` boolean NOT NULL DEFAULT false,
	`needs_financial` boolean NOT NULL DEFAULT false,
	`support_notes` mediumtext,
	`candidacy_status` varchar(32) NOT NULL,
	`hold_reason_code` varchar(64),
	`hold_notes` mediumtext,
	`created_by` char(36),
	`updated_by` char(36),
	`deleted_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `patients_id` PRIMARY KEY(`id`),
	CONSTRAINT `patients_mrn_uq` UNIQUE(`mrn`),
	CONSTRAINT `patients_sex_chk` CHECK(`sex` in ('female', 'male', 'unknown')),
	CONSTRAINT `patients_candidacy_status_chk` CHECK(`candidacy_status` in ('candidate', 'on_hold', 'ready', 'scheduled', 'operated'))
);
--> statement-breakpoint
CREATE TABLE `prescriptions` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	`prescriber_id` char(36),
	`medication` varchar(200) NOT NULL,
	`dose` varchar(200) NOT NULL,
	`duration` varchar(100),
	`status` varchar(32) NOT NULL,
	`prescribed_on` varchar(10) NOT NULL,
	`notes` mediumtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `prescriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `prescriptions_status_chk` CHECK(`status` in ('active', 'ended'))
);
--> statement-breakpoint
CREATE TABLE `saved_lists` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`owner_user_id` char(36),
	`name` varchar(120) NOT NULL,
	`filter` json NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `saved_lists_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `studies` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`file_id` char(36),
	`url` varchar(2048),
	`physical_location` varchar(300),
	`study_type` varchar(120) NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	`study_date` varchar(10) NOT NULL,
	`notes` mediumtext,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `studies_id` PRIMARY KEY(`id`),
	CONSTRAINT `studies_kind_chk` CHECK(`kind` in ('file', 'link', 'physical'))
);
--> statement-breakpoint
CREATE TABLE `followup_rules` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`procedure_code` varchar(64),
	`offset_days` int NOT NULL,
	`labels` json NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `followup_rules_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `operative_notes` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`surgeon_id` char(36),
	`procedure_performed` varchar(300) NOT NULL,
	`findings` mediumtext,
	`findings_locale` varchar(10),
	`complications` mediumtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `operative_notes_id` PRIMARY KEY(`id`),
	CONSTRAINT `operative_notes_case_uq` UNIQUE(`case_id`)
);
--> statement-breakpoint
CREATE TABLE `pacu_notes` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`author_id` char(36),
	`body` mediumtext,
	`body_locale` varchar(10),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `pacu_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `protocol_steps` (
	`id` char(36) NOT NULL,
	`organization_id` char(36),
	`cleft_type` varchar(16) NOT NULL,
	`step_code` varchar(64) NOT NULL,
	`labels` json NOT NULL,
	`specialty_code` varchar(64) NOT NULL,
	`age_from_months` int NOT NULL,
	`age_to_months` int NOT NULL,
	`procedure_code` varchar(64),
	`sort` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `protocol_steps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `review_day_patients` (
	`review_day_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`notified_at` datetime(3),
	CONSTRAINT `review_day_patients_review_day_id_patient_id_pk` PRIMARY KEY(`review_day_id`,`patient_id`)
);
--> statement-breakpoint
CREATE TABLE `review_days` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`date` varchar(10) NOT NULL,
	`time` varchar(5),
	`place` varchar(200) NOT NULL,
	`doctor_user_id` char(36),
	`notes` mediumtext,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `review_days_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `round_candidates` (
	`round_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`source` varchar(32) NOT NULL,
	`added_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `round_candidates_round_id_patient_id_pk` PRIMARY KEY(`round_id`,`patient_id`),
	CONSTRAINT `round_candidates_source_chk` CHECK(`source` in ('preloaded', 'walk_in'))
);
--> statement-breakpoint
CREATE TABLE `round_documents` (
	`id` char(36) NOT NULL,
	`round_id` char(36) NOT NULL,
	`file_id` char(36) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`category_code` varchar(64) NOT NULL,
	`title` varchar(200) NOT NULL,
	`uploaded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `round_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `round_documents_kind_chk` CHECK(`kind` in ('pdf', 'image', 'video', 'other'))
);
--> statement-breakpoint
CREATE TABLE `round_procedure_durations` (
	`round_id` char(36) NOT NULL,
	`procedure_code` varchar(64) NOT NULL,
	`minutes` int NOT NULL,
	CONSTRAINT `round_procedure_durations_round_id_procedure_code_pk` PRIMARY KEY(`round_id`,`procedure_code`)
);
--> statement-breakpoint
CREATE TABLE `round_stations` (
	`id` char(36) NOT NULL,
	`round_id` char(36) NOT NULL,
	`code` varchar(64) NOT NULL,
	`labels` json NOT NULL,
	`kind` varchar(32) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`sort` int NOT NULL,
	`is_custom` boolean NOT NULL DEFAULT false,
	CONSTRAINT `round_stations_id` PRIMARY KEY(`id`),
	CONSTRAINT `round_stations_uq` UNIQUE(`round_id`,`code`),
	CONSTRAINT `round_stations_kind_chk` CHECK(`kind` in ('required', 'optional'))
);
--> statement-breakpoint
CREATE TABLE `screening_station_events` (
	`id` char(36) NOT NULL,
	`visit_id` char(36) NOT NULL,
	`station_code` varchar(64) NOT NULL,
	`user_id` char(36),
	`started_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`finished_at` datetime(3),
	`notes` mediumtext,
	CONSTRAINT `screening_station_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `screening_visits` (
	`id` char(36) NOT NULL,
	`round_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`current_station_code` varchar(64),
	`result` varchar(32),
	`arrived_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`finished_at` datetime(3),
	CONSTRAINT `screening_visits_id` PRIMARY KEY(`id`),
	CONSTRAINT `screening_visits_uq` UNIQUE(`round_id`,`patient_id`),
	CONSTRAINT `screening_visits_result_chk` CHECK(`result` in ('approved', 'on_hold'))
);
--> statement-breakpoint
CREATE TABLE `surgery_case_procedures` (
	`case_id` char(36) NOT NULL,
	`procedure_code` varchar(64) NOT NULL,
	`minutes` int NOT NULL,
	CONSTRAINT `surgery_case_procedures_case_id_procedure_code_pk` PRIMARY KEY(`case_id`,`procedure_code`)
);
--> statement-breakpoint
CREATE TABLE `surgery_cases` (
	`id` char(36) NOT NULL,
	`round_id` char(36) NOT NULL,
	`patient_id` char(36) NOT NULL,
	`case_date` varchar(10),
	`table_no` int,
	`sort` int NOT NULL DEFAULT 0,
	`planned_start` varchar(5),
	`duration_minutes` int NOT NULL,
	`duration_adjusted` boolean NOT NULL DEFAULT false,
	`adjust_reason` varchar(300),
	`status` varchar(32) NOT NULL,
	`not_operated_reason` varchar(64),
	`cleared_at` datetime(3),
	`cleared_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `surgery_cases_id` PRIMARY KEY(`id`),
	CONSTRAINT `surgery_cases_status_chk` CHECK(`status` in ('planned', 'not_operated', 'done'))
);
--> statement-breakpoint
CREATE TABLE `surgery_rounds` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`partner_org_id` char(36),
	`type` varchar(32) NOT NULL,
	`name` varchar(200) NOT NULL,
	`hospital` varchar(200) NOT NULL,
	`city_municipality_code` varchar(64),
	`screening_date` varchar(10),
	`surgery_start_date` varchar(10) NOT NULL,
	`surgery_end_date` varchar(10) NOT NULL,
	`tables_count` int NOT NULL,
	`first_case_time` varchar(5) NOT NULL,
	`close_time` varchar(5) NOT NULL,
	`turnover_minutes` int NOT NULL,
	`status` varchar(32) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `surgery_rounds_id` PRIMARY KEY(`id`),
	CONSTRAINT `surgery_rounds_type_chk` CHECK(`type` in ('mission', 'local')),
	CONSTRAINT `surgery_rounds_status_chk` CHECK(`status` in ('planning', 'active', 'closed'))
);
--> statement-breakpoint
CREATE TABLE `emr_wa_campaigns` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`sender_id` char(36) NOT NULL,
	`template_id` char(36) NOT NULL,
	`created_by` char(36),
	`source` json NOT NULL,
	`only_replied_before` boolean NOT NULL DEFAULT false,
	`status` varchar(32) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `emr_wa_campaigns_id` PRIMARY KEY(`id`),
	CONSTRAINT `emr_wa_campaigns_status_chk` CHECK(`status` in ('queued', 'sending', 'done', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE `emr_wa_inbound` (
	`id` char(36) NOT NULL,
	`sender_id` char(36) NOT NULL,
	`phone` varchar(40) NOT NULL,
	`body` mediumtext NOT NULL,
	`received_at` datetime(3) NOT NULL,
	CONSTRAINT `emr_wa_inbound_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `emr_wa_messages` (
	`id` char(36) NOT NULL,
	`campaign_id` char(36) NOT NULL,
	`patient_id` char(36),
	`contact_id` char(36),
	`phone` varchar(40) NOT NULL,
	`variant_id` char(36),
	`rendered_body` mediumtext NOT NULL,
	`status` varchar(32) NOT NULL,
	`skip_reason` varchar(64),
	`sent_at` datetime(3),
	`error` varchar(500),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `emr_wa_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `emr_wa_messages_status_chk` CHECK(`status` in ('queued', 'sent', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE `emr_wa_senders` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`phone` varchar(40) NOT NULL,
	`label` varchar(120) NOT NULL,
	`status` varchar(32) NOT NULL,
	`auth_state` longblob,
	`rate_messages` int NOT NULL,
	`rate_seconds` int NOT NULL,
	`jitter_min_s` int NOT NULL,
	`jitter_max_s` int NOT NULL,
	`last_seen_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `emr_wa_senders_id` PRIMARY KEY(`id`),
	CONSTRAINT `emr_wa_senders_phone_uq` UNIQUE(`phone`),
	CONSTRAINT `emr_wa_senders_status_chk` CHECK(`status` in ('unlinked', 'linking', 'connected', 'disconnected'))
);
--> statement-breakpoint
CREATE TABLE `emr_wa_template_variants` (
	`id` char(36) NOT NULL,
	`template_id` char(36) NOT NULL,
	`body` mediumtext NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	CONSTRAINT `emr_wa_template_variants_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `emr_wa_templates` (
	`id` char(36) NOT NULL,
	`organization_id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`locale` varchar(10) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `emr_wa_templates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `catalog_entries` ADD CONSTRAINT `catalog_entries_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_links` ADD CONSTRAINT `organization_links_local_org_id_organizations_id_fk` FOREIGN KEY (`local_org_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_links` ADD CONSTRAINT `organization_links_partner_org_id_organizations_id_fk` FOREIGN KEY (`partner_org_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_members` ADD CONSTRAINT `organization_members_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_members` ADD CONSTRAINT `organization_members_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_specialties` ADD CONSTRAINT `user_specialties_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `candidacy_events` ADD CONSTRAINT `candidacy_events_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `candidacy_events` ADD CONSTRAINT `candidacy_events_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `candidacy_events` ADD CONSTRAINT `candidacy_events_changed_by_users_id_fk` FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinical_notes` ADD CONSTRAINT `clinical_notes_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinical_notes` ADD CONSTRAINT `clinical_notes_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clinical_notes` ADD CONSTRAINT `clinical_notes_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `consents` ADD CONSTRAINT `consents_signed_by_contact_id_patient_contacts_id_fk` FOREIGN KEY (`signed_by_contact_id`) REFERENCES `patient_contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `external_providers` ADD CONSTRAINT `external_providers_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `next_steps` ADD CONSTRAINT `next_steps_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `next_steps` ADD CONSTRAINT `next_steps_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `next_steps` ADD CONSTRAINT `next_steps_assignee_user_id_users_id_fk` FOREIGN KEY (`assignee_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `next_steps` ADD CONSTRAINT `next_steps_external_provider_id_external_providers_id_fk` FOREIGN KEY (`external_provider_id`) REFERENCES `external_providers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `next_steps` ADD CONSTRAINT `next_steps_done_by_users_id_fk` FOREIGN KEY (`done_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `next_steps` ADD CONSTRAINT `next_steps_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `observations` ADD CONSTRAINT `observations_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `observations` ADD CONSTRAINT `observations_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `observations` ADD CONSTRAINT `observations_recorded_by_users_id_fk` FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_allergies` ADD CONSTRAINT `patient_allergies_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_allergies` ADD CONSTRAINT `patient_allergies_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_conditions` ADD CONSTRAINT `patient_conditions_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_conditions` ADD CONSTRAINT `patient_conditions_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_contacts` ADD CONSTRAINT `patient_contacts_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_contacts` ADD CONSTRAINT `patient_contacts_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_identifiers` ADD CONSTRAINT `patient_identifiers_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_identifiers` ADD CONSTRAINT `patient_identifiers_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_media` ADD CONSTRAINT `patient_media_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_media` ADD CONSTRAINT `patient_media_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_media` ADD CONSTRAINT `patient_media_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patient_media` ADD CONSTRAINT `patient_media_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patients` ADD CONSTRAINT `patients_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patients` ADD CONSTRAINT `patients_photo_file_id_files_id_fk` FOREIGN KEY (`photo_file_id`) REFERENCES `files`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patients` ADD CONSTRAINT `patients_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `patients` ADD CONSTRAINT `patients_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prescriptions` ADD CONSTRAINT `prescriptions_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prescriptions` ADD CONSTRAINT `prescriptions_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `prescriptions` ADD CONSTRAINT `prescriptions_prescriber_id_users_id_fk` FOREIGN KEY (`prescriber_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `saved_lists` ADD CONSTRAINT `saved_lists_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `saved_lists` ADD CONSTRAINT `saved_lists_owner_user_id_users_id_fk` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `studies` ADD CONSTRAINT `studies_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `studies` ADD CONSTRAINT `studies_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `studies` ADD CONSTRAINT `studies_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `studies` ADD CONSTRAINT `studies_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `followup_rules` ADD CONSTRAINT `followup_rules_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `operative_notes` ADD CONSTRAINT `operative_notes_case_id_surgery_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `surgery_cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `operative_notes` ADD CONSTRAINT `operative_notes_surgeon_id_users_id_fk` FOREIGN KEY (`surgeon_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pacu_notes` ADD CONSTRAINT `pacu_notes_case_id_surgery_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `surgery_cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pacu_notes` ADD CONSTRAINT `pacu_notes_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `protocol_steps` ADD CONSTRAINT `protocol_steps_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `review_day_patients` ADD CONSTRAINT `review_day_patients_review_day_id_review_days_id_fk` FOREIGN KEY (`review_day_id`) REFERENCES `review_days`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `review_day_patients` ADD CONSTRAINT `review_day_patients_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `review_days` ADD CONSTRAINT `review_days_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `review_days` ADD CONSTRAINT `review_days_doctor_user_id_users_id_fk` FOREIGN KEY (`doctor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_candidates` ADD CONSTRAINT `round_candidates_round_id_surgery_rounds_id_fk` FOREIGN KEY (`round_id`) REFERENCES `surgery_rounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_candidates` ADD CONSTRAINT `round_candidates_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_documents` ADD CONSTRAINT `round_documents_round_id_surgery_rounds_id_fk` FOREIGN KEY (`round_id`) REFERENCES `surgery_rounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_documents` ADD CONSTRAINT `round_documents_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_documents` ADD CONSTRAINT `round_documents_uploaded_by_users_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_procedure_durations` ADD CONSTRAINT `round_procedure_durations_round_id_surgery_rounds_id_fk` FOREIGN KEY (`round_id`) REFERENCES `surgery_rounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `round_stations` ADD CONSTRAINT `round_stations_round_id_surgery_rounds_id_fk` FOREIGN KEY (`round_id`) REFERENCES `surgery_rounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_station_events` ADD CONSTRAINT `screening_station_events_visit_id_screening_visits_id_fk` FOREIGN KEY (`visit_id`) REFERENCES `screening_visits`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_station_events` ADD CONSTRAINT `screening_station_events_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_visits` ADD CONSTRAINT `screening_visits_round_id_surgery_rounds_id_fk` FOREIGN KEY (`round_id`) REFERENCES `surgery_rounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_visits` ADD CONSTRAINT `screening_visits_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surgery_case_procedures` ADD CONSTRAINT `surgery_case_procedures_case_id_surgery_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `surgery_cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surgery_cases` ADD CONSTRAINT `surgery_cases_round_id_surgery_rounds_id_fk` FOREIGN KEY (`round_id`) REFERENCES `surgery_rounds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surgery_cases` ADD CONSTRAINT `surgery_cases_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surgery_cases` ADD CONSTRAINT `surgery_cases_cleared_by_users_id_fk` FOREIGN KEY (`cleared_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surgery_rounds` ADD CONSTRAINT `surgery_rounds_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `surgery_rounds` ADD CONSTRAINT `surgery_rounds_partner_org_id_organizations_id_fk` FOREIGN KEY (`partner_org_id`) REFERENCES `organizations`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_campaigns` ADD CONSTRAINT `emr_wa_campaigns_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_campaigns` ADD CONSTRAINT `emr_wa_campaigns_sender_id_emr_wa_senders_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `emr_wa_senders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_campaigns` ADD CONSTRAINT `emr_wa_campaigns_template_id_emr_wa_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `emr_wa_templates`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_campaigns` ADD CONSTRAINT `emr_wa_campaigns_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_inbound` ADD CONSTRAINT `emr_wa_inbound_sender_id_emr_wa_senders_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `emr_wa_senders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_messages` ADD CONSTRAINT `emr_wa_messages_campaign_id_emr_wa_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `emr_wa_campaigns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_messages` ADD CONSTRAINT `emr_wa_messages_patient_id_patients_id_fk` FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_messages` ADD CONSTRAINT `emr_wa_messages_contact_id_patient_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `patient_contacts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_senders` ADD CONSTRAINT `emr_wa_senders_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_template_variants` ADD CONSTRAINT `emr_wa_template_variants_template_id_emr_wa_templates_id_fk` FOREIGN KEY (`template_id`) REFERENCES `emr_wa_templates`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `emr_wa_templates` ADD CONSTRAINT `emr_wa_templates_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `catalog_entries_catalog_idx` ON `catalog_entries` (`catalog`,`sort`);--> statement-breakpoint
CREATE INDEX `icd10_codes_subset_idx` ON `icd10_codes` (`program_subset`,`code`);--> statement-breakpoint
CREATE INDEX `organization_links_partner_idx` ON `organization_links` (`partner_org_id`);--> statement-breakpoint
CREATE INDEX `organization_members_org_idx` ON `organization_members` (`organization_id`);--> statement-breakpoint
CREATE INDEX `candidacy_events_patient_idx` ON `candidacy_events` (`patient_id`,`changed_at`);--> statement-breakpoint
CREATE INDEX `clinical_notes_patient_idx` ON `clinical_notes` (`patient_id`,`encounter_date`);--> statement-breakpoint
CREATE INDEX `clinical_notes_org_idx` ON `clinical_notes` (`organization_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `consents_patient_idx` ON `consents` (`patient_id`);--> statement-breakpoint
CREATE INDEX `external_providers_org_idx` ON `external_providers` (`organization_id`,`name`);--> statement-breakpoint
CREATE INDEX `next_steps_patient_idx` ON `next_steps` (`patient_id`,`status`);--> statement-breakpoint
CREATE INDEX `next_steps_org_due_idx` ON `next_steps` (`organization_id`,`status`,`due_date`);--> statement-breakpoint
CREATE INDEX `observations_patient_idx` ON `observations` (`patient_id`,`code`,`effective_at`);--> statement-breakpoint
CREATE INDEX `patient_allergies_patient_idx` ON `patient_allergies` (`patient_id`);--> statement-breakpoint
CREATE INDEX `patient_conditions_patient_idx` ON `patient_conditions` (`patient_id`);--> statement-breakpoint
CREATE INDEX `patient_contacts_patient_idx` ON `patient_contacts` (`patient_id`,`sort`);--> statement-breakpoint
CREATE INDEX `patient_contacts_phone_idx` ON `patient_contacts` (`phone`);--> statement-breakpoint
CREATE INDEX `patient_identifiers_patient_idx` ON `patient_identifiers` (`patient_id`);--> statement-breakpoint
CREATE INDEX `patient_media_patient_idx` ON `patient_media` (`patient_id`,`taken_at`);--> statement-breakpoint
CREATE INDEX `patients_org_status_idx` ON `patients` (`organization_id`,`candidacy_status`);--> statement-breakpoint
CREATE INDEX `patients_org_family_idx` ON `patients` (`organization_id`,`family`);--> statement-breakpoint
CREATE INDEX `prescriptions_patient_idx` ON `prescriptions` (`patient_id`,`status`);--> statement-breakpoint
CREATE INDEX `saved_lists_org_idx` ON `saved_lists` (`organization_id`,`owner_user_id`);--> statement-breakpoint
CREATE INDEX `studies_patient_idx` ON `studies` (`patient_id`,`study_date`);--> statement-breakpoint
CREATE INDEX `followup_rules_org_idx` ON `followup_rules` (`organization_id`);--> statement-breakpoint
CREATE INDEX `pacu_notes_case_idx` ON `pacu_notes` (`case_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `protocol_steps_org_idx` ON `protocol_steps` (`organization_id`,`sort`);--> statement-breakpoint
CREATE INDEX `review_days_org_idx` ON `review_days` (`organization_id`,`date`);--> statement-breakpoint
CREATE INDEX `round_candidates_patient_idx` ON `round_candidates` (`patient_id`);--> statement-breakpoint
CREATE INDEX `round_documents_round_idx` ON `round_documents` (`round_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `screening_station_events_visit_idx` ON `screening_station_events` (`visit_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `surgery_cases_board_idx` ON `surgery_cases` (`round_id`,`case_date`,`table_no`,`sort`);--> statement-breakpoint
CREATE INDEX `surgery_cases_patient_idx` ON `surgery_cases` (`patient_id`);--> statement-breakpoint
CREATE INDEX `surgery_rounds_org_idx` ON `surgery_rounds` (`organization_id`,`surgery_start_date`);--> statement-breakpoint
CREATE INDEX `emr_wa_campaigns_org_idx` ON `emr_wa_campaigns` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `emr_wa_inbound_phone_idx` ON `emr_wa_inbound` (`phone`,`received_at`);--> statement-breakpoint
CREATE INDEX `emr_wa_messages_campaign_idx` ON `emr_wa_messages` (`campaign_id`,`status`);--> statement-breakpoint
CREATE INDEX `emr_wa_messages_phone_idx` ON `emr_wa_messages` (`phone`);--> statement-breakpoint
CREATE INDEX `emr_wa_template_variants_tpl_idx` ON `emr_wa_template_variants` (`template_id`,`sort`);--> statement-breakpoint
CREATE INDEX `emr_wa_templates_org_idx` ON `emr_wa_templates` (`organization_id`);