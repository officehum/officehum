---
"@officehum/finance-analyst": patch
---

The Finance Analyst no longer reads the company's figures for a sender the host says wrote from outside
the office. A new hook refuses the period list, budget against actual, margins, receivables, the cash
forecast, saving a report draft and the budget section of the company record, and names the person who
decides what financial information leaves the company. Staff, a sender the host does not know, and a
role given no `sender` are answered as before.
