---
"@officehum/sdk": patch
"@officehum/role-factory": patch
---

A role running on an Ultramarine model now gets a short `writing` prompt section: answer first, keep
to what was asked without dropping required facts, plain sentences, and stop once the work is done.
Other models see no change, and a role's own instructions win over it.

The default prompt budget rises by 500 tokens to make room for it: 4,500, or 3,500 for a role the
generator builds to answer customers in real time.
