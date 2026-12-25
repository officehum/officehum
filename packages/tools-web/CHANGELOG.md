# @officehum/tools-web

## 0.1.0

### Minor Changes

- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- 295770d: A tool pack may bring hooks its tools rely on: `ToolPack` gains an optional `hooks`, and
  `defineRole` registers a given pack's hooks, after the role's own, when the role offers at least one
  of that pack's tools. Existing packs and roles are unchanged.
  
  The web research pack uses it: `defineRole({ packs: [web] })` is the whole step, and passing
  `hooks: web.hooks` as well still works. `webPack` takes `personMessage(entry, call)`, which says
  which user-role transcript entries a person wrote; only URLs in those count for `web_fetch`. The
  default accepts `pi.user` entries only, so a hand-off, a ticket's answer or a summary a host tagged
  with its own kind never counts.
  
  `officehum eval --pack web` gives a role the web pack's tools, stubbed like every pack's, over a
  fake search engine and a transport that answers nothing.
- d5a7cdf: `@officehum/tools-web` is the web research pack: two replay-safe tools, `web_search(query, count?)`
  and `web_fetch(url_or_result_id, max_chars?)`. Search goes through a `SearchProvider`: Brave Search on
  the business's own key (read from an environment variable when it searches, sent only in a header) or
  a self-hosted SearXNG server, both plain HTTPS calls with an injectable `fetch`. `web_fetch` reads only
  URLs a search in the conversation returned, URLs a person wrote, and allowed domains; fetches only
  from public addresses, checked on every redirect and connected to as checked; respects robots.txt;
  identifies itself honestly; and stops at 2 MB and 15 seconds, with 5 more to read the page. Pages come back as Markdown
  (Readability and turndown over jsdom) framed as outside output, PDFs are saved for
  `document_read`, and every search and fetch goes to the host's audit sink.

### Patch Changes

- Updated dependencies [f9e578d]
- Updated dependencies [f9e578d]
- Updated dependencies [2a9447b]
- Updated dependencies [e3a133b]
- Updated dependencies [b57e545]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [f9e578d]
- Updated dependencies [5aeb389]
- Updated dependencies [50a703a]
- Updated dependencies [2910830]
- Updated dependencies [f9e578d]
- Updated dependencies [f9e578d]
- Updated dependencies [c26a97d]
- Updated dependencies [f9e578d]
- Updated dependencies [295770d]
- Updated dependencies [8a73768]
  - @officehum/sdk@0.1.0
