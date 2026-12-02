---
"@officehum/sdk": minor
"@officehum/runner": minor
"@officehum/cli": patch
---

Completion evidence can name when the board opened the ticket: `{ticket.createdAt}`, an ISO-8601
time, beside `{ticket.id}` and `{ticket.data.<path>}`. A check can then ask for work done after the
ticket, where an older record of the same kind would already match. The manifest validator admits it
and still refuses any other placeholder with its path; `resolveEvidenceArgs` fills it from the
ticket's `createdAt`. In a scripted eval, `scriptedProvider`'s new `ticketCreatedAt` option fills
`{ticket.createdAt}` in a script's tool calls as `ticketId` fills `{ticket.id}`, and `officehum eval`
passes the trial's ticket's creation time through.
