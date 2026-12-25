-- Subscription pricing: when a café's founding price ends (set at its first approved payment at
-- that price), extra booking-message credit beyond its monthly quota, and whether a transfer was
-- priced at the founding discount.
ALTER TABLE `saas_subscriptions` ADD `founding_until` text;
--> statement-breakpoint
ALTER TABLE `saas_subscriptions` ADD `sms_credit` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `subscription_payments` ADD `founding` integer DEFAULT 0 NOT NULL;
