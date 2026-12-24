---
"@officehum/sdk": minor
"@officehum/bookkeeper": minor
"@officehum/finance-analyst": minor
"@officehum/frontdesk": minor
"@officehum/operations": minor
"@officehum/payroll": minor
"@officehum/people-ops": minor
"@officehum/safety": minor
"@officehum/sales": minor
"@officehum/support": minor
---

An outside sender's action no longer says what the records hold, and nobody is asked to approve one
that would. Sending an invoice or a reminder, recording or paying a supplier bill, releasing a report,
revising a budget, a decision about a logged incident, moving a candidate and nudging for open
timesheets are refused for them. A client's own lead comes without the office's notes, and a quote no
person has approved without its price. Another customer's contact, booking or invoice is refused like
one that does not exist. Nothing changes for staff, or for a role given no `sender`, with one
exception: Payroll and People Ops now also refuse these calls when nobody verified who is asking, as
their other tools already did.

`defineRole` takes `guards`: hooks that run before the approval gate. `PayrollDesk.flagTimesheet` and
`requestTimesheetApproval` take `from`, the verified sender.
