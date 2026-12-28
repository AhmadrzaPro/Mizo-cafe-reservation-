-- A branch's menu, and items customers pre-order with a booking. A pre-ordered line keeps the
-- name and price it was ordered at, so later menu changes do not alter it. Pre-ordering can be
-- switched off per branch.
CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`branch_id` text NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text DEFAULT '' NOT NULL,
	`price_rials` integer NOT NULL,
	`available` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_menu_items_branch` ON `menu_items` (`branch_id`,`sort_order`);
--> statement-breakpoint
CREATE TABLE `reservation_items` (
	`id` text PRIMARY KEY NOT NULL,
	`reservation_id` text NOT NULL,
	`menu_item_id` text,
	`name` text NOT NULL,
	`price_rials` integer NOT NULL,
	`quantity` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`reservation_id`) REFERENCES `reservations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_reservation_items_reservation` ON `reservation_items` (`reservation_id`);
--> statement-breakpoint
ALTER TABLE `branch_settings` ADD `preorder_enabled` integer DEFAULT true NOT NULL;
