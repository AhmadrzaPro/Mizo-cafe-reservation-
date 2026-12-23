-- Sign-in sessions of the platform owner in the SaaS console (/saas-admin), who signs in with a
-- code sent to SAAS_OWNER_MOBILE. The browser keeps the token whose hash is `token_hash`.
CREATE TABLE `saas_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`mobile` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_saas_sessions_token_hash` ON `saas_sessions` (`token_hash`);
