-- Paying the subscription, and buying SMS packs, online through the payment gateway: what a
-- payment buys (a subscription period or an SMS pack and its size), the gateway's authority
-- for the callback, and why an online attempt failed.
ALTER TABLE `subscription_payments` ADD `kind` text DEFAULT 'subscription' NOT NULL;
--> statement-breakpoint
ALTER TABLE `subscription_payments` ADD `sms_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `subscription_payments` ADD `authority` text;
--> statement-breakpoint
ALTER TABLE `subscription_payments` ADD `error` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_subscription_payments_authority` ON `subscription_payments` (`method`,`authority`);
