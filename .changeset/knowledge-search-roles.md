---
"@officehum/office-manager": minor
"@officehum/people-ops": minor
"@officehum/it-helpdesk": minor
"@officehum/operations": minor
"@officehum/safety": minor
"@officehum/quality": minor
---

The Office Manager, People Ops, IT Help Desk, Operations, Safety and Quality roles declare the
knowledge pack's `knowledge_search` tool (`"pack": "knowledge"`) and take `packs` on their factory
options. Given the pack, a question about the company's own policies, procedures or documents is
searched first and answered with each passage's citation; when the search finds nothing the role says
the documents do not cover it and does not guess. Without the pack each role offers no such tool and
runs as before. Each ships `evals/knowledge.json`, which runs only with `--pack knowledge`.
