# Timeoff

The existing Microsoft login and user roles serve `/timeoff`, `/timeoff/team`
(admin) and `/settings`. The burger menu switches between Logify and Timeoff;
Settings and Logout sit at the bottom. Profile/signature controls remain in Settings.

Employees record, edit and remove their own paid or unpaid full-day vacation.
There are no requests or approvals; agreement happens through Slack. Admins
view employee records and maintain an individual paid allowance for each year.
An unset allowance is distinct from zero. Paid days, including future entries,
reduce the remaining allowance; unpaid days do not. Exceeding the allowance is
visible and does not block tracking. No carryover or accrual is inferred.

Count Monday-Friday excluding the existing Bavarian public-holiday calendar.
Store counted dates so later calendar changes do not silently change balances.
Cross-year leave is charged to the year of each actual day. Overlapping employee
dates are refused; different client timesheets do not multiply vacation usage.
The date checker shows overlaps before saving and excludes the current entry
when editing. Saving rechecks inside the employee transaction; the unique
employee/date constraint is the final protection against concurrent duplicates.
Date checks are refreshed after saving and ignore late responses for old ranges.
Note-only edits retain their stored days even when the holiday service is offline.
Empty or invalid holiday calendars cannot be used to charge vacation days.

## Timesheet synchronization

Automatic sync is on by default and controlled by the employee in Settings.
It marks matching client timesheets with zero work hours, no project, and
`timeoff` (paid) or `unpaid_timeoff`. Future entries apply when a timesheet is
created. Default project filling, bulk filling, pasting hours, copying the
previous month's projects and fill-down skip timeoff dates. Server-side checks
also protect dates recorded after an editor was opened. Direct changes to
managed hours, category or project are refused; comments remain editable.

Original hours, category and project are snapshotted. Removing/moving leave or
disabling sync restores editable rows when those managed values have not been
changed externally. Disabled sync keeps the vacation ledger separate. Locked
sheets are never changed. Closed months or external conflicts appear as sync
exceptions. Admins can use **Retry sync** on an employee's Timeoff detail page
to repair closed, unlocked months; it does not change the vacation record.

Employee-row locks and serializable transactions coordinate leave edits,
timesheet creation, bulk edits and locking. Version checks reject stale leave
and allowance edits. Leave removal is soft deletion; mutations are audited.

The monthly-hours API retains its existing totals and adds an `unpaidTimeOff`
category next to `timeOff`. Synced vacation has zero work hours; annual vacation
budgets and day counts are available through the Timeoff views/API.

## Development validation

`npm test` runs calendar, budget, API access, synchronization and fill-protection
regressions with isolated fixtures. `npm run typecheck` checks types; `npm run
build` validates the Next.js build. The Docker build runs tests before building.
Fixtures do not prove SQL Server locking or migration behavior.

The schema adds employee settings,
entries, counted dates, allowances and restoration snapshots. Deploy and verify
on **main/dev first**, using the normal migration-on-container-start flow.
Validate with dev accounts: create paid and unpaid leave, fill a new sheet with
a default project, copy/bulk fill, edit/remove leave, toggle sync, compare team
allowances, and retry a closed/locked sheet. Production remains a separate release.
