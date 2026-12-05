/**
 * Fetching one public page, safely. The rules are code, checked on every hop:
 *
 * - `http` and `https` only, and no user name or password in the URL.
 * - The host is resolved, and every address it resolves to must be public (`isPublicAddress`); the
 *   request then connects to the address that was checked, so nothing resolves the name a second time
 *   between the check and the connection. TLS still verifies the certificate against the host name.
 * - Redirects are followed by hand, at most `MAX_REDIRECTS`, each target checked as the first URL was.
 * - GET only, with no cookies, credentials or Authorization, and an honest user agent naming Office Hum.
 * - robots.txt is respected for `ROBOTS_TOKEN`, then `*`.
 * - The whole fetch, robots.txt and redirects included, has `TIMEOUT_MS` and the page `MAX_BYTES`.
 *
 * The resolver and the transport are injectable, so tests never touch the network.
 */

import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isPublicAddress } from "./address.js";
import { robotsAllows } from "./robots.js";

export const USER_AGENT = "OfficeHum/1.0 (+https://github.com/officehum/officehum)";
/** The product token robots.txt groups are matched against. */
export const ROBOTS_TOKEN = "OfficeHum";
export const MAX_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 15_000;
export const MAX_REDIRECTS = 5;

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** The addresses a host name resolves to. */
export type Resolve = (
  hostname: string,
) => Promise<readonly { readonly address: string; readonly family: 4 | 6 }[]>;

/** One GET to an address that has already been checked. */
export interface TransportRequest {
  readonly url: URL;
  /** The checked address to connect to; the URL's host is still sent and verified by TLS. */
  readonly address: string;
  readonly family: 4 | 6;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
}

export interface TransportResponse {
  readonly status: number;
  /** Header names in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: AsyncIterable<Uint8Array>;
  /** Stops reading the body, for a redirect or a page over the size limit. */
  readonly cancel?: () => void;
}

export type Transport = (request: TransportRequest) => Promise<TransportResponse>;

export type FetchRefusalCode =
  | "scheme"
  | "credentials"
  | "address"
  | "dns"
  | "redirects"
  | "robots"
  | "too-large"
  | "timeout"
  | "status"
  | "network";

/** Why a fetch did not happen or did not finish; `message` says what to do instead. */
export class FetchRefused extends Error {
  constructor(
    readonly code: FetchRefusalCode,
    message: string,
  ) {
    super(message);
    this.name = "FetchRefused";
  }
}

