# YAPAC 3.0 update

**Existing portal:** Follow [UPGRADE-V3.0.md](UPGRADE-V3.0.md) first. This release adds phone alert recovery/testing, admin broadcast reminders, a refreshed layout, repaired admin password-reset handling and removes Chat. The older V2 instructions below are historical setup references; do not rerun the initial schema on an existing migrated database.

# YAPAC Member Portal

Youth Alliance for Performing Arts and Culture · Southern Luzon State University, Lucena Campus

Version 2.0 — modern, responsive purple-and-gold member portal with Supabase Auth, individual attendance, meeting notices, minutes, chat, and phone notifications. The supplied Supabase project URL and publishable key are in `dist/config.js`. The sign-in screen uses real Supabase accounts.

## 1. Set up the database

1. Open your YAPAC Supabase project and go to **SQL Editor**.
2. Paste and run all of `supabase/01-schema.sql`. The same file updates an earlier installation and keeps its accounts and records. It sets up signup, roles, meeting audiences, activity statuses, attendance rosters, and the private document bucket. Existing attendance links to a scheduled activity when the title and Philippine date identify a single published meeting or event.
3. In the hosted Supabase dashboard, go to **Authentication → Sign In / Providers → Email**. Keep the Email provider enabled (email is the sign-in ID), enable registration, and **turn OFF Confirm email**. Save before testing signup. The frontend checks the public Auth settings first and blocks signup if the server would require email confirmation. If optional Supabase security notification emails (such as password-changed emails) were previously enabled, review those under Authentication → Email Templates; disable them if your organization requires strictly no emails. No email verification, invitations, or password reset emails are used by this version. Signup immediately creates a session that can only see its pending approval. Admins must verify the actual member identity/student code against campus records before approving, because email ownership is not verified. Never approve based on email alone. Existing unconfirmed accounts should be checked individually and confirmed by a trusted administrator using the Supabase dashboard; do not bulk-confirm them blindly.
4. The bundled SQL is an in-place migration; it does not drop accounts, attendance, events or documents. Back up your production database first. Run the migration before deploying the new frontend and functions.

The browser uses only the publishable key in `dist/config.js`. Set the private credentials from the next sections in your terminal or Supabase project.

## 2. Create the first admin

Install Node.js and run this in the extracted `YAPAC-Web-App` folder:

```powershell
node supabase/create-first-admin.mjs
```

Press Enter to accept your prefilled project URL. Enter the admin email you control and display name. For the private prompt, copy a **secret API key** or legacy **service_role** key from Supabase **Project Settings → API Keys**. Type the key only in that local terminal. The terminal hides the private key and password.

The script creates a confirmed Supabase Auth account if needed and grants it YAPAC admin access. If that email already belongs to a confirmed account, the script assigns the first admin role and you use its existing password. A different existing first admin blocks another bootstrap attempt. You can also create and confirm the Auth account in the Supabase Dashboard and run `supabase/02-first-admin.sql` with that account's details.

## 3. Deploy on Render

1. Push the contents of `YAPAC-Web-App` to your YAPAC GitHub repository. Keep `render.yaml` and `dist/` at the repository root. The bundled Supabase client is inside `dist/vendor/`.
2. In Render, choose **New → Blueprint** and select the YAPAC repository. The blueprint creates a Static Site that serves `dist`. If your current service shows a **Start Command** field or an error such as `Cannot find module '/opt/render/project/src/start'`, create a **New → Static Site** for the portal.
3. For manual setup, choose **New → Static Site**, connect the YAPAC repository, and enter these settings.

   | Render field | Value |
   | --- | --- |
   | Root Directory | Leave blank when `dist/` is at the repository root. Enter `YAPAC-Web-App` if you uploaded the entire extracted folder as a subfolder. |
   | Build Command | `node --input-type=module --check < dist/app.js` |
   | Publish Directory | `dist` |

4. In Supabase **Authentication → URL Configuration**, set **Site URL** to the exact Render HTTPS address. Add that address to **Redirect URLs**. If testing locally, add `http://127.0.0.1:8080/` too.
5. For an existing installation, run the updated `supabase/01-schema.sql` before deploying this version. Keep your `dist/config.js` values, commit the updated files, and deploy the latest commit on Render.

