---
"@officehum/operations": minor
---

A client writing from outside the office is no longer shown any crew's week. `list_crews` refuses, and
assigning a crew, asking for overtime or moving a job no longer says how full a crew's week is or when
it is away. A client's own job can still be assigned and moved, and the person who approves overtime
still sees the crew's week. `DeskRefusal` gains `crews_private`. Nothing changes for staff, a sender
the host does not know, or a role given no `sender`.
