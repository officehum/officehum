---
"@officehum/sdk": minor
"@officehum/runner": minor
---

A role can say who may see each kind of record it holds. `officehum.json` gains `records`, and each
tool gains `shows`, `own` and `anyoneMayAsk`; `defineRole` takes the host's `sender` and the role's
`company` and enforces them, refusing a colleague who is not on the list or giving them the tool's
short answer. All of it is optional: a role that declares no `records` behaves as before.

`VerifiedSender` gains an optional `person`: who in the office the sender is, for a host that keeps
people records. `loadRole` refuses a role that declares `records` but does not check who is asking.
