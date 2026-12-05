/**
 * The Brave and SearXNG adapters against recorded-shape responses, with an injected `fetch`: what they
 * parse, what they send, and that the Brave key travels only in its header.
 */

import { describe, expect, it } from "vitest";
import { BRAVE_ENDPOINT, braveSearch } from "./brave.js";
import { type Fetch, SearchError } from "./provider.js";
import { searxngSearch } from "./searxng.js";
import { fixtureText } from "./test-helpers.js";

/** Obviously fake; never a real key. */
const FAKE_KEY = "test-brave-key-not-real-0000";

function recordingFetch(status: number, body: string) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch: Fetch = async (input, init) => {
    calls.push({
      url: String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
    });
    return new Response(body, { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

async function searchError(work: Promise<unknown>): Promise<SearchError> {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof SearchError))
    throw new Error(`expected a SearchError, got ${String(error)}`);
  return error;
}

describe("braveSearch", () => {
  it("parses a web search response, numbering the results and skipping one without a URL", async () => {
    const { fetch } = recordingFetch(200, fixtureText("brave-response.json"));
    const results = await braveSearch({ env: { BRAVE_SEARCH_API_KEY: FAKE_KEY }, fetch }).search(
      "acme supplies address",
      { count: 5 },
    );
    expect(results).toEqual([
      {
        id: "1",
        title: "Acme Supplies | Contact us",
        url: "https://www.acme-supplies.example/contact",
        snippet: "Acme Supplies, 12 Mill Road, Springfield. Call us on 555-0100.",
        published: "2026-10-02T09:00:00",
      },
      {
        id: "2",
        title: "Acme Supplies price list 2026",
        url: "https://www.acme-supplies.example/prices#2026",
        snippet: "Our published prices for <strong>2026</strong>.",
      },
    ]);
  });

  it("sends the key only in the X-Subscription-Token header, never in the URL", async () => {
    const { fetch, calls } = recordingFetch(200, fixtureText("brave-response.json"));
    await braveSearch({ env: { BRAVE_SEARCH_API_KEY: FAKE_KEY }, fetch }).search("acme", {
      count: 50,
      freshness: "week",
    });
    const [call] = calls;
    expect(call?.headers["x-subscription-token"]).toBe(FAKE_KEY);
    expect(call?.headers.authorization).toBeUndefined();
    expect(call?.url).not.toContain(FAKE_KEY);
    const url = new URL(call?.url ?? "");
    expect(`${url.origin}${url.pathname}`).toBe(BRAVE_ENDPOINT);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "acme",
      count: "20",
      freshness: "pw",
    });
  });

  it("reads the key from the named variable at each search, and says which variable is empty", async () => {
    const env: Record<string, string | undefined> = {};
    const { fetch, calls } = recordingFetch(200, fixtureText("brave-response.json"));
    const brave = braveSearch({ keyVariable: "OFFICE_BRAVE_KEY", env, fetch });
    const missing = await searchError(brave.search("acme", { count: 1 }));
    expect(missing.message).toContain("OFFICE_BRAVE_KEY holds no Brave Search API key");
    expect(calls).toEqual([]);
    env.OFFICE_BRAVE_KEY = FAKE_KEY;
    await brave.search("acme", { count: 1 });
    expect(calls[0]?.headers["x-subscription-token"]).toBe(FAKE_KEY);
  });

  it("explains a refused key or a rate limit without repeating the key", async () => {
    for (const [status, words] of [
      [401, "check the API key"],
      [429, "wait a little"],
      [500, "status 500"],
    ] as const) {
      const { fetch } = recordingFetch(status, `{"error":"${FAKE_KEY}"}`);
      const error = await searchError(
        braveSearch({ env: { BRAVE_SEARCH_API_KEY: FAKE_KEY }, fetch }).search("acme", {
          count: 1,
        }),
      );
      expect(error.message).toContain(words);
      expect(error.message).not.toContain(FAKE_KEY);
    }
  });
});

describe("searxngSearch", () => {
  it("asks the configured server for JSON and parses its results", async () => {
    const { fetch, calls } = recordingFetch(200, fixtureText("searxng-response.json"));
    const results = await searxngSearch({ baseUrl: "https://search.example/searx", fetch }).search(
      "acme supplies address",
      { count: 1, freshness: "month" },
    );
    expect(calls[0]?.url).toBe(
      "https://search.example/searx/search?q=acme+supplies+address&format=json&time_range=month",
    );
    expect(results).toEqual([
      {
        id: "1",
        title: "Acme Supplies | Contact us",
        url: "https://www.acme-supplies.example/contact",
        snippet: "Acme Supplies, 12 Mill Road, Springfield.",
        published: "2026-10-02T00:00:00",
      },
    ]);
  });

  it("parses every result, leaving out a missing date", async () => {
    const { fetch } = recordingFetch(200, fixtureText("searxng-response.json"));
    const results = await searxngSearch({ baseUrl: "https://search.example", fetch }).search(
      "acme",
      {
        count: 10,
      },
    );
    expect(results.map((result) => [result.id, result.url, result.published])).toEqual([
      ["1", "https://www.acme-supplies.example/contact", "2026-10-02T00:00:00"],
      ["2", "https://directory.example/acme", undefined],
    ]);
  });

  it("says how to fix a server that has the json format switched off", async () => {
    const { fetch } = recordingFetch(403, "Forbidden");
    const error = await searchError(
      searxngSearch({ baseUrl: "https://search.example", fetch }).search("acme", { count: 1 }),
    );
    expect(error.message).toContain("enable the json format");
  });
});
