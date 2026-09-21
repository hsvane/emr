CREATE TABLE `cache_entries` (
	`key` varchar(255) NOT NULL,
	`value` longblob NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	CONSTRAINT `cache_entries_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `encryption_keys` (
	`kid` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`retired_at` datetime(3),
	`rotated_by` char(36),
	CONSTRAINT `encryption_keys_kid` PRIMARY KEY(`kid`)
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` char(36) NOT NULL,
	`topic` varchar(120) NOT NULL,
	`payload` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `locks` (
	`name` varchar(255) NOT NULL,
	`owner` varchar(128) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	CONSTRAINT `locks_name` PRIMARY KEY(`name`)
);
--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` varchar(255) NOT NULL,
	`count` int NOT NULL DEFAULT 0,
	`window_start` datetime(3) NOT NULL,
	CONSTRAINT `rate_limits_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `cron_schedules` (
	`key` varchar(120) NOT NULL,
	`scope` varchar(32) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`schedule` varchar(120),
	`timezone` varchar(64) NOT NULL DEFAULT 'UTC',
	`tenant_adjustable` boolean NOT NULL DEFAULT true,
	`orphaned` boolean NOT NULL DEFAULT false,
	`next_run_at` datetime(3),
	`last_run_at` datetime(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cron_schedules_key` PRIMARY KEY(`key`),
	CONSTRAINT `cron_schedules_scope_chk` CHECK(`scope` in ('platform', 'tenant'))
);
--> statement-breakpoint
CREATE TABLE `tenant_cron_state` (
	`tenant_id` char(36) NOT NULL,
	`key` varchar(120) NOT NULL,
	`last_run_at` datetime(3),
	`last_status` varchar(32),
	CONSTRAINT `tenant_cron_state_tenant_id_key_pk` PRIMARY KEY(`tenant_id`,`key`),
	CONSTRAINT `tenant_cron_state_last_status_chk` CHECK(`last_status` in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `channel_routes` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`external_id` varchar(256) NOT NULL,
	`external_platform_id` varchar(256) NOT NULL,
	`tenant_channel_id` varchar(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `channel_routes_id` PRIMARY KEY(`id`),
	CONSTRAINT `channel_routes_external_id_uq` UNIQUE(`external_id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_events` (
	`id` char(36) NOT NULL,
	`provider` varchar(32) NOT NULL,
	`external_event_id` varchar(256) NOT NULL,
	`tenant_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `webhook_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `webhook_events_provider_external_id_uq` UNIQUE(`provider`,`external_event_id`)
);
--> statement-breakpoint
CREATE TABLE `auth_attempts` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36),
	`subject` varchar(128) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`locked_until` datetime(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `auth_attempts_id` PRIMARY KEY(`id`),
	CONSTRAINT `auth_attempts_subject_uq` UNIQUE(`tenant_id`,`subject`)
);
--> statement-breakpoint
CREATE TABLE `impersonation_sessions` (
	`id` char(36) NOT NULL,
	`platform_user_id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`session_id` char(36) NOT NULL,
	`role_key` varchar(64) NOT NULL,
	`reason` varchar(500) NOT NULL,
	`started_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`ended_at` datetime(3),
	`end_reason` varchar(64),
	CONSTRAINT `impersonation_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` char(36) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`user_id` char(36),
	`impersonator_user_id` char(36),
	`role_key` varchar(64),
	`state` varchar(32) NOT NULL,
	`mfa_verified_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`last_seen_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`idle_expires_at` datetime(3) NOT NULL,
	`absolute_expires_at` datetime(3) NOT NULL,
	`ip` varchar(64),
	`user_agent` varchar(512),
	`reason` varchar(500),
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `sessions_token_hash_uq` UNIQUE(`token_hash`),
	CONSTRAINT `sessions_state_chk` CHECK(`state` in ('active', 'pending_mfa'))
);
--> statement-breakpoint
CREATE TABLE `tenant_migration_runs` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`step` varchar(200),
	`from_version` int NOT NULL,
	`to_version` int NOT NULL,
	`status` varchar(32) NOT NULL,
	`error` varchar(65535),
	`started_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`finished_at` datetime(3),
	CONSTRAINT `tenant_migration_runs_id` PRIMARY KEY(`id`),
	CONSTRAINT `tenant_migration_runs_kind_chk` CHECK(`kind` in ('provision', 'migrate', 'deprovision')),
	CONSTRAINT `tenant_migration_runs_status_chk` CHECK(`status` in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `tenants` (
	`id` char(36) NOT NULL,
	`slug` varchar(64) NOT NULL,
	`name` varchar(200) NOT NULL,
	`status` varchar(32) NOT NULL,
	`db_mode` varchar(32) NOT NULL,
	`db_url_enc` varchar(65535),
	`db_readonly_url_enc` varchar(65535),
	`schema_version` int NOT NULL DEFAULT 0,
	`default_locale` varchar(10) NOT NULL,
	`is_system` boolean NOT NULL DEFAULT false,
	`owner_email` varchar(254),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`suspended_at` datetime(3),
	`deleted_at` datetime(3),
	CONSTRAINT `tenants_id` PRIMARY KEY(`id`),
	CONSTRAINT `tenants_slug_uq` UNIQUE(`slug`),
	CONSTRAINT `tenants_status_chk` CHECK(`status` in ('provisioning', 'active', 'suspended', 'deleting', 'deleted')),
	CONSTRAINT `tenants_db_mode_chk` CHECK(`db_mode` in ('managed', 'external'))
);
--> statement-breakpoint
ALTER TABLE `tenant_cron_state` ADD CONSTRAINT `tenant_cron_state_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `channel_routes` ADD CONSTRAINT `channel_routes_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_events` ADD CONSTRAINT `webhook_events_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `auth_attempts` ADD CONSTRAINT `auth_attempts_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `impersonation_sessions` ADD CONSTRAINT `impersonation_sessions_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_migration_runs` ADD CONSTRAINT `tenant_migration_runs_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cache_entries_expires_idx` ON `cache_entries` (`expires_at`);--> statement-breakpoint
CREATE INDEX `events_topic_created_idx` ON `events` (`topic`,`created_at`);--> statement-breakpoint
CREATE INDEX `channel_routes_tenant_idx` ON `channel_routes` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `channel_routes_external_platform_idx` ON `channel_routes` (`external_platform_id`);--> statement-breakpoint
CREATE INDEX `webhook_events_tenant_idx` ON `webhook_events` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `impersonation_sessions_tenant_idx` ON `impersonation_sessions` (`tenant_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`tenant_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_absolute_expires_idx` ON `sessions` (`absolute_expires_at`);--> statement-breakpoint
CREATE INDEX `tenant_migration_runs_tenant_idx` ON `tenant_migration_runs` (`tenant_id`,`started_at`);