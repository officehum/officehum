---
"@officehum/sdk": minor
"@officehum/tools-web": minor
"@officehum/cli": minor
---

A tool pack may bring hooks its tools rely on: `ToolPack` gains an optional `hooks`, and
`defineRole` registers a given pack's hooks, after the role's own, when the role offers at least one
of that pack's tools. Existing packs and roles are unchanged.

The web research pack uses it: `defineRole({ packs: [web] })` is the whole step, and passing
`hooks: web.hooks` as well still works. `webPack` takes `personMessage(entry, call)`, which says
which user-role transcript entries a person wrote; only URLs in those count for `web_fetch`. The
default accepts `pi.user` entries only, so a hand-off, a ticket's answer or a summary a host tagged
with its own kind never counts.

`officehum eval --pack web` gives a role the web pack's tools, stubbed like every pack's, over a
fake search engine and a transport that answers nothing.
