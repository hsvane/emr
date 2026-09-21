CREATE TABLE `social_post_targets` (
	`id` char(36) NOT NULL,
	`post_id` char(36) NOT NULL,
	`channel_id` char(36) NOT NULL,
	`external_post_id` varchar(256),
	`status` varchar(32) NOT NULL DEFAULT 'pending',
	`error` varchar(1024),
	`published_at` datetime(3),
	`insights` json,
	`insights_fetched_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `social_post_targets_id` PRIMARY KEY(`id`),
	CONSTRAINT `social_post_targets_post_channel_uq` UNIQUE(`post_id`,`channel_id`),
	CONSTRAINT `social_post_targets_status_chk` CHECK(`status` in ('pending', 'publishing', 'published', 'failed'))
);
--> statement-breakpoint
CREATE TABLE `social_posts` (
	`id` char(36) NOT NULL,
	`author_id` char(36),
	`body` varchar(65535),
	`media` json NOT NULL DEFAULT ('[]'),
	`scheduled_at` datetime(3),
	`status` varchar(32) NOT NULL DEFAULT 'draft',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `social_posts_id` PRIMARY KEY(`id`),
	CONSTRAINT `social_posts_status_chk` CHECK(`status` in ('draft', 'scheduled', 'publishing', 'published', 'partially_failed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE `social_post_targets` ADD CONSTRAINT `social_post_targets_post_id_social_posts_id_fk` FOREIGN KEY (`post_id`) REFERENCES `social_posts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `social_post_targets` ADD CONSTRAINT `social_post_targets_channel_id_channels_id_fk` FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `social_posts` ADD CONSTRAINT `social_posts_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `social_post_targets_post_idx` ON `social_post_targets` (`post_id`);--> statement-breakpoint
CREATE INDEX `social_post_targets_channel_idx` ON `social_post_targets` (`channel_id`);--> statement-breakpoint
CREATE INDEX `social_post_targets_status_idx` ON `social_post_targets` (`status`);--> statement-breakpoint
CREATE INDEX `social_posts_status_idx` ON `social_posts` (`status`);--> statement-breakpoint
CREATE INDEX `social_posts_scheduled_at_idx` ON `social_posts` (`scheduled_at`);--> statement-breakpoint
CREATE INDEX `social_posts_author_idx` ON `social_posts` (`author_id`);