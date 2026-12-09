# Design decisions

## Admin rights come from Entra ID, not from the database

The role is re-read from one Entra ID security group on every sign-in and
cannot be edited in the app. An unset `AZURE_AD_ADMIN_GROUP_ID` means nobody
is an admin, so a half-configured deployment locks admin rights away instead
of handing them out. The seed creates no production accounts, so there is no
default credential to forget about. Demo accounts exist only in demo mode.

## Names are confirmed, not assumed

`firstName` / `lastName` come from the `given_name` / `family_name` claims,
falling back to splitting the email local part on its first dot. Both are
guesses, and the name is printed on every timesheet PDF, so the account starts
with `nameConfirmed = false` and the owner confirms the spelling once on
`/welcome` — after approval, before anything else. After that it is admin-only,
because the name goes on a signed document.

Configure `email` as an optional claim on the ID token in the app registration.
Without it the callback falls back to `preferred_username` (the UPN), which can
differ from the mail address and would create a second account for the same
person.

## Projects are rows, not text

Projects are **soft-deleted**: Delete sets `deletedAt` (and `active = false`),
which removes them from the list and the autocomplete but keeps the row, so old
timesheets still show the name. Because of that, `name` is unique only among
live rows — a filtered index (`ProjectOption_name_active_key ... WHERE deletedAt
IS NULL`) that Prisma cannot express, so the model carries no `@unique` and
lookups by name use `findFirst`, never `findUnique`. Deactivate/Reactivate
(`active`) is a separate, milder state.

**BA numbers are optional and deliberately not unique.** Two projects may share
one (in the demo seed, `BA-1003` covers two projects) and a project may have
none. No format is validated.

## Breakdown percentages exclude unassigned hours

Percentages are whole percents of the hours that **carry a project**, not of the
timesheet total, so the visible rows add up to 100%: unassigned hours are not
worked-on-a-project time.

Rows appear only for projects that actually have hours — no zero-hour padding,
no "Unassigned" row. A table that would come out empty is left out entirely, and
so is the BA table when no project *with* a BA number has hours: a table whose
only row is "No BA number" says nothing.

The breakdown toggle requires the project column; disabling the column
force-disables it, in the client UI and on the server.

## Every timesheet carries a client

There is no untagged variant. The picker offers every active client to every
approved account — there is no per-user assignment to gate it, and admins are
not a special case. The client dropdown appears only when there is a
real choice; with one available client the dialog shows it as a line of text.

## Submission requires a signature

HTTP 409 with a link to the profile otherwise, since the signed PDF is the
entire point of submission. Editing after submission stays possible per spec and
never resets consent. An admin submitting their own sheet sends no notification
email — it would go to themselves. A failed email never fails the submission.

## The payroll export has its own auth path

`GET /api/payroll/monthly-hours` authenticates with a bearer token
(`PAYROLL_API_TOKEN`) instead of the session cookie every other route uses. The
caller is another application, and Microsoft SSO is an interactive browser
redirect — there is no browser to redirect.

The two paths stay separate rather than the route accepting either one:

- The route reads **no cookie at all**, so a signed-in admin's browser cannot be
  induced by another site into fetching everyone's hours. There is no ambient
  credential to ride, which is also why it needs no CSRF defence.
- An unset token, or one under 32 characters, makes the endpoint answer **503
  rather than opening it**. A half-configured deployment fails closed.
- The token is compared as a SHA-256 digest through `timingSafeEqual`, which
  needs equal-length inputs — hashing first gives that for free.

It is a **single env-var token rather than a table of revocable ones**. The
runtime image ships neither the dev dependencies nor a CLI, and the production
database is only reachable from a private network, so there would be no way
to mint the first token in production without adding an admin screen for it. The
env var instead rides the same path as every other secret, and rotating it is
the same operation as rotating `RESEND_API_KEY`. Revoking means clearing the
variable and restarting, which is adequate for one consumer; a second consumer
needing independent revocation is the signal to move to a table.

## Holidays are cached, with a stale fallback

Nager.Date (`/publicholidays/{year}/DE`, filtered to `DE-BY` plus nationwide),
cached per year in the database for 30 days, falling back to the stale cache if
the API is down. Holiday defaults are applied at timesheet creation; the
non-zero-hours warning dialog fires on commit (blur or Enter) and unconfirmed
holiday hours are never auto-saved.

