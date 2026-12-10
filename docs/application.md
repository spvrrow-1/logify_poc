# The application

## Signing in

There is no password and no registration form. "Sign in with Microsoft" is the
only way in. The ID token from Microsoft is checked against the tenant's
signing keys (JWKS) before anything else happens. The session that results is a
random token in an httpOnly cookie, backed by a `Session` row and valid for 12
hours. When a sign-in changes someone's role, their older sessions are deleted.

The callback matches on the email in the token and creates the account if it
does not exist. That means signing in successfully and having access are two
different things:

| State | What the person sees |
| --- | --- |
| `pending` | `/pending` — an explanation that an admin has to approve them |
| `approved`, `nameConfirmed = false` | `/welcome` — confirm the spelling of your name once |
| `approved`, name confirmed | The app |
| `rejected` | `/pending` — no access. `rejected` doubles as "deactivated" |

Admin rights are not granted in the app. They mirror membership of one Entra
ID security group (`AZURE_AD_ADMIN_GROUP_ID`), read from the `groups` claim on
every sign-in. A member of that group skips the approval queue; everyone else
lands as a pending developer. If the variable is unset, nobody is an admin
(fail closed). In demo mode (see the README) the seeded accounts already carry
their roles.

`firstName` and `lastName` come from the `given_name` / `family_name` claims,
falling back to the email (`max.mustermann@` → Max / Mustermann).
This is a guess, so the account starts with `nameConfirmed = false` and it needs to be
confirmed by the user. After that only an admin can change it.

`REQUIRE_ADMIN_APPROVAL=false` turns the approval queue off; new accounts are
created `approved` and can work immediately.

## Roles

| Role | Can |
| --- | --- |
| developer | My hours, own Timeoff, Settings |
| admin | All timesheets, approvals, merge, people, clients, projects; own hours and Timeoff; team vacation and annual allowances |

The role cannot be changed through the API (`PATCH /api/admin/users/[id]`
answers 409 for `role`). The last approved admin cannot be deactivated.
Role and status are read from the database on every request, so a status
change by an admin applies immediately; setting someone to `pending` or
`rejected` also ends their sessions.

## Tabs

`AppShell.tsx` uses `PortalShell.tsx` for the shared navigation. The top-left
burger opens Logify and Timeoff, with Settings and Logout at the bottom. Each
workspace keeps its own role-dependent tabs. See [timeoff.md](timeoff.md).

### Developer

| Tab | Route | What it is |
| --- | --- | --- |
| My hours | `/timesheets` | Cards for every timesheet the person owns, newest first. Each shows month, client, total hours, submitted state, and whether it is Editable, Closed or Locked. The **New timesheet** button lives here |
| My time off | `/timeoff` | Record paid/unpaid vacation and view annual balance |
| Settings (sidebar) | `/settings` | Automatic sync, account details and signature upload; `/profile` remains available for existing links |

### Admin

| Tab | Route | What it is |
| --- | --- | --- |
| Timesheets | `/admin/timesheets` | Every timesheet, filterable by person, client, month, year and status, grouped by month so a whole month can be locked in one action |
| Merge | `/admin/merge` | Pick timesheets in order, get one PDF |
| People | `/admin/users` | All accounts: role, status, signature. Row actions live in the ⋮ menu |
| Clients | `/admin/clients` | The companies developers are billed out to |
| Projects | `/admin/projects` | Project options and their BA numbers |
| My hours | `/timesheets` | The admin's own timesheets, same page as a developer's |
| My time off | `/timeoff` | The admin's own vacation |
| Team overview | `/timeoff/team` | Employee vacation and individual annual paid allowances |

The existing `/admin/approvals` page remains available by direct link when
account approval is enabled; it is not a workspace tab.

## Clients

A client is a company a developer is billed out to. Clients are created and
renamed under Admin → Clients, and can be deactivated (which hides them from new
timesheets without touching old ones).

**Every timesheet carries a client.** There is no untagged variant. The
consequences are worth stating plainly:

- The New timesheet dialog offers **every active client** to every approved
  account, developer and admin alike. Nobody is tied to a client.
