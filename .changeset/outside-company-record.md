---
"@officehum/sdk": minor
"@officehum/inventory": minor
"@officehum/it-helpdesk": minor
"@officehum/operations": minor
"@officehum/purchasing": minor
"@officehum/sales": minor
---

`read_company` no longer tells an outside sender what is for the office only. Purchasing's suppliers
and spending limit, Inventory's stock locations and crews, Operations' crews and their weekly hours,
and the IT Help Desk's access groups are refused; and Sales gives the policies without the
discount ladder or the usual credit. A person's email or phone on the record stays open: it is the
contact the owner gave for customers to reach them. Nothing changes for staff, a sender the
host does not know, or a role given no `sender`.

`readCompanyTool` takes `sender` and `outside`, what an outside sender reads in a section's place, and
`officeOnlySection` is the refusal for a section that is not for them.
