-- Who walks into a café's 3D floor: the first name and gender a visitor gives on arriving, for the
-- figure they walk as and the greeting at the door. No phone number or IP is kept. A visitor's
-- device keeps a token whose hash is `token_hash`, so a return visit counts on the same row.
CREATE TABLE `cafe_visitors` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`name` text NOT NULL,
	`gender` text NOT NULL,
	`visits` integer DEFAULT 1 NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_cafe_visitors_token_hash` ON `cafe_visitors` (`token_hash`);
--> statement-breakpoint
CREATE INDEX `idx_cafe_visitors_branch_seen` ON `cafe_visitors` (`branch_id`,`last_seen_at`);
