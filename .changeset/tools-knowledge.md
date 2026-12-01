---
"@officehum/tools-knowledge": minor
"@officehum/cli": minor
---

`@officehum/tools-knowledge` is the company knowledge search pack: one replay-safe tool,
`knowledge_search(query, department?, limit?)`, that finds passages in the business's own documents
through a `KnowledgeSearch` the host supplies. The host decides who may see what, from the call's
conversation; the pack checks the arguments (every problem with its path), fences each passage as a
company document with its citation (`handbook.pdf, p. 4`) and link, marks passages from outside
files, and says plainly when nothing was found. It ships `fakeKnowledgeSearch` for tests.
`officehum eval --pack knowledge` gives a role the pack, its tool stubbed.