To check locally on Windows with Python, open the extracted folder in a terminal and run:

```powershell
py -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open [http://127.0.0.1:8080/](http://127.0.0.1:8080/). Sign in with your Supabase account. The installed app caches its interface. Auth, private records, uploads, and chat use a network connection.

## 4. Use the portal

| Task | Where to go |
| --- | --- |
| Apply as a member or officer | **Sign up**. Enter your name, student ID or member code, email/sign-in ID, optional committee or section, and password. No email verification or role selection. The account stays pending until an admin approves it. |
| Approve a request | **Account Approval**. Verify the identity, choose a decision and independently assign a role. Choose a position if assigning Organization Officer. |
| Manage members | **Account Management**. Search users, edit member classifications, approve or suspend access, and create accounts from CSV or issue temporary member passwords without email. |
| Manage system roles | **Roles & Access**. Assign the separate **User** or **Admin** account role. Only approved users can be promoted; admins cannot change their own role, the last admin cannot be demoted, and an admin without an approved member profile cannot be demoted from this screen. |
| View your own attendance | **My Attendance**. The page shows your account role, member classification, totals, and records. |
| Record attendance by activity | **Member Attendance → By meeting or event**. Choose a published activity to load its roster. For a selected meeting notice, the roster shows its approved invitees. |
| Change a meeting or event status | Choose **Change status** in the Admin Desk or above the activity roster to set **Planned**, **Ongoing**, or **Cancelled**. Choose **Finalize attendance** on the roster to mark it **Completed**. |
| Record one person's attendance | **Member Attendance → By person**. Open the member portal, choose **Record attendance** and select an eligible meeting or event. **Save and notify** posts the record. |
| Upload a batch of attendance | **Member Attendance → Upload attendance CSV**. Choose an open meeting or event, fill in the template, then choose **Upload and notify**. |
| Publish a meeting notice | **Admin Desk → New meeting notice**. Add the title, PHT time, venue, and notice text or PDF. Choose **All approved members** or **Selected people**, check **Published**, and save. |
| Share meeting minutes | **Admin Desk → Upload minutes**. Attach a PDF or DOCX up to 8 MB, or enter the minutes as text. Check **Published** and save. All approved members can read it under **Minutes of Meeting**. |
| Publish events and announcements | **Admin Desk**, then select the relevant section. Save as a draft or publish when ready. |
| Sign out or close an edit | **Sign out** opens a confirmation on every signed-in screen. Closing an unsaved form offers a discard confirmation. When supported, the browser shows its own leave prompt for an unsaved form on page exit. |

System account roles are **User** and **Admin**. Every non-admin account is treated as a User by default; only an existing Admin can promote an approved User to Admin through **Roles & Access**. A User account can access approved member features; an Admin account can manage system content, approvals, attendance, and account roles. These system roles are separate from the member classifications **Member**, **Performer**, and **Organization Officer**. Organization Officer positions appear on member profiles and still use regular User access unless an Admin separately promotes that account to Admin. Sign-up never lets a person choose any role for themselves. The database ignores self-supplied role requests and only admins can grant actual roles.

Selected meeting recipients can open the notice and its PDF. New publication, meaningful content edits, status changes and uploaded replacements queue phone notifications for the current recipients who opted in. Published event changes also queue notifications. Pending members can enable alerts for account approval before being admitted. Pending members cannot read or receive private member updates. When an admin adds people to an already published notice, the newly invited people receive an alert. Attendance alerts go to the members whose records were uploaded or changed. The alert opens My Attendance.

**Save draft** keeps roster edits visible to admins. **Finalize attendance** becomes available on the scheduled date in Philippine time. Mark everyone on the roster, then finalize to publish the records, queue alerts for new or changed marks, and close the activity. To revise a completed or cancelled activity, change its status to **Ongoing** to reopen the roster.

Attendance CSV uses `email,status,remarks`. Remarks are optional. Attendance marks are Present, Late, Absent, and Excused. Uploading for the same selected activity updates the listed members' records. For account imports, use `email,full_name,program,discipline` and the template under Account Management.

## 5. Enable CSV account creation, admin-driven password resets and phone alerts

The Edge Function retains its old deployment name (invite-accounts) for compatibility, but now only creates confirmed pending accounts or issues temporary passwords; it never sends email. Deploy this replacement and do not retain the old function code. Only signed-in admins can call it. Temporary passwords are displayed once; share them privately and ask users to change them in Account settings after approval. For admin password resets, use the Supabase dashboard after verifying identity.

Set the Render URL in place of `YOUR-RENDER-SITE.onrender.com`. Run from the project folder with Node.js 20 or newer:

```sh
npx supabase@2 login
npx supabase@2 link --project-ref ftizasuihhdxyhiugbrh
npx supabase@2 secrets set "YAPAC_SITE_URL=https://YOUR-RENDER-SITE.onrender.com/"
npx supabase@2 functions deploy invite-accounts --no-verify-jwt
npx web-push@3.6.7 generate-vapid-keys --json
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy `supabase/push.env.example` to `supabase/push.local.env`. Fill in the contact email, VAPID keys, and 64-character worker secret. Put the **public VAPID key** in `dist/config.js` and redeploy on Render.

