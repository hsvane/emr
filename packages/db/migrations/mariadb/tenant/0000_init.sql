CREATE TABLE `api_keys` (
	`id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`prefix` varchar(16) NOT NULL,
	`key_hash` varchar(64) NOT NULL,
	`scopes` json NOT NULL,
	`created_by` char(36),
	`last_used_at` datetime(3),
	`expires_at` datetime(3),
	`revoked_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_keys_key_hash_uq` UNIQUE(`key_hash`)
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` char(36) NOT NULL,
	`actor_type` varchar(32) NOT NULL,
	`actor_id` char(36),
	`impersonator_id` char(36),
	`action` varchar(120) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` varchar(128),
	`before` json,
	`after` json,
	`ip` varchar(64),
	`user_agent` varchar(512),
	`request_id` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `audit_log_id` PRIMARY KEY(`id`),
	CONSTRAINT `audit_log_actor_type_chk` CHECK(`actor_type` in ('user', 'api_key', 'impersonation', 'system'))
);
--> statement-breakpoint
CREATE TABLE `channels` (
	`id` char(36) NOT NULL,
	`type` varchar(32) NOT NULL,
	`external_id` varchar(256) NOT NULL,
	`external_platform_id` varchar(256) NOT NULL,
	`name` varchar(256) NOT NULL,
	`picture` varchar(2048),
	`access_token_enc` varchar(65535) NOT NULL,
	`status` varchar(32) NOT NULL DEFAULT 'active',
	`mfa_sender` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `channels_id` PRIMARY KEY(`id`),
	CONSTRAINT `channels_type_chk` CHECK(`type` in ('whatsapp', 'facebook', 'instagram')),
	CONSTRAINT `channels_status_chk` CHECK(`status` in ('active', 'needs_reauth', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE `contact_identities` (
	`id` char(36) NOT NULL,
	`contact_id` char(36) NOT NULL,
	`channel_id` char(36) NOT NULL,
	`external_contact_id` varchar(256) NOT NULL,
	`external_platform_id` varchar(256) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `contact_identities_id` PRIMARY KEY(`id`),
	CONSTRAINT `contact_identities_channel_external_uq` UNIQUE(`channel_id`,`external_contact_id`)
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` char(36) NOT NULL,
	`name` varchar(256),
	`picture` varchar(2048),
	`source_locale` varchar(5) DEFAULT 'en',
	`timezone` varchar(40),
	`notes` varchar(65535),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `contacts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` char(36) NOT NULL,
	`contact_id` char(36) NOT NULL,
	`channel_id` char(36) NOT NULL,
	`status` varchar(32) NOT NULL DEFAULT 'open',
	`assigned_to_id` char(36),
	`last_message_at` datetime(3),
	`window_expires_at` datetime(3),
	`unread_count` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `conversations_id` PRIMARY KEY(`id`),
	CONSTRAINT `conversations_contact_channel_uq` UNIQUE(`contact_id`,`channel_id`),
	CONSTRAINT `conversations_status_chk` CHECK(`status` in ('open', 'closed'))
);
--> statement-breakpoint
CREATE TABLE `message_attachments` (
	`id` char(36) NOT NULL,
	`message_id` char(36) NOT NULL,
	`type` varchar(32) NOT NULL,
	`mime_type` varchar(64),
	`size` int,
	`url` varchar(2048),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `message_attachments_id` PRIMARY KEY(`id`),
	CONSTRAINT `message_attachments_type_chk` CHECK(`type` in ('image', 'video', 'audio', 'document'))
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` char(36) NOT NULL,
	`conversation_id` char(36) NOT NULL,
	`direction` varchar(32) NOT NULL,
	`type` varchar(32) NOT NULL,
	`body` varchar(65535),
	`payload` json,
	`external_id` varchar(256),
	`status` varchar(32) NOT NULL DEFAULT 'queued',
	`error_message` varchar(1024),
	`idempotency_key` varchar(256),
	`received_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `messages_direction_chk` CHECK(`direction` in ('inbound', 'outbound')),
	CONSTRAINT `messages_type_chk` CHECK(`type` in ('text', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'template', 'interactive', 'reaction', 'unsupported')),
	CONSTRAINT `messages_status_chk` CHECK(`status` in ('queued', 'sent', 'delivered', 'read', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `wa_templates` (
	`id` char(36) NOT NULL,
	`channel_id` char(36) NOT NULL,
	`name` varchar(256) NOT NULL,
	`language_code` varchar(5) NOT NULL DEFAULT 'en',
	`status` varchar(32) NOT NULL DEFAULT 'pending',
	`category` varchar(64),
	`parameter_count` int DEFAULT 0,
	`external_id` varchar(256),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `wa_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `wa_templates_channel_name_language_uq` UNIQUE(`channel_id`,`name`,`language_code`),
	CONSTRAINT `wa_templates_status_chk` CHECK(`status` in ('approved', 'rejected', 'pending', 'disabled', 'paused'))
);
--> statement-breakpoint
CREATE TABLE `email_log` (
	`id` char(36) NOT NULL,
	`to` varchar(320) NOT NULL,
	`subject` varchar(500) NOT NULL,
	`template` varchar(120) NOT NULL,
	`locale` varchar(10) NOT NULL,
	`status` varchar(32) NOT NULL,
	`provider_message_id` varchar(255),
	`error` varchar(65535),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`sent_at` datetime(3),
	CONSTRAINT `email_log_id` PRIMARY KEY(`id`),
	CONSTRAINT `email_log_status_chk` CHECK(`status` in ('queued', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `files` (
	`id` char(36) NOT NULL,
	`storage_driver` varchar(32) NOT NULL,
	`storage_key` varchar(512) NOT NULL,
	`original_name` varchar(255) NOT NULL,
	`mime` varchar(255) NOT NULL,
	`size` bigint NOT NULL,
	`sha256` varchar(64) NOT NULL,
	`visibility` varchar(32) NOT NULL,
	`owner_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`deleted_at` datetime(3),
	CONSTRAINT `files_id` PRIMARY KEY(`id`),
	CONSTRAINT `files_visibility_chk` CHECK(`visibility` in ('private', 'public'))
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` char(36) NOT NULL,
	`email` varchar(320) NOT NULL,
	`role_id` char(36) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`invited_by` char(36),
	`expires_at` datetime(3) NOT NULL,
	`accepted_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `invitations_id` PRIMARY KEY(`id`),
	CONSTRAINT `invitations_token_hash_uq` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `password_resets` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `password_resets_id` PRIMARY KEY(`id`),
	CONSTRAINT `password_resets_token_hash_uq` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `cron_overrides` (
	`key` varchar(120) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`schedule` varchar(120),
	`timezone` varchar(64),
	`next_run_at` datetime(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cron_overrides_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `cron_runs` (
	`id` char(36) NOT NULL,
	`key` varchar(120) NOT NULL,
	`origin` varchar(32) NOT NULL,
	`scheduled_for` datetime(3) NOT NULL,
	`job_id` varchar(200),
	`attempt` int NOT NULL DEFAULT 1,
	`started_at` datetime(3),
	`finished_at` datetime(3),
	`status` varchar(32) NOT NULL,
	`error` varchar(65535),
	`worker_id` varchar(128),
	CONSTRAINT `cron_runs_id` PRIMARY KEY(`id`),
	CONSTRAINT `cron_runs_origin_chk` CHECK(`origin` in ('schedule', 'manual')),
	CONSTRAINT `cron_runs_status_chk` CHECK(`status` in ('queued', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `scheduled_tasks` (
	`id` char(36) NOT NULL,
	`name` varchar(200) NOT NULL,
	`task_key` varchar(120) NOT NULL,
	`params` json NOT NULL,
	`schedule` varchar(120) NOT NULL,
	`timezone` varchar(64) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`next_run_at` datetime(3),
	`last_run_at` datetime(3),
	`last_status` varchar(32),
	`created_by` char(36),
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `scheduled_tasks_id` PRIMARY KEY(`id`),
	CONSTRAINT `scheduled_tasks_last_status_chk` CHECK(`last_status` in ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` char(36) NOT NULL,
	`task_key` varchar(120) NOT NULL,
	`name` varchar(200) NOT NULL,
	`params` json NOT NULL,
	`origin` varchar(32) NOT NULL,
	`scheduled_task_id` char(36),
	`status` varchar(32) NOT NULL DEFAULT 'queued',
	`attempts` int NOT NULL DEFAULT 0,
	`progress` int NOT NULL DEFAULT 0,
	`progress_message` varchar(500),
	`result` json,
	`result_file_id` char(36),
	`error` varchar(65535),
	`requested_by` char(36),
	`job_id` varchar(200),
	`queued_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`started_at` datetime(3),
	`finished_at` datetime(3),
	CONSTRAINT `tasks_id` PRIMARY KEY(`id`),
	CONSTRAINT `tasks_origin_chk` CHECK(`origin` in ('manual', 'schedule', 'api', 'agent')),
	CONSTRAINT `tasks_status_chk` CHECK(`status` in ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE `mfa_challenges` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`method_id` char(36) NOT NULL,
	`code_hash` varchar(64) NOT NULL,
	`purpose` varchar(32) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`expires_at` datetime(3) NOT NULL,
	`consumed_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mfa_challenges_id` PRIMARY KEY(`id`),
	CONSTRAINT `mfa_challenges_purpose_chk` CHECK(`purpose` in ('login', 'step_up', 'enroll'))
);
--> statement-breakpoint
CREATE TABLE `mfa_methods` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`type` varchar(32) NOT NULL,
	`secret_enc` varchar(65535),
	`destination` varchar(320),
	`verified_at` datetime(3),
	`is_primary` boolean NOT NULL DEFAULT false,
	`last_used_step` int,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mfa_methods_id` PRIMARY KEY(`id`),
	CONSTRAINT `mfa_methods_type_chk` CHECK(`type` in ('totp', 'email', 'whatsapp'))
);
--> statement-breakpoint
CREATE TABLE `mfa_recovery_codes` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`code_hash` varchar(64) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mfa_recovery_codes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`role_id` char(36) NOT NULL,
	`permission` varchar(64) NOT NULL,
	CONSTRAINT `role_permissions_role_id_permission_pk` PRIMARY KEY(`role_id`,`permission`)
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`id` char(36) NOT NULL,
	`key` varchar(64) NOT NULL,
	`name` varchar(120) NOT NULL,
	`description` varchar(65535),
	`is_system` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `roles_id` PRIMARY KEY(`id`),
	CONSTRAINT `roles_key_uq` UNIQUE(`key`)
);
--> statement-breakpoint
CREATE TABLE `user_roles` (
	`user_id` char(36) NOT NULL,
	`role_id` char(36) NOT NULL,
	CONSTRAINT `user_roles_user_id_role_id_pk` PRIMARY KEY(`user_id`,`role_id`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` varchar(120) NOT NULL,
	`value` json NOT NULL,
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` char(36) NOT NULL,
	`email` varchar(320) NOT NULL,
	`email_verified_at` datetime(3),
	`password_hash` varchar(65535),
	`name` varchar(200) NOT NULL,
	`locale` varchar(10),
	`timezone` varchar(64),
	`status` varchar(32) NOT NULL,
	`last_login_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_uq` UNIQUE(`email`),
	CONSTRAINT `users_status_chk` CHECK(`status` in ('active', 'invited', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE `api_keys` ADD CONSTRAINT `api_keys_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_identities` ADD CONSTRAINT `contact_identities_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contact_identities` ADD CONSTRAINT `contact_identities_channel_id_channels_id_fk` FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_contact_id_contacts_id_fk` FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_channel_id_channels_id_fk` FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_assigned_to_id_users_id_fk` FOREIGN KEY (`assigned_to_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `message_attachments` ADD CONSTRAINT `message_attachments_message_id_messages_id_fk` FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `messages` ADD CONSTRAINT `messages_conversation_id_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wa_templates` ADD CONSTRAINT `wa_templates_channel_id_channels_id_fk` FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `files` ADD CONSTRAINT `files_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_invited_by_users_id_fk` FOREIGN KEY (`invited_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `password_resets` ADD CONSTRAINT `password_resets_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cron_overrides` ADD CONSTRAINT `cron_overrides_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scheduled_tasks` ADD CONSTRAINT `scheduled_tasks_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scheduled_tasks` ADD CONSTRAINT `scheduled_tasks_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_scheduled_task_id_scheduled_tasks_id_fk` FOREIGN KEY (`scheduled_task_id`) REFERENCES `scheduled_tasks`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_result_file_id_files_id_fk` FOREIGN KEY (`result_file_id`) REFERENCES `files`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_requested_by_users_id_fk` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mfa_challenges` ADD CONSTRAINT `mfa_challenges_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mfa_challenges` ADD CONSTRAINT `mfa_challenges_method_id_mfa_methods_id_fk` FOREIGN KEY (`method_id`) REFERENCES `mfa_methods`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mfa_methods` ADD CONSTRAINT `mfa_methods_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mfa_recovery_codes` ADD CONSTRAINT `mfa_recovery_codes_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_roles` ADD CONSTRAINT `user_roles_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_roles` ADD CONSTRAINT `user_roles_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `audit_log_created_idx` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `audit_log_actor_idx` ON `audit_log` (`actor_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `channels_type_external_idx` ON `channels` (`type`,`external_id`);--> statement-breakpoint
CREATE INDEX `channels_mfa_sender_idx` ON `channels` (`mfa_sender`);--> statement-breakpoint
CREATE INDEX `contact_identities_contact_idx` ON `contact_identities` (`contact_id`);--> statement-breakpoint
CREATE INDEX `contacts_created_idx` ON `contacts` (`created_at`);--> statement-breakpoint
CREATE INDEX `conversations_status_idx` ON `conversations` (`status`);--> statement-breakpoint
CREATE INDEX `conversations_assigned_to_idx` ON `conversations` (`assigned_to_id`);--> statement-breakpoint
CREATE INDEX `conversations_last_message_idx` ON `conversations` (`last_message_at`);--> statement-breakpoint
CREATE INDEX `message_attachments_message_idx` ON `message_attachments` (`message_id`);--> statement-breakpoint
CREATE INDEX `messages_conversation_idx` ON `messages` (`conversation_id`);--> statement-breakpoint
CREATE INDEX `messages_direction_status_idx` ON `messages` (`direction`,`status`);--> statement-breakpoint
CREATE INDEX `messages_external_id_idx` ON `messages` (`external_id`);--> statement-breakpoint
CREATE INDEX `messages_idempotency_key_idx` ON `messages` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `messages_received_at_idx` ON `messages` (`received_at`);--> statement-breakpoint
CREATE INDEX `wa_templates_status_idx` ON `wa_templates` (`status`);--> statement-breakpoint
CREATE INDEX `email_log_created_idx` ON `email_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `files_owner_idx` ON `files` (`owner_id`);--> statement-breakpoint
CREATE INDEX `files_sha256_idx` ON `files` (`sha256`);--> statement-breakpoint
CREATE INDEX `invitations_email_idx` ON `invitations` (`email`);--> statement-breakpoint
CREATE INDEX `password_resets_user_idx` ON `password_resets` (`user_id`);--> statement-breakpoint
CREATE INDEX `cron_runs_key_idx` ON `cron_runs` (`key`,`scheduled_for`);--> statement-breakpoint
CREATE INDEX `scheduled_tasks_next_run_idx` ON `scheduled_tasks` (`enabled`,`next_run_at`);--> statement-breakpoint
CREATE INDEX `tasks_status_idx` ON `tasks` (`status`,`queued_at`);--> statement-breakpoint
CREATE INDEX `tasks_scheduled_task_idx` ON `tasks` (`scheduled_task_id`);--> statement-breakpoint
CREATE INDEX `mfa_challenges_user_idx` ON `mfa_challenges` (`user_id`);--> statement-breakpoint
CREATE INDEX `mfa_methods_user_idx` ON `mfa_methods` (`user_id`);--> statement-breakpoint
CREATE INDEX `mfa_recovery_codes_user_idx` ON `mfa_recovery_codes` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_roles_role_idx` ON `user_roles` (`role_id`);