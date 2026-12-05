# YAPAC V2.1 — Organization Chart, Notifications & Meeting Notice Viewer

This is an **upgrade for the existing YAPAC V2.0 project**, not a replacement database or new project.
The ZIP intentionally does not contain `dist/config.js`, authentication credentials, VAPID keys, secrets, or the original base schema. Keep your existing configured files.

## What changed

- Notification center available to approved members and administrators, with independent unread counters for general chat, rehearsals chat, announcements, meeting notices, minutes, events, attendance, account updates, organization chart, and administrator approval/management modules.
- New notifications are stored on the server, so counts persist across devices. Opening a module while visible or opening a particular notification marks the relevant updates read. The bell shows the total; Mark all as read is also available. Visible clients check for updates about every 12 seconds. Old messages and updates are not imported as unread.
- Existing push alerts remain supported. New chat alerts, officer-lineup alerts and administrative updates use the existing VAPID keys, subscriptions and scheduled worker. Chat push alerts exclude the sender and do not expose the message body or sender identity on the lock screen.
- Organization Chart is visible to approved members and admins. Named positions use the 14 existing roles, in the order already defined by your application. Cards show the actual approved accounts assigned Organization Officer and the relevant position. A vacant slot displays “Not existing”. Multiple accounts assigned to one position are displayed rather than silently omitted. Custom positions appear separately. Only names and positions are shared; no email, student ID or other account information.
- The supplied banner is used as the organization-chart header, with a matching purple/gold design. Chart cards reflow from four columns to two columns on smaller devices, and the officer chart has a mobile bottom-navigation link.
- Meeting attachments now open in a protected PDF preview. No forced download. The alternate Open PDF viewer link is available because embedded viewing depends on browser support. Existing minutes download and printed-text notice functions remain unchanged.

## Step 1: Extract the upgrade safely

1. Back up your local GitHub clone and production database.
2. Extract the contents of this ZIP into your existing **jia** project directory (the one containing dist and supabase). Choose Replace for the files listed in the ZIP.
3. Make sure your local `dist/config.js` still has your configured VAPID public key. Never upload the private key or worker secret to GitHub.

## Step 2: Deploy the updated push worker

In the VS Code CMD terminal, inside your existing linked project:

```cmd
npx.cmd supabase@2 functions deploy send-push --no-verify-jwt
```

The function retains its own worker-secret validation. No new key generation or cron setup is needed if V2 notifications were already configured. If you have not completed V2 push setup, finish its original instructions first or after the upgrade; the in-app inbox does not require phone push.

## Step 3: Run the new SQL migration

1. Open your existing Supabase project → SQL Editor → New query.
2. Copy all of `supabase/04-notifications-organization.sql` into the editor and press Run.
3. If your V2 base schema was never installed, first run the V2 `01-schema.sql` from your existing project, then run 04. Do not rerun old V2 schema after installing 04: it would restore the older worker function and queue constraint.
4. The SQL is transactional and additive; it preserves records and existing notification configuration.

## Step 4: Commit and redeploy Render

After successful SQL and worker deployment:

```cmd
git add dist/app.js dist/backend.js dist/content.js dist/views.js dist/index.html dist/styles.css dist/sw.js dist/assets/organization-header.webp supabase/04-notifications-organization.sql supabase/functions/send-push/index.ts tests/notifications-organization.mjs UPGRADE-V2.1.md
git commit -m "Add organization chart and module notifications"
git push
```

Open the Render dashboard → YAPAC portal → Manual Deploy → Deploy latest commit (if not auto-deployed). Refresh the web app after the deployed version is live. If installed on a phone, reconnect and restart the app to load the new service worker.

## Step 5: Verify

- Sign in as admin. In Account Management, assign an approved test account the Organization Officer classification and the desired position. Open Organization Chart, verify the name and icon appear.
- Sign in as an approved non-admin user on a separate device. Confirm they can open Organization Chart but cannot manage assignments.
- Send a chat message from the admin's account. Verify the member gets an unread Chat badge (including the appropriate room) and can open the notification center. For phone delivery, enable Phone settings in the notification center on the member's intended device, then close the app without signing out, send another chat message, and wait for the push worker. Sender should not receive their own chat alert.
- Publish a new notice, event, minutes document or post attendance for the member. Confirm the correct module receives an unread count, and the update can be opened. Test selected meeting recipients and confirm other members cannot open the meeting document.
- Open a meeting notice with an attached PDF: select View notice PDF. Use Open PDF viewer if your phone's browser cannot embed it.
- Check a vacant officer slot shows “Not existing” and duplicate role assignments are visibly represented.

## Local checks

The existing V2 smoke tests and new notification/organization tests passed:
```cmd
npm.cmd run build
npm.cmd test
node tests/notifications-organization.mjs
```

JavaScript and Edge Function syntax were checked. Templates, all standard slots, escaping, badge grouping, route validation, existing notification routes, and new service-worker notification routes were exercised with mocked data. The production database and real push delivery were not changed or tested in the development environment. The local browser executable was unavailable, so the responsive layout and PDF rendering still need visual checks on your actual deployed devices.