```sh
npx supabase@2 secrets set --env-file supabase/push.local.env
npx supabase@2 functions deploy send-push --no-verify-jwt
```

Run `supabase/03-enable-push.sql` in SQL Editor after replacing its project URL and worker secret. It schedules the notification worker. Keep the VAPID private key and worker secret in Supabase secrets and your local setup files.

The first time a newly approved member enters on a device, the app offers **Install YAPAC**. Choose **Install app** or **Later**. On iPhone or iPad, install from Safari using **Share → Add to Home Screen**, then open YAPAC from its icon. Pending or approved account holders can tap **Phone notifications → Enable on this device** and permit alerts. Enable on each intended phone. The queue runs every minute; actual delivery depends on the browser, OS, connection and notification permissions. Explicit sign-out disables that device’s subscription for privacy. Signing in again requires enabling alerts again. The app is a PWA, not a native Android/iOS binary. Verify delivery on an actual phone after enabling push.

## Verify the setup

1. Confirm Email must be OFF in the Supabase hosted project. Register two test members; no email or OTP prompt should appear, and both should land on Pending approval. Attempt to enter the member/admin pages before approval; access must stay blocked. Enable phone notifications on one pending account. As admin, approve the two test members and assign different roles; verify the opted-in member receives approval push and the screen unlocks on refresh. Verify role selection is admin-only.
   - Try account CSV import and password reset with test accounts; confirm no email is sent and the result provides a temporary password. Verify non-admin callers are denied.
   - Publish an event, edit its date and publish a regular announcement; confirm the proper phone alert opens its corresponding page. Test with a pending and an approved account; pending users should not receive general alerts.
2. Publish a notice for just one test member. Confirm only that member can read it, download its PDF, and receive its alert.
3. Publish minutes and confirm both approved members can open the document.
4. Open that meeting under **Member Attendance → By meeting or event**. Check the invitee roster and save a draft. On the scheduled date, finalize with every invitee marked. Confirm the activity changes to **Completed** and the invited member receives the record and phone alert.
5. Open an eligible member under **By person** and post a record for a different open activity. Confirm only that member sees the posted record.
6. In **Roles & Access**, promote one approved test member to Admin and confirm the account appears as Admin after signing in again. Demote that test account back to User and confirm its Admin Desk access is removed after refreshing its session.
7. Confirm the current admin cannot change their own role, the last remaining admin cannot be demoted, and an admin without an approved member profile is protected from accidental demotion.
8. Check the first-entry install prompt and the **Sign out** confirmation from a member portal.

Newsreader and DM Sans are bundled in `dist/assets/fonts/` with their Open Font Licenses.

[Supabase Auth admin documentation](https://supabase.com/docs/reference/javascript/auth-admin-createuser) · [Render Blueprint documentation](https://render.com/docs/blueprint-spec) · [WebKit Web Push guidance](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
