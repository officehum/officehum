---
"@officehum/memory": minor
---

A `business` record is pinned into every conversation's `memory` section only when a person stands
behind it: when `saveRecord` stores it active from a `person` source, or when `confirmRecord` confirms
it. A record from any other source (`external`, `conversation`, `document`) is saved with the same
status and still found by `memory_recall`, but is no longer pinned, so one conversation's incident or
an outside sender's claim does not reach every later conversation. In a bare harness the default
source is a person, so nothing changes there. `memory_save`'s description and the memory-hygiene skill
now say that what happened in one conversation, such as a refused request, belongs in the reply or the
ticket's result.
