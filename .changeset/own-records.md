---
"@officehum/sdk": minor
---

A tool declared with `own` can compare a record with who is asking: `mayShow(scope, record, whose)` for
someone on that record's list, the person it is about or their crew's lead, and `isTheirs(scope, whose)`
for a record no list opens. The scope says which of the tool's lists the person is on (`open`), and an
approval's facts reader is handed it too (`call.scope`), with `AskerMayKnowError` for a refusal its asker
may read.
