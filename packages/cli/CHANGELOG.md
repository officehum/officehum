# @officehum/cli

## 0.1.0

### Minor Changes

- 54d6647: `--model local/<id>` runs and grades a role on a model served on your own machine behind an
  OpenAI-compatible chat-completions endpoint (llama.cpp's `llama-server`, vLLM, Ollama's
  `/v1`), with no hosted model key. `OFFICEHUM_LOCAL_BASE_URL` names the endpoint;
  `OFFICEHUM_LOCAL_API_KEY` (optional) and `OFFICEHUM_LOCAL_CONTEXT_WINDOW` (default 32768) are read
  when set. `run`, `eval`, `eval --judge` and `judge-check` accept it. See `docs/local-models.md`.
- 58d892d: `@officehum/cli` is the one-role command line: `run`, `eval`, `judge-check`, `verify-role` and
  `review`, built on `@officehum/runner`. It is also usable as a library: a host can extend it with its
  own commands through `runCli` and a `CliExtension`.
- f9e578d: `dataPackFor` takes a function that gives the files for one call (`FilesFor`), in place of one store for
  every call, so a host can decide per conversation which files the data tools may open.
- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 8a73768: `dataPackFor` takes the host's sender resolver: work that came from outside the office is given none of
  the office's files, so the data tools can load and save nothing for it. Nothing changes for staff, a
  sender the host does not know, or a call without a resolver.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- c26a97d: Role packages carry only the evals a bare harness runs; a host keeps any others. `officehum-role
  generate` no longer writes `evals/office.json` or `evals.office.json`, and `officehum-role` drops its
  `office-evals` command. The Role Factory exports its render helpers (`clamp`, `json`, `stubText`,
  `uniqueId`). `@officehum/cli`'s `EvalOffice` can add a host's suites for a role (`roleSuites`).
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
- 6d19e0b: `@officehum/tools-knowledge` is the company knowledge search pack: one replay-safe tool,
  `knowledge_search(query, department?, limit?)`, that finds passages in the business's own documents
  through a `KnowledgeSearch` the host supplies. The host decides who may see what, from the call's
  conversation; the pack checks the arguments (every problem with its path), fences each passage as a
  company document with its citation (`handbook.pdf, p. 4`) and link, marks passages from outside
  files, and says plainly when nothing was found. It ships `fakeKnowledgeSearch` for tests.
  `officehum eval --pack knowledge` gives a role the pack, its tool stubbed.

### Patch Changes

- f9e578d: `officehum --version` prints the installed package's version, and the package declares
  `@officehum/tools-web`, which it needs to start.
- e3a133b: Completion evidence can name when the board opened the ticket: `{ticket.createdAt}`, an ISO-8601
  time, beside `{ticket.id}` and `{ticket.data.<path>}`. A check can then ask for work done after the
  ticket, where an older record of the same kind would already match. The manifest validator admits it
  and still refuses any other placeholder with its path; `resolveEvidenceArgs` fills it from the
  ticket's `createdAt`. In a scripted eval, `scriptedProvider`'s new `ticketCreatedAt` option fills
  `{ticket.createdAt}` in a script's tool calls as `ticketId` fills `{ticket.id}`, and `officehum eval`
  passes the trial's ticket's creation time through.
- 5aeb389: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.6.1; hook results use Pi Durable's tagged forms
  (`beforeCompact` in the SDK's id-preserving compaction, `onYield` in the Purchasing and Inventory
  reply checks). Package READMEs name 1.6.1. No change to what the packages do.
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
- Updated dependencies [c26a97d]
- Updated dependencies [f9e578d]
- Updated dependencies [295770d]
- Updated dependencies [6d19e0b]
- Updated dependencies [d5a7cdf]
- Updated dependencies [8a73768]
  - @officehum/sdk@0.1.0
  - @officehum/runner@0.1.0
  - @officehum/provider-paper@0.1.0
  - @officehum/tools-data@0.1.0
  - @officehum/tools-knowledge@0.1.0
  - @officehum/tools-paper-office@0.1.0
  - @officehum/tools-web@0.1.0
