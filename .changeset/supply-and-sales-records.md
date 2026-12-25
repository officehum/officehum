---
"@officehum/purchasing": minor
"@officehum/inventory": minor
"@officehum/sales": minor
---

Purchasing, Inventory and Sales show their records only to the colleagues on a list, which
`officehum.json` declares and a business may change. Stock levels, locations and the supplier list are for
everyone in the office. Supplier prices and orders, stock losses and their value, and leads, quotes and
the discount ladder each start with a list; the owner is always shown them.

Any colleague may still order supplies, report a count or damaged stock, ask for a write-off and ask for
a quote. Someone off the list is answered with no price, value or discount. When the host gives a
`sender`, one nobody knows is refused; a role given no `sender` checks nobody.
