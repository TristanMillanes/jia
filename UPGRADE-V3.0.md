# YAPAC 3.0 — Phone Alerts, Admin Reminders & Portal Refresh

This is the complete updated source snapshot for your existing YAPAC project. It preserves the current Supabase project URL, publishable key, public VAPID key, branding, member records, meetings, minutes, events, attendance, roles and officer chart. It does **not** contain private VAPID keys, server secrets, Git history, or local Supabase CLI state.

## What changed

- New purple-and-gold dashboard with clearer date, metrics, unread counter, quick-access shortcuts and phone notification status. Responsive sidebar and five-tab mobile navigation; no floating chat button.
- **Phone alerts:** actual Web Push via the existing Supabase queue and service worker, not just in-app badges. Seven-day requested provider retention, longer retries, recovery of missing/expired registrations for previously opted-in devices when reopened/reconnected, and a one-time missed-update summary when a registration is recovered.
- **Device test:** phone alert settings include an actual server-sent test with queued/accepted/retry/expired/failed status. Provider acceptance does not prove the device showed the alert.
- **Admin reminders:** Admin Desk → Create reminder → title + message → Review and send. Publishes a permanent announcement and queues a native alert for opted-in approved members and admins. Title and up to 180 characters of the explicit reminder can appear on lock screens. Do not broadcast sensitive data. Counts are eligible accounts and registered devices, not confirmed deliveries.
- **Password reset:** Account Management → Reset password → confirm. Updated Edge Function verifies the caller's admin role, member's linked Supabase Auth identity and successful password update before displaying a newly generated temporary password. Shares no credentials by email. Admins cannot reset other admins via this function; an existing signed-in session may remain valid until it expires, so test using a fresh sign-in.
- **Conversation/chat:** removed from UI and its server access/notification trigger disabled. Historical chat messages are preserved privately, not deleted.

## Upgrade the existing project (do not create a new database)

1. Back up the existing repo and database. Extract the ZIP. Copy the contents of its `jia` folder over the existing project root, **preserving your existing .git folder** and local private environment files. Do not publish a private env file.
2. In the same hosted Supabase project, open SQL Editor. If the previous V2.1 migration has already been applied (the existing notification center/14 officer positions are present), run **`supabase/05-phone-alerts-reminders.sql`** only. If 04 was never installed, apply `supabase/04-notifications-organization.sql` first, then 05. Both are transactional. Do not rerun 01 on a live database that has later migrations.
3. From the project directory in VS Code terminal, link the existing Supabase project if needed, then redeploy BOTH Edge Functions:
   ```cmd
   npx supabase@2 link --project-ref YOUR_EXISTING_PROJECT_REF
   npx supabase@2 functions deploy send-push --no-verify-jwt
   npx supabase@2 functions deploy invite-accounts --no-verify-jwt
   ```
   The existing project reference is part of the URL in `dist/config.js`. The two functions authenticate internally: send-push uses the private job secret; invite-accounts validates the admin's actual Auth token and officer role. Do not remove those checks.
4. Confirm the existing secret `YAPAC_SITE_URL` exactly matches the deployed Render HTTPS URL, especially if the Render domain changed. If necessary set it (replace the example with your actual URL):
   ```cmd
   npx supabase@2 secrets set "YAPAC_SITE_URL=https://YOUR-RENDER-SITE.onrender.com"
   ```
   Multiple explicit allowed production URLs may be comma-separated; do not use wildcards. The VAPID public key in dist/config.js must match the private/public key pair in Supabase secrets. **Do not generate new keys just for this upgrade**; rotating keys requires existing phones to enable alerts again.
5. Open `supabase/06-check-notification-health.sql` in SQL Editor and verify the existing `yapac-send-push` cron job is active and runs every minute. If the job is missing, follow README's original push setup and run the configured `03-enable-push.sql` with matching existing job secret. If you cannot retrieve the existing key pair, plan a key rotation and re-registration on all devices. Never expose the private keys.
6. Run:
   ```cmd
   npm run build
   npm test
   git add dist supabase tests package.json render.yaml server.cjs README.md UPGRADE-V3.0.md
   git commit -m "YAPAC 3.0: phone alerts, admin reminders and account reset"
   git push
   ```
   Make sure no secret file is accidentally staged with `git status` before committing. On Render, deploy the updated branch and wait for the live website to update.

## Verify on actual devices after deployment

1. Android: visit the HTTPS site in Chrome or a browser supporting Web Push; install if desired. iPhone/iPad (iOS/iPadOS 16.4 or later): add the site to the Home Screen and open from the icon.
2. Stay signed in. Open **Phone alerts → Enable notifications** (or Repair notifications) and Allow. Existing registered devices may show Enabled automatically. Each phone must opt in separately.
3. Tap **Send test notification**. Return to the Home Screen (do not force-stop the browser), then wait at least 1–2 minutes. Verify the system notification appears outside the YAPAC app. Tap it and verify navigation.
4. For an offline test, turn off Wi-Fi and mobile data on a test phone. From an admin account on another device publish a test reminder. Wait until the push worker has dispatched it, reconnect the test phone, and check the notification shade/lock screen. The push service decides actual retention; seven days is requested, not a guarantee. If the subscription expired, reopen YAPAC while online to repair it. The persistent notification center keeps unread campus updates.
5. Confirm that the reminder appears for approved members, reaches registered devices, and does not reach pending/declined members. Ensure a non-admin cannot access the broadcast form/RPC.
6. Reset a **test member** password from Account Management. Open a separate private/incognito window to verify the old password fails and the returned temporary password signs in. Ask the member to change it personally; verify regular members cannot reset other users.
7. Check attendance, meeting notices, minutes, event detail links, organization chart, and role management on a desktop and different phone widths.

### If no phone notification arrives

- Confirm the device reports Enabled, OS notifications and lock-screen alerts are allowed, and Focus/Do Not Disturb isn't hiding them.
- Check the test result. Queued for several minutes → check the cron job and Edge Function logs. Provider 401/403 → verify the VAPID private/public pair and subject, and the worker secret matches Vault. A 404/410 endpoint is expired; use Repair notifications. Provider acceptance alone does not prove display.
- Cron success only means the database scheduled its HTTP request, not that the Edge worker delivered it. Inspect Supabase Edge Function logs for the dispatch summary and HTTP errors. Run the provided read-only health SQL. Don't share screenshots containing secrets or endpoints.
- Explicit sign-out disables the device push subscription for privacy. Sign back in and enable it again.
- Browser/OS restrictions (including force-stop, blocked notifications, expiry, battery/network settings) can prevent or delay background delivery. The app cannot override these restrictions.

### If password reset still fails

- Verify invite-accounts is deployed, the project is the same one used by dist/config.js, and YAPAC_SITE_URL matches the exact Render origin.
- The function requires the admin to be a confirmed Supabase Auth account with an officer row, and the target to be a non-admin member linked to an Auth user.
- Check the exact Auth error code in the function logs. Never reveal the service-role key or temporary password in logs or public posts.

## Verification performed in source environment

- JS syntax checks and five automated test suites passed, including real service worker handler and Edge Function handler logic with mocked provider/Auth calls.
- Browser smoke test source is included (`tests/browser-smoke.py`), but the supplied browser executable was missing in this environment, so live responsive rendering was not confirmed.
- SQL migration has been statically reviewed; it has not been executed against the live database. Live device delivery and real Auth password changes have not been tested here. Follow the device acceptance steps before rollout.

For optional browser smoke test, install Playwright and its Chromium binary, start the local server on port 18764, and run `python tests/browser-smoke.py`. The test intercepts Supabase requests and uses fake data only.
