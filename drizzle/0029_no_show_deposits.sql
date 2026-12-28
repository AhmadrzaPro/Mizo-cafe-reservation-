-- A deposit from guests who missed two bookings in a row, whether or not the branch asks everyone
-- for one. Off until a café switches it on.
ALTER TABLE `branch_settings` ADD `no_show_deposit` integer DEFAULT false NOT NULL;
