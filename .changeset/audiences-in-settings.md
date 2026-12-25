---
"@officehum/sdk": minor
---

A business can change who may see each kind of record a role holds: an overlay's `settings.json` takes
`audiences`, a list per record that replaces the role's own. An `own` record's list cannot be changed.
`ResolvedRole.records` holds the lists in effect, which `defineRole` reads at each call, so a reload
applies them. `guardChanges` and `loweredGuards` report a list that lets in more people than the role
ships as a lowered guardrail, of the new kind `audience`, and take an optional `personName` so their
sentences can name people.
