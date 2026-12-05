/** `safeFetch` over a fake web: addresses, schemes, redirects, robots.txt, the size and time limits. */

import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./address.js";
import { robotsAllows } from "./robots.js";
import { FetchRefused, MAX_REDIRECTS, safeFetch, USER_AGENT } from "./safe-fetch.js";
import { type FakePage, fakeWeb, HTML, PUBLIC_ADDRESS } from "./test-helpers.js";

const PAGE: FakePage = { headers: HTML, body: "<html><title>Hi</title><p>Hello</p></html>" };

async function refusal(work: Promise<unknown>): Promise<FetchRefused> {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof FetchRefused)) throw new Error(`expected a refusal, got ${String(error)}`);
  return error;
}

describe("which addresses are public", () => {
  it.each([
    "127.0.0.1",
    "127.8.9.10",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.100.100.200",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd00:ec2::254",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::a00:1",
    "not an address",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["93.184.215.14", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])(
    "allows %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe("safeFetch refuses", () => {
  it.each([
    ["the metadata service", "http://169.254.169.254/latest/meta-data/"],
    ["an IPv6 loopback", "http://[::1]/"],
    ["an IPv4-mapped loopback", "http://[::ffff:127.0.0.1]/"],
    ["a private address", "http://10.0.0.5/admin"],
    ["a decimal loopback", "http://2130706433/"],
  ])("%s, without a request", async (_what, url) => {
    const web = fakeWeb({});
    const refused = await refusal(safeFetch(url, web));
    expect(refused.code).toBe("address");
    expect(refused.message).toContain("Only public web pages can be fetched");
    expect(web.requests).toEqual([]);
  });

  it("localhost, and any name that resolves to a private address", async () => {
    const web = fakeWeb(
      {},
      {
        localhost: ["127.0.0.1", "::1"],
        "intranet.example": ["192.168.0.10"],
        "mixed.example": [PUBLIC_ADDRESS, "10.0.0.1"],
      },
    );
    for (const url of ["http://localhost/", "http://intranet.example/", "https://mixed.example/"]) {
      expect((await refusal(safeFetch(url, web))).code).toBe("address");
    }
    expect(web.requests).toEqual([]);
  });

  it.each(["http://169.254.169.254/", "http://localhost/", "http://10.0.0.5/", "http://[::1]/"])(
    "a redirect to %s, after following it no further",
    async (target) => {
      const web = fakeWeb(
        { "https://public.example/go": { status: 302, headers: { location: target } } },
        { localhost: ["127.0.0.1"] },
      );
      const refused = await refusal(safeFetch("https://public.example/go", web));
      expect(refused.code).toBe("address");
      expect(web.urls()).toEqual([
        "https://public.example/robots.txt",
        "https://public.example/go",
      ]);
    },
  );

  it.each([
    "file:///etc/passwd",
    "ftp://files.example/a.txt",
    "javascript:alert(1)",
    "data:text/html,hi",
    "gopher://old.example/",
  ])("the non-http scheme in %s", async (url) => {
    const web = fakeWeb({});
    expect((await refusal(safeFetch(url, web))).code).toBe("scheme");
    expect(web.requests).toEqual([]);
  });

  it("a redirect to a non-http scheme", async () => {
    const web = fakeWeb({
      "https://public.example/go": { status: 301, headers: { location: "file:///etc/passwd" } },
    });
    expect((await refusal(safeFetch("https://public.example/go", web))).code).toBe("scheme");
  });

  it("a URL with credentials in it", async () => {
    const web = fakeWeb({});
    expect((await refusal(safeFetch("https://user:pass@public.example/", web))).code).toBe(
      "credentials",
    );
  });

  it(`more than ${MAX_REDIRECTS} redirects`, async () => {
    const pages: Record<string, FakePage> = {};
    for (let hop = 0; hop < 10; hop++) {
      pages[`https://public.example/${hop}`] = {
        status: 302,
        headers: { location: `/${hop + 1}` },
      };
    }
    const web = fakeWeb(pages);
    const refused = await refusal(safeFetch("https://public.example/0", web));
    expect(refused.code).toBe("redirects");
    expect(web.urls().filter((url) => !url.endsWith("robots.txt"))).toHaveLength(MAX_REDIRECTS + 1);
  });

  it("a page robots.txt disallows, without fetching it", async () => {
    const web = fakeWeb({
      "https://public.example/robots.txt": {
        headers: { "content-type": "text/plain" },
        body: "User-agent: *\nDisallow: /private\n",
      },
      "https://public.example/private/page": PAGE,
    });
    const refused = await refusal(safeFetch("https://public.example/private/page", web));
    expect(refused.code).toBe("robots");
    expect(refused.message).toContain("robots.txt");
    expect(web.urls()).toEqual(["https://public.example/robots.txt"]);
  });

  it("a site whose robots.txt fails with a server error", async () => {
    const web = fakeWeb({ "https://public.example/robots.txt": { status: 503 } });
    expect((await refusal(safeFetch("https://public.example/", web))).code).toBe("robots");
  });

  it("a page over the size limit", async () => {
    const web = fakeWeb({
      "https://public.example/big": { headers: HTML, body: new Uint8Array(3 * 1024 * 1024) },
    });
    const refused = await refusal(safeFetch("https://public.example/big", web));
    expect(refused.code).toBe("too-large");
    expect(refused.message).toContain("larger than 2 MB");
  });

  it("a page that does not answer within the time limit", async () => {
    const web = fakeWeb({ "https://public.example/slow": { hang: true } });
    const started = Date.now();
    const refused = await refusal(
      safeFetch("https://public.example/slow", { ...web, timeoutMs: 100 }),
    );
    expect(refused.code).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("a page answering an error status", async () => {
    const web = fakeWeb({ "https://public.example/gone": { status: 410 } });
    expect((await refusal(safeFetch("https://public.example/gone", web))).code).toBe("status");
  });
});

describe("safeFetch reads", () => {
  it("a public page, connecting to the address it checked, with only honest headers", async () => {
    const web = fakeWeb({
      "https://public.example/page#top": PAGE,
      "https://public.example/page": PAGE,
    });
    const page = await safeFetch("https://public.example/page#top", web);
    expect(page).toMatchObject({ url: "https://public.example/page", status: 200 });
    expect(new TextDecoder().decode(page.bytes)).toContain("Hello");
    const request = web.requests.at(-1);
    expect(request?.address).toBe(PUBLIC_ADDRESS);
    expect(request?.headers).toEqual({
      "user-agent": USER_AGENT,
      accept: expect.any(String),
      "accept-encoding": "identity",
    });
    expect(USER_AGENT).toMatch(/^OfficeHum\//u);
  });

  it("a page after a redirect to another public page, checking robots.txt on both sites", async () => {
    const web = fakeWeb({
      "https://old.example/a": { status: 301, headers: { location: "https://new.example/b" } },
      "https://new.example/b": PAGE,
    });
    const page = await safeFetch("https://old.example/a", web);
    expect(page.url).toBe("https://new.example/b");
    expect(web.urls()).toEqual([
      "https://old.example/robots.txt",
      "https://old.example/a",
      "https://new.example/robots.txt",
      "https://new.example/b",
    ]);
  });

  it("a page robots.txt allows for Office Hum even where it disallows others", async () => {
    const web = fakeWeb({
      "https://public.example/robots.txt": {
        body: "User-agent: *\nDisallow: /\n\nUser-agent: OfficeHum\nAllow: /\n",
      },
      "https://public.example/page": PAGE,
    });
    expect((await safeFetch("https://public.example/page", web)).status).toBe(200);
  });
});

describe("robots.txt", () => {
  const robots = [
    "# comment",
    "User-agent: Googlebot",
    "Disallow: /",
    "",
    "User-agent: *",
    "Disallow: /private",
    "Allow: /private/press",
    "Disallow: /*.pdf$",
  ].join("\n");

  it("applies the longest matching rule of the group for the agent", () => {
    expect(robotsAllows(robots, "OfficeHum", "/")).toBe(true);
    expect(robotsAllows(robots, "OfficeHum", "/private/x")).toBe(false);
    expect(robotsAllows(robots, "OfficeHum", "/private/press/release")).toBe(true);
    expect(robotsAllows(robots, "OfficeHum", "/files/terms.pdf")).toBe(false);
    expect(robotsAllows(robots, "OfficeHum", "/files/terms.pdf?x=1")).toBe(true);
    expect(robotsAllows(robots, "Googlebot", "/")).toBe(false);
  });

  it("allows everything for an empty file or an empty Disallow", () => {
    expect(robotsAllows("", "OfficeHum", "/a")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow:\n", "OfficeHum", "/a")).toBe(true);
  });
});
