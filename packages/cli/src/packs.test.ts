/** Whose work the data tools may read the office's files for. */
import type { AgentManifest, SenderResolver, VersionedFileStore } from "@officehum/sdk";
import { expect, it } from "vitest";
import { dataPackFor } from "./packs.js";

const files = {} as VersionedFileStore;

/** The files the pack gives a task in conversation 7, which it names in text as the pack does. */
async function filesFor(sender?: SenderResolver): Promise<unknown> {
  let given: ((lookup: { taskId: string; conversationId: string }) => Promise<unknown>) | undefined;
  const data = {
    dataPack: (options: { filesFor: typeof given }) => {
      given = options.filesFor;
      return { id: "data", tools: [] };
    },
  };
  dataPackFor(
    data as never,
    { id: "finance-analyst" } as AgentManifest,
    async ({ conversationId }) => (conversationId === "7" ? files : ({} as VersionedFileStore)),
    sender,
  );
  return await given?.({ taskId: "11", conversationId: "7" });
}

it("gives the office's files to nobody writing from outside, and to everyone else as before", async () => {
  // As the runtime's resolver does: a conversation is a whole number, and anything else is nobody.
  const from =
    (origin: "internal" | "external"): SenderResolver =>
    async ({ conversationId }) =>
      conversationId === 7
        ? { origin, channel: "email", contact: "someone@example.com" }
        : undefined;
  expect(await filesFor(from("external"))).toBeUndefined();
  expect(await filesFor(from("internal"))).toBe(files);
  expect(await filesFor(async () => undefined)).toBe(files);
  expect(await filesFor()).toBe(files);
  await expect(
    filesFor(async () => {
      throw new Error("the board could not be read");
    }),
  ).rejects.toThrow("the board could not be read");
});
