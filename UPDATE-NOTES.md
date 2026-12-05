# YAPAC 2.0 — Admin approval and refreshed interface

## Before deploying
- Keep a backup of the original project and Supabase database. Existing members, attendance, events, and documents are not intentionally removed.
- Run the full updated `supabase/01-schema.sql` in your existing Supabase SQL Editor.
- In Supabase Authentication → Email provider, keep email sign-in and registrations enabled and turn **Confirm email OFF**. Email remains the sign-in ID only.
- Redeploy both updated Edge Functions (`invite-accounts` and `send-push`) by following README.md. The first function is now email-free account provisioning and admin-assisted password reset. Do not use the previous function version.
- The supplied VAPID public key is blank, so phone push will be disabled until you configure the VAPID keys, worker secret, and cron job as explained in README.md.
- Redeploy the new `dist` on Render.

## Highlights
- Registration collects identity details only; admins independently choose Member, Performer or Organization Officer and officer position. Only admins manage User/Admin account access.
- Pending applicants can track their status and opt into approval alerts. Before approving, check student ID/member code against the real membership roster.
- Modern purple-and-gold sign-in, dashboard overview, action cards, mobile quick navigation, responsive admin approval cards and password visibility control.
- Phone push for approval, published event updates, announcement changes, meeting/minutes notices and attendance, with audience and approval checks. No push is delivered if permissions or setup are missing.
- CSV-created accounts and admin-assisted resets use temporary passwords shared privately, not email.
- Service worker cache updated to version 6.

## Verification
`npm run build` and `npm test` passed in the development environment. Tests exercise templates, admin assignment, signup settings guard, push worker routes, and JS/TS parsing. The production database, Edge Functions and real phone notifications were not modified or live-tested. The local browser binary was unavailable, so actual desktop and mobile rendering should be checked after deployment.
