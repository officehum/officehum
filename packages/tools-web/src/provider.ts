/**
 * What the pack asks of a search engine: one call, a query in, results out. Brave (`braveSearch`) and
 * SearXNG (`searxngSearch`) are plain HTTPS calls behind it, each given its `fetch`, so tests never
 * touch the network; `fakeSearch` returns fixed results for tests.
 */

export interface SearchResult {
  /** The provider's id for the result within one response, e.g. its position `1`. */
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
  /** When the page was published, as the provider says it (ISO 8601 or its own wording). */
  readonly published?: string;
}

export type Freshness = "day" | "week" | "month" | "year";

export interface SearchOptions {
  /** How many results, 1 to `MAX_COUNT`. */
  readonly count: number;
  /** Only pages from the last day, week, month or year. */
  readonly freshness?: Freshness;
}

export interface SearchProvider {
  search(query: string, options: SearchOptions): Promise<SearchResult[]>;
}

/** The most results one search asks for. */
export const MAX_COUNT = 20;

/** The `fetch` a provider calls; the global one by default. */
export type Fetch = typeof globalThis.fetch;

/** A search that did not complete; `message` says what is wrong and how to fix it. */
export class SearchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SearchError";
  }
}

/** A provider's answer as JSON, or a `SearchError` naming the provider and the status. */
export async function searchJson(provider: string, response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new SearchError(
      response.status === 401 || response.status === 403
        ? `${provider} refused the search (status ${response.status}): check the API key the office configured.`
        : response.status === 429
          ? `${provider} is limiting searches (status 429): wait a little and search again.`
          : `${provider} answered status ${response.status}; try the search again later.`,
    );
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new SearchError(`${provider} answered with something that is not JSON; try again later.`);
  }
}

/** A string field of a JSON object, or `undefined`. */
export function text(value: unknown, field: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const found = (value as Record<string, unknown>)[field];
  return typeof found === "string" ? found : undefined;
}

export interface FakeSearch extends SearchProvider {
  /** Every call, oldest first. */
  calls(): readonly { readonly query: string; readonly options: SearchOptions }[];
}

/** Fixed results for tests, cut to the request's count, with every call recorded. */
export function fakeSearch(results: readonly SearchResult[] = []): FakeSearch {
  const calls: { query: string; options: SearchOptions }[] = [];
  return {
    calls: () => [...calls],
    search: async (query, options) => {
      calls.push({ query, options });
      return results.slice(0, options.count);
    },
  };
}
