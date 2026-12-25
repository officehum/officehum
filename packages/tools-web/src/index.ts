/**
 * @officehum/tools-web — the portable web research pack.
 *
 * Two tools: `web_search`, through a `SearchProvider` (Brave on the business's own key, or a
 * self-hosted SearXNG), and `web_fetch`, which reads a public page safely: only URLs a search
 * returned, a person sent, or the office allows; only public addresses, checked on every redirect;
 * robots.txt respected; size and time limited; everything framed as outside content and audited. It
 * depends on Pi Durable, pi-ai and pi-schema (peers), the SDK and three parsing libraries, never on a
 * host, so the same pack runs in a bare Pi Durable harness. See README.md.
 */

export { isPublicAddress } from "./address.js";
export {
  BRAVE_ENDPOINT,
  BRAVE_KEY_VARIABLE,
  type BraveSearchOptions,
  braveResults,
  braveSearch,
} from "./brave.js";
export {
  DEFAULT_COUNT,
  DEFAULT_MAX_CHARS,
  MAX_MAX_CHARS,
  MAX_QUERY_LENGTH,
  MIN_MAX_CHARS,
  renderResults,
  WEB_PACK_ID,
  type WebAuditEntry,
  type WebFilesLookup,
  type WebPack,
  type WebPackOptions,
  webPack,
} from "./pack.js";
export {
  type FakeSearch,
  type Fetch,
  type Freshness,
  fakeSearch,
  MAX_COUNT,
  SearchError,
  type SearchOptions,
  type SearchProvider,
  type SearchResult,
} from "./provider.js";
export { htmlToMarkdown, PageUnreadable, type ReadPage } from "./reader.js";
export { robotsAllows } from "./robots.js";
export {
  checkUrl,
  type FetchedPage,
  type FetchRefusalCode,
  FetchRefused,
  MAX_BYTES,
  MAX_REDIRECTS,
  type Resolve,
  ROBOTS_TOKEN,
  type SafeFetchOptions,
  safeFetch,
  TIMEOUT_MS,
  type Transport,
  type TransportRequest,
  type TransportResponse,
  USER_AGENT,
} from "./safe-fetch.js";
export { type SearxngSearchOptions, searxngResults, searxngSearch } from "./searxng.js";
export {
  PERSON_ENTRY_KIND,
  PERSON_URLS_MEMO,
  type PersonMessage,
  permittedUrl,
  personEntry,
  personUrlsHook,
  urlsIn,
  WEB_FETCH,
  WEB_SEARCH,
  type WebResults,
  WebResultsDoc,
} from "./url-policy.js";