- The API refuses a missing or inactive client, so this is not just a UI rule.
- A client that has timesheets can no longer be deleted at all. The foreign key
  is `NO ACTION`, which is the only option a `NOT NULL` column allows.

## Projects

A project is a row in `ProjectOption`, not free text on a day. `DayEntry` holds
a foreign key to it. 

- **BA numbers are optional and deliberately not unique.** Two projects may
  share one; a project may have none. No format is validated.
- **Projects are soft-deleted.** Delete sets `deletedAt` (and `active = false`),
  which removes the project from the list and the autocomplete but keeps the row
  — so timesheets referencing it still print its name. Deactivate/Reactivate
  (`active`) is a separate, milder thing.

The project cell in the editor is a free-text autocomplete. Typing a name that
is not on the list offers "Add as a new project", which creates the row (with no
BA number) and links the day to it. Text that never resolves to a project is put
back on blur — nothing is saved half-matched.

## The timesheet lifecycle

### Active month

`getActiveMonth()` always returns the **last finished calendar month**. In
August the active month is July, all month long, because timesheets are filled
in retrospectively. It drives the dashboard label and the merged-PDF filename.

A new timesheet may be started for one of two months, offered by
`getSelectableMonths()`: the last finished month (the default, listed first) and
the running one. `POST /api/timesheets` takes `month` and `year` and falls back
to the default rather than trusting anything else, so a month outside those two
cannot be created through the API either.

### Creating one

The New timesheet dialog asks for a client, a month, three optional columns
(project, comment, project breakdown) and an optional default project. On
creation every day of the month gets a `DayEntry`: working days at 8 hours,
weekends and public holidays at 0, holidays flagged as such. A default project
pre-fills every working day, because most people spend the month on one project
and would otherwise type it 22 times.

Holidays come from Nager.Date (`/publicholidays/{year}/DE`, filtered to `DE-BY`
plus nationwide), cached per year in the database for 30 days with a stale-cache
fallback if the API is unreachable.

### Editing it

The grid is built for filling a whole month quickly rather than a row at a time:

- **Selection.** Click a date cell to select the day, shift-click to extend,
  then apply a project, category or hours to the whole selection.
- **Copy projects from the previous month.** Mapped by *calendar row + weekday*
  (`weekSlotKey`), not by day-of-month, because work patterns repeat weekly —
  the 2nd Tuesday of July belongs on the 2nd Tuesday of August.
- **Ctrl/Cmd+D** copies the cell above.
- **Pasting a column of numbers** into an hours cell fills downwards.
- **Keyboard.** ↑/↓ move between *working* days, skipping weekends and holidays;
  Enter moves down; Tab across.

Every bulk operation goes through `PATCH /api/timesheets/[id]/entries/bulk` —
one request and one undo instead of 31 — and leaves an Undo toast, because a
bulk apply can overwrite a month of work in one click.

Categories are `none`, `holiday`, `timeoff`, `unpaid_timeoff`, `other`, printed in German on the
PDF (Feiertag / Urlaub / Sonstiges).

### Two locks, different owners

| Lock | Set by | Effect |
| --- | --- | --- |
| Editable-month window | Automatic | A developer's sheet stays editable while fewer than **2** later months of theirs exist. With August open, July stays editable; July closes when September appears. Admins are unaffected |
| Admin lock (`lockedAt`) | An admin, per sheet or per month | Nobody edits it — admins included. The only way back in is Unlock |

Sheets of the same month share a slot, since the window counts distinct months
rather than timesheets. **Submission never locks anything** — corrections stay
possible by design.

In `PATCH /api/timesheets/[id]`, the lock branch runs *before* the edit guard. A
locked sheet fails that guard, so unlocking would otherwise be impossible.

The card labels distinguish the two: `Locked` means an admin lock, `Closed`
means the month has simply moved out of the editable window.

### Submitting it

Submission sets `consentChecked` and `consentCheckedAt`. It **requires an
uploaded signature** (HTTP 409 with a link to the profile otherwise), since the
signed PDF is the entire point. A developer's submission emails
`ADMIN_NOTIFICATION_EMAIL` through Resend; an admin submitting their own sheet
sends nothing, as it would go to themselves. A failed email never fails the
submission.

