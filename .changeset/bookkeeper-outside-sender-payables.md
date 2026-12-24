---
"@officehum/bookkeeper": patch
---

The Bookkeeper no longer reads supplier bills or the bank reconciliation for a sender the host says
wrote from outside the office. `list_vendor_bills` and `reconcile_summary` are now refused by the hook
that already refused the customer and invoice lookups. Staff, a sender the host does not know, and a
role given no `sender` are answered as before.
