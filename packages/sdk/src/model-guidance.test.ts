import { describe, expect, it } from "vitest";
import { writingGuidance } from "./model-guidance.js";

describe("writingGuidance", () => {
  it.each([
    ["paper", "ultramarine-1-flash"],
    ["paper", "ultramarine-1.5-flash"],
    ["openrouter", "paperinstruments/ultramarine-1-flash"],
  ])("guides %s/%s", (provider, modelId) => {
    expect(writingGuidance({ provider, modelId })).toContain("Open with the answer");
  });

  it.each([
    ["anthropic", "claude-opus-5-6"],
    ["paper", "another-model"],
    ["local", "not-ultramarine-1"],
  ])("says nothing for %s/%s", (provider, modelId) => {
    expect(writingGuidance({ provider, modelId })).toBeUndefined();
  });

  it("follows its own rule on em dashes, outside the example of one", () => {
    const text = writingGuidance({ provider: "paper", modelId: "ultramarine-1-flash" }) ?? "";
    expect(text.match(/—/g)).toHaveLength(1);
  });
});
