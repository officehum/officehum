# @officehum/memory

## 0.1.0

### Minor Changes

- 236bc55: A `business` record is pinned into every conversation's `memory` section only when a person stands
  behind it: when `saveRecord` stores it active from a `person` source, or when `confirmRecord` confirms
  it. A record from any other source (`external`, `conversation`, `document`) is saved with the same
  status and still found by `memory_recall`, but is no longer pinned, so one conversation's incident or
  an outside sender's claim does not reach every later conversation. In a bare harness the default
  source is a person, so nothing changes there. `memory_save`'s description and the memory-hygiene skill
  now say that what happened in one conversation, such as a refused request, belongs in the reply or the
  ticket's result.
- b57e545: First public release: every Office Hum package starts at 0.1.0.
- f9e578d: A host can keep single records to some conversations: `MemoryView` gains `sees` and `volunteers`, and
  `MemoryOptions` gains `onRecalled`, called with what `memory_recall` found before the agent is given it.
  All are optional, and nothing changes without them.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.

### Patch Changes

- f16a7b3: `memory_save`'s subject description and the memory-hygiene skill now say that a fact about a customer
  or vendor goes under their own subject, never a topic, and to look their id up first. An agent told a
  customer's fact without the id sometimes filed it under a made-up topic, where nobody working for
  that customer would find it.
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
- Updated dependencies [f9e578d]
- Updated dependencies [295770d]
- Updated dependencies [8a73768]
  - @officehum/sdk@0.1.0
