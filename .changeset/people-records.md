---
"@officehum/payroll": minor
"@officehum/people-ops": minor
"@officehum/it-helpdesk": minor
---

Payroll, People Ops and the IT Help Desk show each colleague their own records, and everyone's only to
the people on a list, which `officehum.json` declares and a business may change. Pay and benefits are a
person's own, and no list opens them. A crew's lead sees that crew's timesheets and days off.

A sender from outside the office is shown nothing, an employee writing from their own address included.
A crew member can still ask for time off from the address on their staff record.

The roles make these checks, not the connected system, so a desk you bind now says whose each record is
and no longer decides who may ask. Payroll's and People Ops' desks look an employee up by name
(`findEmployee`), People Ops' by address too (`findSender`), and the IT desk a person (`findPerson`).
Records carry the office's own person ids, and a crew's `leadPersonId`.

With no `sender` given to the role, nothing is shown to anyone, as before.