export interface FetchedPage {
  /** Where the page was read from, after any redirects. */
  readonly url: string;
  readonly status: number;
  /** The `content-type` header, as the server sent it; empty when it sent none. */
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export interface SafeFetchOptions {
  readonly resolve?: Resolve;
  readonly transport?: Transport;
  /** Lower limits, for tests; the defaults are `MAX_BYTES` and `TIMEOUT_MS`. */
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
}

/** The URL as a fetchable `URL`, or a refusal saying why it is not one. */
export function checkUrl(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new FetchRefused(
      "scheme",
      `${JSON.stringify(text)} is not a URL; give a full http or https address.`,
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchRefused(
      "scheme",
      `Only http and https pages can be fetched, not ${url.protocol} addresses.`,
    );
  }
  if (url.username !== "" || url.password !== "") {
    throw new FetchRefused(
      "credentials",
      "A URL with a user name or password in it is never fetched: pages are read without credentials.",
    );
  }
  url.hash = "";
  return url;
}

/** Fetches `text` under every rule above, or throws `FetchRefused`. */
export async function safeFetch(
  text: string,
  options: SafeFetchOptions = {},
): Promise<FetchedPage> {
  const resolve = options.resolve ?? dnsResolve;
  const transport = options.transport ?? nodeTransport;
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = controller.signal;
  const timedOut = new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () =>
      reject(
        new FetchRefused(
          "timeout",
          `The page did not finish loading within ${timeoutMs / 1000} seconds; try again later or another source.`,
        ),
      ),
    );
  });
  timedOut.catch(() => undefined);
  const within = <T>(work: Promise<T>): Promise<T> => Promise.race([work, timedOut]);

  /** One GET to `url`, connected to a checked address. */
  const get = async (url: URL): Promise<TransportResponse> => {
    const host = url.hostname.replace(/^\[|\]$/gu, "");
    let addresses: readonly { address: string; family: 4 | 6 }[];
    if (isIP(host) !== 0) {
      addresses = [{ address: host, family: isIP(host) === 6 ? 6 : 4 }];
    } else {
      try {
        addresses = await within(resolve(host));
      } catch (error) {
        if (error instanceof FetchRefused) throw error;
        throw new FetchRefused("dns", `${host} could not be found; check the address.`);
      }
    }
    const first = addresses[0];
    if (first === undefined) {
      throw new FetchRefused("dns", `${host} could not be found; check the address.`);
    }
    // Every answer must be public, so a name that mixes a public and a private address is refused.
    if (addresses.some(({ address }) => !isPublicAddress(address))) {
      throw new FetchRefused(
        "address",
        `${host} points to a private, local or reserved network address. Only public web pages can be fetched.`,
      );
    }
    try {
      return await within(
        transport({
          url,
          address: first.address,
          family: first.family,
          headers: {
            "user-agent": USER_AGENT,
            accept:
              "text/html,application/xhtml+xml,text/plain;q=0.9,application/pdf;q=0.8,*/*;q=0.1",
            "accept-encoding": "identity",
          },
          signal,
        }),
      );
    } catch (error) {
      if (error instanceof FetchRefused) throw error;
      throw new FetchRefused("network", `${host} could not be reached; try again later.`);
    }
  };

  /** GETs `start`, following redirects by hand; each hop is checked, and robots.txt when asked. */
  const follow = async (
    start: URL,
    robots: boolean,
  ): Promise<{ url: URL; response: TransportResponse }> => {
    let url = start;
    for (let hops = 0; ; hops++) {
      if (robots) await checkRobots(url);
      const response = await get(url);
      const location = response.headers.location;
      if (!REDIRECTS.has(response.status) || location === undefined) return { url, response };
      response.cancel?.();
      if (hops >= MAX_REDIRECTS) {
        throw new FetchRefused(
          "redirects",
          `The page redirected more than ${MAX_REDIRECTS} times; it was not read.`,
        );
      }
      url = checkUrl(new URL(location, url).href);
    }
  };

  const robotsOf = new Map<string, string | null>();
  const checkRobots = async (url: URL): Promise<void> => {
    let robots = robotsOf.get(url.origin);
    if (robots === undefined) {
      const { response } = await follow(new URL("/robots.txt", url), false);
      if (response.status >= 200 && response.status < 300) {
        robots = new TextDecoder().decode(await read(response, maxBytes, within));
      } else if (response.status >= 400 && response.status < 500) {
        response.cancel?.();
        robots = null; // No robots.txt: everything is allowed.
      } else {
        response.cancel?.();
        throw new FetchRefused(
          "robots",
          `${url.host} did not serve its robots.txt (status ${response.status}), so its pages are not read; try again later.`,
        );
      }
      robotsOf.set(url.origin, robots);
    }
    if (robots !== null && !robotsAllows(robots, ROBOTS_TOKEN, `${url.pathname}${url.search}`)) {
      throw new FetchRefused(
        "robots",
        `${url.host}'s robots.txt asks automated readers not to fetch ${url.pathname}; it was not read. Find the information on another page or site.`,
      );
    }
  };

  try {
    const { url, response } = await follow(checkUrl(text), true);
    if (response.status < 200 || response.status >= 300) {
      response.cancel?.();
      throw new FetchRefused(
        "status",
        `The server answered ${response.status} for ${url.href}; the page was not read.`,
      );
    }
    const bytes = await read(response, maxBytes, within);
    return {
      url: url.href,
      status: response.status,
      contentType: response.headers["content-type"] ?? "",
      bytes,
    };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** The body, or `too-large` once it passes `maxBytes`. */
async function read(
  response: TransportResponse,
  maxBytes: number,
  within: <T>(work: Promise<T>) => Promise<T>,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const iterator = response.body[Symbol.asyncIterator]();
  for (;;) {
    let next: IteratorResult<Uint8Array>;
    try {
      next = await within(iterator.next());
    } catch (error) {
      response.cancel?.();
      if (error instanceof FetchRefused) throw error;
      throw new FetchRefused(
        "network",
        "The connection broke while the page was loading; try again.",
      );
    }
    if (next.done === true) break;
    size += next.value.byteLength;
    if (size > maxBytes) {
      response.cancel?.();
      throw new FetchRefused(
        "too-large",
        `The page is larger than ${Math.round(maxBytes / 1024 / 1024)} MB, so it was not read. Look for a smaller page with the same information.`,
      );
    }
    chunks.push(next.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

const dnsResolve: Resolve = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map(({ address, family }) => ({
    address,
    family: family === 6 ? 6 : 4,
  }));

/** Node's own HTTP client, with its name lookup pinned to the address that was checked. */
const nodeTransport: Transport = (request) =>
  new Promise((resolve, reject) => {
    const client = request.url.protocol === "https:" ? https : http;
    const pinned = (
      _hostname: string,
      options: { all?: boolean },
      callback: (...args: unknown[]) => void,
    ) => {
      if (options.all === true) {
        callback(null, [{ address: request.address, family: request.family }]);
      } else {
        callback(null, request.address, request.family);
      }
    };
    const outgoing = client.request(
      request.url,
      {
        method: "GET",
        headers: { ...request.headers },
        signal: request.signal,
        // A fresh connection per request: a pooled one could have been opened to another address.
        agent: false,
        lookup: pinned as unknown as NonNullable<http.RequestOptions["lookup"]>,
      },
      (incoming) => {
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) headers[name] = Array.isArray(value) ? value.join(", ") : value;
        }
        resolve({
          status: incoming.statusCode ?? 0,
          headers,
          body: incoming,
          cancel: () => incoming.destroy(),
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
