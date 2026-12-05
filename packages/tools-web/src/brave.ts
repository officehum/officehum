/**
 * Brave Search on the business's own API key. The key is read from an environment variable when a
 * search runs, sent only in the `X-Subscription-Token` header, and never stored, logged, put in a URL
 * or returned in an error.
 */

import {
  type Fetch,
  type Freshness,
  MAX_COUNT,
  SearchError,
  type SearchProvider,
  type SearchResult,
  searchJson,
  text,
} from "./provider.js";

export const BRAVE_ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
export const BRAVE_KEY_VARIABLE = "BRAVE_SEARCH_API_KEY";

const FRESHNESS: Readonly<Record<Freshness, string>> = {
  day: "pd",
  week: "pw",
  month: "pm",
  year: "py",
};

export interface BraveSearchOptions {
  /** The environment variable holding the key; `BRAVE_SEARCH_API_KEY` by default. */
  readonly keyVariable?: string;
  /** Where the variable is read, at each search; `process.env` by default. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: Fetch;
}

export function braveSearch(options: BraveSearchOptions = {}): SearchProvider {
  const variable = options.keyVariable ?? BRAVE_KEY_VARIABLE;
  return {
    async search(query, { count, freshness }) {
      const key = (options.env ?? process.env)[variable];
      if (key === undefined || key.trim() === "") {
        throw new SearchError(
          `Web search is not set up: the environment variable ${variable} holds no Brave Search API key. Ask the office's owner to set it.`,
        );
      }
      const url = new URL(BRAVE_ENDPOINT);
      url.searchParams.set("q", query);
      url.searchParams.set("count", String(Math.min(Math.max(count, 1), MAX_COUNT)));
      if (freshness !== undefined) url.searchParams.set("freshness", FRESHNESS[freshness]);
      let response: Response;
      try {
        response = await (options.fetch ?? globalThis.fetch)(url, {
          method: "GET",
          headers: { accept: "application/json", "x-subscription-token": key.trim() },
        });
      } catch {
        throw new SearchError("Brave Search could not be reached; try the search again later.");
      }
      return braveResults(await searchJson("Brave Search", response));
    },
  };
}

/** The web results of a Brave response, numbered from 1. */
export function braveResults(body: unknown): SearchResult[] {
  const web =
    typeof body === "object" && body !== null ? (body as { web?: unknown }).web : undefined;
  const results =
    typeof web === "object" && web !== null ? (web as { results?: unknown }).results : undefined;
  if (!Array.isArray(results)) return [];
  const found: SearchResult[] = [];
  for (const result of results) {
    const url = text(result, "url");
    if (url === undefined) continue;
    const published = text(result, "page_age") ?? text(result, "age");
    found.push({
      id: String(found.length + 1),
      title: text(result, "title") ?? url,
      url,
      snippet: text(result, "description") ?? "",
      ...(published === undefined ? {} : { published }),
    });
  }
  return found;
}
