-- Deposits reach the platform's gateway account and are paid on to each café. What was paid on,
-- where each café wants it, and which recorded refunds the platform has sent back to the guest.
CREATE TABLE `cafe_payouts` (
	`id` text PRIMARY KEY NOT NULL,
	`cafe_id` text NOT NULL,
	`amount_rials` integer NOT NULL,
	`reference` text NOT NULL,
	`iban` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text NOT NULL,
	`voided_at` text,
	FOREIGN KEY (`cafe_id`) REFERENCES `cafes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_cafe_payouts_cafe` ON `cafe_payouts` (`cafe_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_cafe_payouts_reference` ON `cafe_payouts` (`reference`) WHERE voided_at IS NULL;--> statement-breakpoint
ALTER TABLE `cafes` ADD `payout_iban` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `cafes` ADD `payout_holder` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `payment_transactions` ADD `sent_at` text;--> statement-breakpoint
-- Until now a refund was recorded after the money had been returned.
UPDATE `payment_transactions` SET `sent_at`=`created_at` WHERE `type`='refund';
