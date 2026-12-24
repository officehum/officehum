---
"@officehum/sdk": minor
"@officehum/safety": patch
---

`insideApprovalFacts(sender, refusal, reader)` wraps an approval's facts reader so an outside sender's
gated call is refused before the record is read or a person is asked. Compliance and Safety's training
exception uses it.
