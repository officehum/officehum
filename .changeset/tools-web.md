---
"@officehum/tools-web": minor
---

`@officehum/tools-web` is the web research pack: two replay-safe tools, `web_search(query, count?)`
and `web_fetch(url_or_result_id, max_chars?)`. Search goes through a `SearchProvider`: Brave Search on
the business's own key (read from an environment variable when it searches, sent only in a header) or
a self-hosted SearXNG server, both plain HTTPS calls with an injectable `fetch`. `web_fetch` reads only
URLs a search in the conversation returned, URLs a person wrote, and allowed domains; fetches only
from public addresses, checked on every redirect and connected to as checked; respects robots.txt;
identifies itself honestly; and stops at 2 MB and 15 seconds, with 5 more to read the page. Pages come back as Markdown
(Readability and turndown over jsdom) framed as outside output, PDFs are saved for
`document_read`, and every search and fetch goes to the host's audit sink.
