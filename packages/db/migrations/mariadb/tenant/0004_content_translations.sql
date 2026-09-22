CREATE TABLE `content_translations` (
	`id` char(36) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` char(36) NOT NULL,
	`field` varchar(64) NOT NULL,
	`source_locale` varchar(10) NOT NULL,
	`target_locale` varchar(10) NOT NULL,
	`source_hash` varchar(64) NOT NULL,
	`text` varchar(65535) NOT NULL,
	`provider` varchar(32) NOT NULL,
	`status` varchar(32) NOT NULL,
	`reviewed_by` char(36),
	`reviewed_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `content_translations_id` PRIMARY KEY(`id`),
	CONSTRAINT `content_translations_entity_uq` UNIQUE(`entity_type`,`entity_id`,`field`,`target_locale`),
	CONSTRAINT `content_translations_status_chk` CHECK(`status` in ('machine', 'reviewed'))
);
--> statement-breakpoint
ALTER TABLE `contacts` ADD `notes_locale` varchar(10);--> statement-breakpoint
ALTER TABLE `messages` ADD `body_locale` varchar(10);--> statement-breakpoint
ALTER TABLE `content_translations` ADD CONSTRAINT `content_translations_reviewed_by_users_id_fk` FOREIGN KEY (`reviewed_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `content_translations_search_idx` ON `content_translations` (`entity_type`,`field`,`target_locale`);--> statement-breakpoint
CREATE INDEX `content_translations_review_idx` ON `content_translations` (`status`,`updated_at`);--> statement-breakpoint
-- The seed stored translation.provider/mode with values of an earlier enum (none|deepl|google|ai,
-- manual|automatic, spec §15.4 now: inherit|none|libretranslate|deepl|llm, off|on_demand|eager).
-- Nothing could use them before Stage 11; dropping the rows makes readers use the new defaults.
DELETE FROM `settings` WHERE `key` IN ('translation.provider', 'translation.mode');
