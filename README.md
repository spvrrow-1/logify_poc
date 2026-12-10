# Logify

Logify is a web app for monthly timesheets and vacation tracking that I built for a 20-person IT consulting firm.

## Why

About 10 to 15 developers there are billed out to client projects. Before Logify, everyone filled in an Excel list each month and sent it by e-mail. Vacation was tracked as Outlook appointments. At the end of the month someone collected all the lists, merged them by hand and forwarded the timesheets to each client.

I wanted one place where developers log their hours, sign the month and get a PDF, and where an admin can check, lock and merge the sheets without copying cells between files.

## What it does

- One timesheet per person, each month. Working days start at 8 hours, weekends and Bavarian public holidays at 0 (holidays come from the Nager.Date API and are cached in the database).
- Fast month editing: select a range of days and apply a project, category or hours, copy projects from the previous month, paste a column of numbers, undo for bulk changes.
- Submitting a month needs an uploaded signature image. The signed sheet is exported as a PDF with Puppeteer, optionally with a breakdown table per project and per BA number.
- Admin views: all timesheets with filters, lock a sheet or a whole month, merge several sheets into one PDF, manage clients, projects and accounts, approve new accounts.
- Timeoff: employees record paid or unpaid vacation days, admins set an annual allowance per person. Recorded vacation is synced into the matching timesheets (0 hours, no project), and the original values are kept so the sync can be undone.
- An append-only audit log of changes, and a read-only payroll endpoint that returns a month of hours per person as JSON.

## How it works

Next.js 15 (App Router) with React 19 and TypeScript, Tailwind CSS 4, Prisma 6. Production runs on SQL Server; the local demo uses SQLite. Tests run on Vitest, partly property-based with fast-check.

Pages are server components that read the session and check the role before rendering. All writes go through route handlers under `src/app/api`, and each handler checks the session and role again on its own. A middleware in front of all routes handles the CSRF check, rate limits and the Content Security Policy. The business rules (editable-month window, locks, vacation counting, sync) live in `src/lib` and are covered by unit tests with mocked database access. Signature images go to Azure Blob Storage when it is configured, otherwise to a local `storage/` folder. Submission e-mails go through Resend if an API key is set, otherwise they are only logged.

Some background notes are in `docs/` (`application.md`, `design-decisions.md`, `timeoff.md`).

## Security

**Sign-in.** In a real deployment the only way in is Microsoft Entra ID: OAuth 2.0 authorization code flow with PKCE, `state` and `nonce`, as a confidential client. The callback verifies the ID token signature against the tenant's published keys (JWKS, with `jose`) and checks issuer, audience, tenant, expiry and nonce. A new account starts as `pending` until an admin approves it. In demo mode there is a one-click login for the seeded fictional accounts instead (see below), and nothing is sent to Microsoft.

**Sessions.** A random 32-byte token in an `httpOnly`, `SameSite=Lax`, `Secure` cookie, stored server-side in a `Session` table, valid for 12 hours. Logout deletes the row.

**Roles.** `developer` and `admin`. Admin is not set in the app. It mirrors membership of one Entra ID security group from the `groups` claim and is re-read on every sign-in. If the group ID is not configured, nobody is admin. Role and status are read from the database on every request. A sign-in that changes the role ends all older sessions of that person, and so does an admin setting an account back to pending or rejected. Developers can only read and edit their own timesheets, signatures and vacation; this is checked in the API routes, not only in the UI.

**CSRF.** Every POST, PUT, PATCH and DELETE goes through `src/middleware.ts`, which lets it pass only when `Sec-Fetch-Site` or the `Origin` header shows that it came from the app's own pages. Requests without either header are refused. This comes on top of the `SameSite=Lax` cookie.

**Rate limiting.** Also in the middleware: 30 sign-in requests per minute per client IP, 20 PDF exports and 300 writes per minute per session. Above that the API answers 429 with `Retry-After`.

**Payroll API.** A separate bearer token (`PAYROLL_API_TOKEN`). The route reads no cookies at all. Tokens shorter than 32 characters disable the endpoint, and the comparison uses SHA-256 digests with `timingSafeEqual`.

**What is stored.** Name, e-mail, role and status of each account, the signature image, session tokens, daily hours with project and comment, vacation dates and notes, annual allowances, and audit log entries with the actor's name.

**Secrets.** Only through environment variables. `.env.example` contains placeholders, `.env*` is git-ignored, and the repo was scanned with gitleaks before publishing. In Azure, Blob Storage is reached with a managed identity instead of an account key.

**Other measures.** Signature uploads are recognised by their first bytes and must be PNG or JPEG; the MIME type and file name sent by the browser are ignored. Max 2 MB, served only through an auth-checked route. The Content Security Policy is built per request with a script nonce, so the browser runs no script the server did not render for that page. Other headers: `X-Frame-Options: DENY`, `nosniff` and HSTS.

**Limits.**
- The rate limit counters live in the memory of one server process. Several instances would each count on their own and would need a shared store such as Redis.
- Someone removed from the Entra admin group keeps admin rights in an already open session until it expires (at most 12 hours). Checking the group on every request would mean a Microsoft Graph call per request.
- Inline styles are still allowed, because React renders `style` attributes and a nonce cannot cover those. Scripts are nonce-only.
- Demo mode has no authentication by design. It only turns on with `DEMO_MODE=true`, without Entra ID config, outside production builds, and the demo server listens on 127.0.0.1 only.

## Run it locally

You need Node.js 22 and internet access (npm packages, the public holiday API, and Puppeteer downloads Chrome for the PDF export).

```bash
git clone <repo-url> logify
cd logify
npm install
npm run demo
```

Then open http://127.0.0.1:3000. `npm run demo` creates a SQLite database in `prisma/demo/`, seeds fictional sample data and starts the dev server in demo mode. On the login page you pick an account:

| Account | Role | What to try |
| --- | --- | --- |
| Erika Mustermann | admin | All timesheets, month lock, merge to PDF, team vacation |
| Max Mustermann | developer | A submitted sheet, a locked older sheet, planned vacation |
| Jane Doe | developer | An open sheet with two synced vacation days |
| John Doe | pending | The approval screen |

The clients (Acme Logistics AG, Globex Retail GmbH, Initech Insurance SE) and all people are made up. `npm run demo:reset` deletes the demo database.

Other commands: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`.

For a real setup, copy `.env.example` to `.env`, point `DATABASE_URL` at SQL Server, run `npm run setup` (migrations and seed), then `npm run dev`. Microsoft sign-in needs an Entra ID app registration with the redirect URI `/api/auth/microsoft/callback` and a `groups` claim; `scripts/create-entra-admin-groups.sh` sets up the admin group. The `Dockerfile` builds a standalone image that applies migrations on start.

## Status

This is a proof of concept based on an internal tool I built as a working student. For the public version I removed real clients, projects and people, the Azure infrastructure (private network, VPN, reverse proxy, deployment pipeline) and the internal documentation. I added the demo mode, the SQLite setup and the fictional seed data so it can run without any company account.

What I would do next: run integration tests against a real SQL Server container, and move the rate limit counters to a shared store if the app ever runs on more than one instance.

## License

This is a logical fork of an internal tool I built as a working student at Deep Network GmbH. The original code is MIT-licensed by Deep Network GmbH (see [LICENSE-DEEPNETWORK](LICENSE-DEEPNETWORK)). My changes and additions are MIT-licensed under my name (see [LICENSE](LICENSE)). Source files say which notice applies in their header.
