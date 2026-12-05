/**
 * The package boundary, as an executable rule: portable, only the three parsing libraries beside the
 * SDK, no harness, no file writes, and the network touched only by the safe fetch and the two search
 * adapters, each of which can be given its own transport.
 */

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const packageJson = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};
const sources = Object.fromEntries(
  readdirSync(new URL("src/", root))
    .filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "test-helpers.ts",
    )
    .map((name) => [name, readFileSync(new URL(`src/${name}`, root), "utf8")]),
);

describe("the web pack's boundary", () => {
  it("depends on the SDK and three pinned parsing libraries, with the Pi packages as peers", () => {
    expect(packageJson.dependencies).toEqual({
      "@mozilla/readability": "0.6.0",
      "@officehum/sdk": "0.0.0",
      linkedom: "0.18.15",
      turndown: "7.2.5",
    });
    expect(packageJson.peerDependencies).toEqual({
      "@earendil-works/pi-ai": "1.7.x",
      "@earendil-works/pi-durable": "1.7.x",
      "@earendil-works/pi-schema": "1.7.x",
    });
  });

  it("never imports a host, opens a harness, submits, starts a process or writes a file", () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source, name).not.toMatch(/from "@officehum\/(?!sdk")/u);
      expect(source, name).not.toMatch(/Harness\.open|\.submit\(/u);
      expect(source, name).not.toMatch(/node:child_process|node:fs|writeFile|createWriteStream/u);
    }
  });

  it("reaches the network only in the safe fetch and the search adapters", () => {
    const network = /node:http|node:https|node:net|node:dns|globalThis\.fetch\)/u;
    const reaching = Object.entries(sources)
      .filter(([, source]) => network.test(source))
      .map(([name]) => name)
      .sort();
    expect(reaching).toEqual(["address.ts", "brave.ts", "safe-fetch.ts", "searxng.ts"]);
  });
});
