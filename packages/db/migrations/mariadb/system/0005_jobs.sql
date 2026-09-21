CREATE TABLE `jobs` (
	`id` char(36) NOT NULL,
	`queue` varchar(32) NOT NULL,
	`data` json NOT NULL,
	`run_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`attempt` int NOT NULL DEFAULT 1,
	`max_attempts` int NOT NULL,
	`singleton_key` varchar(255),
	`started_at` datetime(3),
	`lease_until` datetime(3),
	`last_error` varchar(2000),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `jobs_queue_status_run_at` ON `jobs` (`queue`,`run_at`,`id`);--> statement-breakpoint
CREATE INDEX `jobs_singleton_key` ON `jobs` (`singleton_key`);