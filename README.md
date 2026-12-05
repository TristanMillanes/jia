# YAPAC Member Portal

Youth Alliance for Performing Arts and Culture · Southern Luzon State University, Lucena Campus

A purple-and-gold member portal with Supabase Auth, individual attendance, meeting notices, minutes, chat, and phone notifications. The supplied Supabase project URL and publishable key are in `dist/config.js`. The sign-in screen uses real Supabase accounts.

## 1. Set up the database

1. Open your YAPAC Supabase project and go to **SQL Editor**.
2. Paste and run all of `supabase/01-schema.sql`. The same file updates an earlier installation and keeps its accounts and records. It sets up signup, roles, meeting audiences, activity statuses, attendance rosters, and the private document bucket. Existing attendance links to a scheduled activity when the title and Philippine date identify a single published meeting or event.
3. In **Authentication**, enable email sign-up and confirmation. Set custom SMTP so actual members can receive verification, invitation, and password reset emails.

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
| Apply as a member or officer | **Sign up**. Enter your name, student ID or member code, email, optional committee or section, requested role and officer position, and confirmed password. Verify the email before signing in. |
| Approve a request | **Account Approval**. Choose a decision and assigned role. Choose a position if assigning Organization Officer. |
| Manage members | **Account Management**. Search users, edit member roles, suspend or reactivate access, and upload CSV invitations. |
| View your own attendance | **My Attendance**. The page shows your role, totals, and records. |
| Record attendance by activity | **Member Attendance → By meeting or event**. Choose a published activity to load its roster. For a selected meeting notice, the roster shows its approved invitees. |
| Change a meeting or event status | Choose **Change status** in the Admin Desk or above the activity roster to set **Planned**, **Ongoing**, or **Cancelled**. Choose **Finalize attendance** on the roster to mark it **Completed**. |
| Record one person's attendance | **Member Attendance → By person**. Open the member portal, choose **Record attendance** and select an eligible meeting or event. **Save and notify** posts the record. |
| Upload a batch of attendance | **Member Attendance → Upload attendance CSV**. Choose an open meeting or event, fill in the template, then choose **Upload and notify**. |
| Publish a meeting notice | **Admin Desk → New meeting notice**. Add the title, PHT time, venue, and notice text or PDF. Choose **All approved members** or **Selected people**, check **Published**, and save. |
| Share meeting minutes | **Admin Desk → Upload minutes**. Attach a PDF or DOCX up to 8 MB, or enter the minutes as text. Check **Published** and save. All approved members can read it under **Minutes of Meeting**. |
| Publish events and announcements | **Admin Desk**, then select the relevant section. Save as a draft or publish when ready. |
| Sign out or close an edit | **Sign out** opens a confirmation on every signed-in screen. Closing an unsaved form offers a discard confirmation. When supported, the browser shows its own leave prompt for an unsaved form on page exit. |

Final organizational roles are Member, Performer, and Organization Officer. Organization Officer positions appear on member profiles and use regular member access. Only an Admin account can manage system content and approvals.

Selected meeting recipients can open the notice and its PDF. New publication and uploaded replacements queue phone notifications for the current recipients who opted in. When an admin adds people to an already published notice, the newly invited people receive an alert. Attendance alerts go to the members whose records were uploaded or changed. The alert opens My Attendance.

**Save draft** keeps roster edits visible to admins. **Finalize attendance** becomes available on the scheduled date in Philippine time. Mark everyone on the roster, then finalize to publish the records, queue alerts for new or changed marks, and close the activity. To revise a completed or cancelled activity, change its status to **Ongoing** to reopen the roster.

Attendance CSV uses `email,status,remarks`. Remarks are optional. Attendance marks are Present, Late, Absent, and Excused. Uploading for the same selected activity updates the listed members' records. For account imports, use `email,full_name,program,discipline` and the template under Account Management.

## 5. Enable email invitations and phone alerts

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

The first time a newly approved member enters on a device, the app offers **Install YAPAC**. Choose **Install app** or **Later**. On iPhone or iPad, install from Safari using **Share → Add to Home Screen**, then open YAPAC from its icon. Once signed in, tap **Phone notifications → Enable on this device** and permit alerts. Verify delivery on an actual phone after enabling push.

## Verify the setup

1. Sign in as the first admin and as two test members. Approve the member accounts and give them different roles.
2. Publish a notice for just one test member. Confirm only that member can read it, download its PDF, and receive its alert.
3. Publish minutes and confirm both approved members can open the document.
4. Open that meeting under **Member Attendance → By meeting or event**. Check the invitee roster and save a draft. On the scheduled date, finalize with every invitee marked. Confirm the activity changes to **Completed** and the invited member receives the record and phone alert.
5. Open an eligible member under **By person** and post a record for a different open activity. Confirm only that member sees the posted record.
6. Check the first-entry install prompt and the **Sign out** confirmation from a member portal.

Newsreader and DM Sans are bundled in `dist/assets/fonts/` with their Open Font Licenses.

[Supabase Auth admin documentation](https://supabase.com/docs/reference/javascript/auth-admin-createuser) · [Render Blueprint documentation](https://render.com/docs/blueprint-spec) · [WebKit Web Push guidance](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
