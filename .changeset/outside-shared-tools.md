---
"@officehum/cli": minor
---

`dataPackFor` takes the host's sender resolver: work that came from outside the office is given none of
the office's files, so the data tools can load and save nothing for it. Nothing changes for staff, a
sender the host does not know, or a call without a resolver.
