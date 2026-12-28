# Backups

The Worker writes the whole database to an R2 bucket once a day, as one gzipped SQL file. The file rebuilds the database by itself: tables, rows, then indexes and triggers.

## Turn it on

`wrangler.toml` binds the bucket as `BACKUPS`. Create it before deploying:

```bash
npx wrangler r2 bucket create cafiew-backups
```

Keep the bucket private: the files hold guests' names and mobiles. On Sites, set `"r2": "BACKUPS"` in `.openai/hosting.json`.

Without the binding the app works as before and makes no backup; the console says so.

## What happens

- **When:** the first run of the cron after 04:00 in Tehran. Hosts without a cron do it in the background of a café request. A failed backup is logged as `backup_failed` and tried again an hour later.
- **Name:** `backups/2026-12-28.sql.gz`, or `backups/2026-12-28-1914.sql.gz` when made by hand.
- **How long:** 30 days (`BACKUP_KEEP_DAYS`, 1 to 365), and the first backup of each month for about six months. Old files are removed only after a new one is stored.
- **Left empty:** sign-in codes, sessions, rate limits and table holds. After a restore everyone signs in again.

**The console** (`/saas-admin`, «پشتیبان‌ها») shows the last backups, warns when the newest is over 30 hours old, and can make or download one. «دانلود کل داده‌ها» downloads the database as it is now and needs no bucket.

The bucket is in the same Cloudflare account as the database. Download a file from time to time and keep it, encrypted, somewhere else: that copy is the one left if the account is lost.

A large database may need more CPU time than the Workers Free plan gives. If the log shows the backup exceeding it, use a paid plan.

## Restore

Always restore into a **new, empty** database, never over the running one.

1. Download the file and unpack it: `gunzip cafiew-2026-12-28.sql.gz`.
2. Check that its last line is `-- backup complete: … rows`. Without it the file was cut short; use another.
3. Create a database and load the file:

   ```bash
   npx wrangler d1 create cafiew-restored
   npx wrangler d1 execute cafiew-restored --remote --file cafiew-2026-12-28.sql
   ```

4. Put the new database's name and id in `wrangler.toml`, run `npx wrangler d1 migrations apply cafiew-restored --remote` (it applies only migrations newer than the backup), and deploy.
5. Sign in, and compare a café's bookings with what you expect.

A guest whose data was deleted after the backup is in it again: delete them again after a restore.

Bookings made after the backup are not in it. For a mistake in the last days, D1's own [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) can go back to a given minute.

Try a restore once before the first café pays, and again every few months.