### The breakdown tables

An optional third toggle, available only when the project column is on
(disabling the project column force-disables it, in the UI and on the server).
It produces two tables, computed by `src/lib/breakdown.ts` and shared by the
screen and the PDF:

- **Projects** — one row per project that actually has hours. No zero-hour
  padding rows, no "Unassigned" row.
- **BA numbers** — the same shape, with projects sharing a BA number collapsed
  into one row and everything without one collapsed into a single trailing "No
  BA number" row.

Percentages are whole percents **of the hours that carry a project**, not of the
timesheet total, so the visible rows add up to 100%: unassigned hours are not
worked-on-a-project time. A table that would come out empty is left out
entirely, and so is the BA table when no project *with* a BA number has hours —
a table whose only row is "no BA number" says nothing.

On screen the two tables sit in a column right of the entry grid (dropping below
it under `lg`). In the PDF they sit side by side under SUMME, which is what
keeps a 31-day month with both tables on one A4 page.

## Signatures

In a cloud deployment, signature images live in the Azure Blob Storage container
`signatures`. The app authenticates with a managed identity via
`DefaultAzureCredential`, which only needs Storage Blob Data Contributor scoped
to that container.

They are served through an auth-checked API route (`/api/signatures/[userId]`),
never as public static files. A signature that disappears from storage — deleted
outside the app — is detected on the next read and the database record is
cleared, so the UI shows it as missing rather than erroring forever.

For local development, with neither `AZURE_STORAGE_ACCOUNT_URL` nor
`AZURE_STORAGE_CONNECTION_STRING` set, signatures fall back to a local
`storage/` directory and a warning is logged. Stored paths keep the
`signatures/<file>` shape either way, so existing rows work with both backends.

## The payroll export

One read-only endpoint exists for another application to pull a month of hours:

```
GET /api/payroll/monthly-hours?month=8&year=2026
Authorization: Bearer <PAYROLL_API_TOKEN>
```

Both parameters are optional and default to the **active month** — the last
finished one, which is the month payroll is about to pay out.

It is the only route in the app that does not use the session cookie. It
authenticates with a bearer token from `PAYROLL_API_TOKEN` and reads no cookie
at all; see [design-decisions.md](design-decisions.md#the-payroll-export-has-its-own-auth-path).

The response starts from **every approved account**, not from the timesheets, so
somebody who filled in nothing appears with `state: "missing"` rather than being
absent. Each person carries a total, the hours split by category (`worked`,
`holiday`, `timeOff`, `other` — payroll treats those as different lines), and
one entry per timesheet with its client and submitted state. Admins are included
like anyone else; filter on `role` if payroll only wants developers.

## Data model

Prisma schema, `prisma/schema.prisma`. The core models (the Timeoff models are
described in [timeoff.md](timeoff.md), `AuditLog` is append-only):

```
User ──< Session
  └──< Timesheet >── Client
         └──< DayEntry >── ProjectOption

HolidayCache   (standalone, keyed by year)
```

| Model | Notes |
| --- | --- |
| `User` | `role` (admin/developer), `status` (pending/approved/rejected), `nameConfirmed`, `signatureImagePath` |
| `Session` | 64-hex token as primary key, 12-hour expiry, cascades with the user |
| `Client` | Unique name, `active` flag |
| `Timesheet` | Unique per (user, client, year, month). Carries the three column toggles, consent, and the admin lock |
| `DayEntry` | Unique per (timesheet, date). Date is an ISO string, not a `DateTime` |
| `ProjectOption` | Name, optional `baNumber`, `active`, `deletedAt` |
| `HolidayCache` | One JSON blob per year, `NVARCHAR(Max)` |

The production schema targets SQL Server. Every column in a key or unique
constraint carries an explicit `@db.NVarChar(n)`, because a bare `String` maps
to `NVARCHAR(1000)` and exceeds the index key limit. The local demo uses a
SQLite copy of the same schema, generated by `scripts/demo-schema.mjs`.

