/**
 * SearXNG, the self-hosted open-source search server, for an office without a Brave key: its JSON
 * API, `GET <base>/search?q=…&format=json`, at the base URL the office configures. The server must
 * have the `json` format enabled in its settings.
 */

import {
  type Fetch,
  SearchError,
  type SearchProvider,
  type SearchResult,
  searchJson,
  text,
} from "./provider.js";

export interface SearxngSearchOptions {
  /** The server's base URL, e.g. `https://search.example.com`. */
  readonly baseUrl: string;
  readonly fetch?: Fetch;
}

export function searxngSearch(options: SearxngSearchOptions): SearchProvider {
  let base: URL;
  try {
    base = new URL(options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`);
  } catch {
    throw new SearchError(
      `The SearXNG base URL ${JSON.stringify(options.baseUrl)} is not a URL; configure it as e.g. https://search.example.com.`,
    );
  }
  return {
    async search(query, { count, freshness }) {
      const url = new URL("search", base);
      url.searchParams.set("q", query);
      url.searchParams.set("format", "json");
      if (freshness !== undefined) url.searchParams.set("time_range", freshness);
      let response: Response;
      try {
        response = await (options.fetch ?? globalThis.fetch)(url, {
          method: "GET",
          headers: { accept: "application/json" },
        });
      } catch {
        throw new SearchError(
          `The SearXNG server at ${base.origin} could not be reached; check that it is running.`,
        );
      }
      if (response.status === 403) {
        throw new SearchError(
          `The SearXNG server at ${base.origin} refused a JSON search (status 403): enable the json format in its settings.`,
        );
      }
      return searxngResults(await searchJson("SearXNG", response)).slice(0, count);
    },
  };
}

/** The results of a SearXNG response, numbered from 1. */
export function searxngResults(body: unknown): SearchResult[] {
  const results =
    typeof body === "object" && body !== null ? (body as { results?: unknown }).results : undefined;
  if (!Array.isArray(results)) return [];
  const found: SearchResult[] = [];
  for (const result of results) {
    const url = text(result, "url");
    if (url === undefined) continue;
    const published = text(result, "publishedDate");
    found.push({
      id: String(found.length + 1),
      title: text(result, "title") ?? url,
      url,
      snippet: text(result, "content") ?? "",
      ...(published === undefined ? {} : { published }),
    });
  }
  return found;
}
