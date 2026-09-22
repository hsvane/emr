CREATE TABLE `ai_interactions` (
	`id` char(36) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`task_key` varchar(120),
	`task_id` char(36),
	`conversation_id` char(36),
	`provider` varchar(64) NOT NULL,
	`model` varchar(120) NOT NULL,
	`request` json,
	`response` json,
	`input_tokens` int NOT NULL DEFAULT 0,
	`output_tokens` int NOT NULL DEFAULT 0,
	`duration_ms` int NOT NULL DEFAULT 0,
	`status` varchar(32) NOT NULL,
	`error_code` varchar(64),
	`error` varchar(65535),
	`rating` varchar(32),
	`correction` varchar(65535),
	`feedback_by` char(36),
	`feedback_at` datetime(3),
	`requested_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `ai_interactions_id` PRIMARY KEY(`id`),
	CONSTRAINT `ai_interactions_kind_chk` CHECK(`kind` in ('chat', 'vision', 'stt', 'tts', 'agent', 'test')),
	CONSTRAINT `ai_interactions_status_chk` CHECK(`status` in ('succeeded', 'failed', 'timeout', 'cancelled')),
	CONSTRAINT `ai_interactions_rating_chk` CHECK(`rating` in ('up', 'down'))
);
--> statement-breakpoint
CREATE TABLE `ai_lessons` (
	`id` char(36) NOT NULL,
	`task_key` varchar(120),
	`trigger` varchar(32) NOT NULL,
	`summary` varchar(500) NOT NULL,
	`instruction` varchar(65535) NOT NULL,
	`source_interaction_id` char(36),
	`enabled` boolean NOT NULL DEFAULT true,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `ai_lessons_id` PRIMARY KEY(`id`),
	CONSTRAINT `ai_lessons_trigger_chk` CHECK(`trigger` in ('failure', 'feedback', 'manual'))
);
--> statement-breakpoint
ALTER TABLE `ai_interactions` ADD CONSTRAINT `ai_interactions_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_interactions` ADD CONSTRAINT `ai_interactions_feedback_by_users_id_fk` FOREIGN KEY (`feedback_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_interactions` ADD CONSTRAINT `ai_interactions_requested_by_users_id_fk` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_lessons` ADD CONSTRAINT `ai_lessons_source_interaction_id_ai_interactions_id_fk` FOREIGN KEY (`source_interaction_id`) REFERENCES `ai_interactions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ai_lessons` ADD CONSTRAINT `ai_lessons_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ai_interactions_kind_idx` ON `ai_interactions` (`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_interactions_conversation_idx` ON `ai_interactions` (`conversation_id`);--> statement-breakpoint
CREATE INDEX `ai_interactions_task_idx` ON `ai_interactions` (`task_id`);--> statement-breakpoint
CREATE INDEX `ai_interactions_requested_by_idx` ON `ai_interactions` (`requested_by`,`created_at`);