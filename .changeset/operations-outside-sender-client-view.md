---
"@officehum/operations": minor
---

Operations takes a `sender`, and a client writing from outside the office reaches only the jobs that
carry their own address, to read or to change. A job gains an optional `contactEmail`; a desk that
leaves it out shows an outside sender no job. Staff, a sender the host does not know, and a role given
no `sender` reach the whole schedule as before.
