/**
 * The package boundary, as an executable rule: portable, only the SDK and Photon beside the Pi peers,
 * no harness, no network of its own (pi-ai makes every model request), no logging, and files only
 * through the file store. The one file read is Photon's own WebAssembly, in `processing.ts`.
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

describe("the image pack's boundary", () => {
  it("depends on the SDK and Photon, pinned, with the Pi packages as peers", () => {
    expect(packageJson.dependencies).toEqual({
      "@officehum/sdk": "0.0.0",
      "@silvia-odwyer/photon": "0.3.3",
    });
    expect(packageJson.peerDependencies).toEqual({
      "@earendil-works/pi-ai": "1.7.x",
      "@earendil-works/pi-durable": "1.7.x",
      "@earendil-works/pi-schema": "1.7.x",
    });
  });

  it("never imports a host, opens a harness, submits, reaches the network, starts a process or logs", () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source, name).not.toMatch(/from "@officehum\/(?!sdk")/u);
      expect(source, name).not.toMatch(/Harness\.open|\.submit\(/u);
      expect(source, name).not.toMatch(/node:(?:http|https|net|dns|child_process)|fetch\(/u);
      expect(source, name).not.toMatch(/console\./u);
    }
  });

  it("writes no file, and reads only Photon's WebAssembly", () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source, name).not.toMatch(/writeFile|createWriteStream|node:fs\/promises/u);
    }
    const reading = Object.entries(sources)
      .filter(([, source]) => /from "node:fs"/u.test(source))
      .map(([name]) => name);
    expect(reading).toEqual(["processing.ts"]);
    expect(sources["processing.ts"]).toMatch(/readFileSync\(wasm\)/u);
  });
});
