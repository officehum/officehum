---
"@officehum/bookkeeper": minor
"@officehum/finance-analyst": minor
---

The Bookkeeper and the Finance Analyst show their records only to the colleagues on a list, which
`officehum.json` declares and a business may change. The Bookkeeper's are customer invoices, supplier
bills, and bank balances and payments; the Finance Analyst's is the company's results, margins, cash and
budget. When the host gives a `sender`, a colleague off the list and a sender nobody knows are refused
and told who can help; the owner is always shown them, and a role given no `sender` checks nobody.

Any colleague may still explain a variance or ask for a budget revision, and is answered without a
figure. `read_company` has a new `budget_lines` section for them: each line's id, name and kind, with no
amount.
