---
"@officehum/safety": minor
"@officehum/operations": minor
"@officehum/quality": minor
---

Safety, Operations and Quality show their records only to the colleagues on a list, which
`officehum.json` declares and a business may change. Scheduled jobs are for everyone in the office.
Training records, incidents, crews' weeks, and inspections and fault reports each start with a list; the
owner is always shown them. A worker is shown their own training, and a crew's lead that crew's training
and week.

Any colleague may still log an incident, ask for the regulator report it needs, report bad work, put a
crew on a job or move one. Someone off the list is answered without the private part. When the host gives
a `sender`, one nobody knows is refused; a role given no `sender` checks nobody.

A host with its own desk: a worker's training now carries `personId` and `leadPersonId`, and a crew's week
carries `leadPersonId`.
