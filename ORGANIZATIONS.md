# MessHall for multiple organizations

Use the matching API and frontend branches together. This version replaces the single-mess sign-up instructions in the earlier textbook.

## First run on Windows

Install Node.js 22 and Docker Desktop. Start Docker Desktop. Extract the ZIP to a new folder. Use a fresh database for practice.

1. Open PowerShell inside the messhall folder. Run this block once in the newly extracted folder. It creates random credentials for local development. Never commit or share .env.

```powershell
if (Test-Path .env) { throw 'Use a fresh extracted folder' } else {
  $p = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  $s = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  @("POSTGRES_PASSWORD=$p","DATABASE_URL=postgresql://messhall:${p}@db:5432/messhall","JWT_SECRET=$s","CORS_ORIGINS=http://localhost:5173") | Set-Content .env -Encoding ascii
}
node approve.mjs "Practice Mess" "admin@example.test"
# Copy the first output (ID) and keep the second output (key) private.
$id = Read-Host 'Paste the approval ID here'
Add-Content .env "ORG_APPROVALS=$id" -Encoding ascii
docker compose -p messhallpreview up -d --build
docker compose -p messhallpreview logs --tail 30 api
```

Wait until the server starts. Port 3001 must be free. If it is busy, stop the other development server first. The root address http://localhost:3001 should respond. The batches endpoint now requires a login.

2. Open a second PowerShell window in messhall-frontend. Run these lines and leave the command running.

```powershell
npm.cmd ci
Set-Content .env.local 'VITE_API_URL=http://localhost:3001' -Encoding ascii
npm.cmd run dev -- --port 5173 --strictPort
```

3. Open http://localhost:5173 in Chrome. To stop, press Ctrl+C in the website terminal. In the backend folder run docker compose -p messhallpreview stop. To restart, use docker compose -p messhallpreview up -d and repeat the last frontend command.

## How a mess owner gets started

1. Select **Register a mess**. Enter your one-time approval key, the exact approved name (Practice Mess locally), your own name, approved email (admin@example.test locally) and a password of at least 12 characters. This creates a separate organization. Registering a similar name never gives access to another organization.
2. Save the organization code in a secure location. You will need it to sign in again. Anyone with it can join as a student. Give it only to authorized members.
3. Choose a campus date, start and end times, and seat counts. For practice, try tomorrow from 19:00 to 20:00 with 4 mixed seats. Leave unused pools blank. Check the physical capacity before pressing **Publish batch** once.
4. Expand **Organization bookings** to see members and statuses. Press Refresh to reload the report. Only the organizer can cancel a reservation.

## How a student joins

1. In a private browser window select **Join a mess**. Enter the code from the owner, name, email and a unique password. Do not use Register a mess as a student.
2. Select Book. Leave the friends field blank for one seat or add up to three registered friends from your own organization by email. Select Confirm Booking. Check My bookings.
3. Cancel your reservation and check the seat count. A friend's reservation appears in your history but only its organizer can cancel it.
4. Next time select **Sign in** and enter your organization code, email and password. The same email may have separate accounts across organizations. Log out before switching.

## Approve an owner and recover a code

The operator first verifies who controls the mess and its administrator email outside the app. In the backend folder run node approve.mjs "Exact Mess Name" "verified@example.org". Add only the generated ID to the comma-separated API setting ORG_APPROVALS and redeploy the API. Share the key privately with the verified owner. The code is tied to that exact name and email. Consuming it twice is blocked by the database. Remove unused IDs to revoke them. Approval keys have no automatic expiry.

Select Recover code and enter the exact organization name, administrator email and password. Recovery only proceeds for one matching owner. If there are duplicate records, contact the authorized operator for manual identity verification. To rotate a code open Replace joining code, confirm your password and distribute the new code. Active sessions remain valid. Students must request the current code from their administrator. The operator key and student code are different.

## Upgrade and operations

- The migration assigns preexisting accounts and batches to Original MessHall. Pools and reservations follow their parent batch. Existing users may leave the login code blank. No one is promoted automatically. A verified operator must assign an admin to that original organization if it lacks one. Existing administrators see the code on sign-in.
- POST /organizations creates a new organization and admin in one transaction. POST /students/signup requires code. Both return a login session. GET /batches and GET /pools require bearer auth. Socket.IO accepts auth.token and the approved browser origin. GET /admin/bookings lists only the administrator’s organization.
- The server determines organization from the signed-in account. Schedules, friend lookup, pool creation, booking membership, history, cancellation and events use that identity. Isolation is enforced by application code. Database operators and direct SQL can bypass it.
- Before rollout, back up the database, test restore and migration on a copy, and schedule downtime for both services. Stop the old API before migrating, since its queries lack organization filters. Apply the migration with npx prisma migrate deploy and release the matching API and UI together. Do not run the old API against a multi-organization database. Plan a coordinated database and code restore if rollback is necessary.
- The browser uses VITE_API_URL. Keep DATABASE_URL, JWT_SECRET and CORS_ORIGINS on the API. Use a separate staging database. The original live project has not been changed.

## Verification and limits

In the backend folder run npm ci and npm test. To run the organization suite, use a new disposable PostgreSQL database on localhost with a name starting with qa. Set DATABASE_URL for it in your shell, run npx prisma generate and npx prisma migrate deploy, then node test-organizations.mjs. Keep port 32188 free. This creates test records. Use a new database per run.

Tests cover owner approvals, code recovery, rotation, separate organizations, duplicate emails, denied membership and pool access, roles, competing reservations, cancellation and Socket.IO isolation. Prefer this suite to the original single-user race-test.js.

This is a pilot. Owner verification is manual. Student mailbox ownership is unverified. Rate limits are in-memory per server and reset on restart. Before broad public use add verified campus identities, shared abuse controls, schedule conflict and cutoff rules, admin succession, audit logging and tested backups. There is no organization deletion, schedule editor, student removal or password recovery screen yet.
