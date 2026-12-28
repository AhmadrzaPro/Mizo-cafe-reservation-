-- The survey after a visit: one row per finished booking of a branch that asks for ratings, made
-- when the booking is completed and filled in by the guest from its link (/r/<token>). Asking is
-- off until a café switches it on, because each survey may cost it one SMS.
CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`reservation_id` text NOT NULL,
	`token` text NOT NULL,
	`rating` integer,
	`comment` text DEFAULT '' NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`answered_at` text,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reservation_id`) REFERENCES `reservations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_reviews_reservation` ON `reviews` (`reservation_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_reviews_token` ON `reviews` (`token`);
--> statement-breakpoint
CREATE INDEX `idx_reviews_branch` ON `reviews` (`branch_id`,`answered_at`);
--> statement-breakpoint
ALTER TABLE `branch_settings` ADD `reviews_enabled` integer DEFAULT false NOT NULL;
