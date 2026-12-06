# YAPAC V2.2 — Mobile Alignment & Floating Chat

Apply this frontend-only patch over the existing V2.1 YAPAC portal. It does not contain or replace config.js, Supabase SQL, notification keys, or the database.

## Changes
- Removes the duplicate Organization Chart link from mobile navigation.
- Five evenly spaced bottom tabs on compact screens: Home, Attendance, Events, Officers, Account.
- Separate floating Chat icon above the bottom bar, with the combined unread-chat badge. It opens Chat and hides while inside the chat page to avoid covering the composer. The desktop sidebar and mobile menu still include Chat.
- Compact sticky header and scrollable menu; screen-safe margins and bottom spacing for phone home indicators and notches.
- Member and admin attendance tables become labelled, editable cards on phones. Larger screens keep table layout.
- Organization chart, dashboard cards, forms, admin actions, notifications and PDF viewer reflow or wrap to fit smaller devices. Narrow phones use a single-column officer-card layout.
- New service worker cache version to help installed devices pick up the frontend update.
- Attendance rules, user permissions, organization data and notification worker are unchanged.

## Apply
1. Back up your existing jia folder. Extract this ZIP into the existing jia project root (where dist/ is), replacing only the listed files.
2. In VS Code CMD, run:
   ```cmd
   git add dist/index.html dist/styles.css dist/views.js dist/app.js dist/sw.js tests/mobile-layout.mjs UPGRADE-V2.2-MOBILE.md
   git commit -m "Fix mobile layout and separate chat button"
   git push
   ```
3. From Render, deploy the latest commit if automatic deployment is not enabled.
4. On the phone, close and reopen YAPAC while online and refresh the page. Installed PWAs may need to reopen again after the new service worker is installed.

No Supabase SQL, Edge Function redeployment or VAPID key changes are needed for this frontend-only patch.

## Verification
JS syntax, previous smoke tests, notification/organization tests, the mobile navigation structure and labelled attendance form/card tests passed in the source environment. Calculated bottom-tab space was checked for widths 320, 360, 375, 390, 414, 430, 768 and 1024 CSS pixels. A browser executable was unavailable, so actual rendering and touch behavior should be checked on the deployed site in portrait and landscape.
