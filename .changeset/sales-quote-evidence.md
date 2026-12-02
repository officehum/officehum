---
"@officehum/sales": minor
---

`get_quote` also lists one client's quotes, by lead id or company name, newest first, and with
`createdSince` only those saved at or after a time, reporting `found`. Every quote now carries
`createdAt`, the instant the desk saved it, and `SalesDesk` gains `listQuotes`, which a host's own
desk implements. A `quote.request` ticket names the client in its payload (`{ "client": "Acme
Dental" }`) and declares `get_quote` for that client since the ticket was opened as completion
evidence, ahead of the person's confirmation: an older quote for the same client does not count. The
demonstration desk dates a quote's days by the demonstration date but stamps `createdAt` with the
real time unless a clock is passed.
