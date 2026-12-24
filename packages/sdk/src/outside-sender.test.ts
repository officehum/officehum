import { describe, expect, it, vi } from "vitest";
import type { ApprovalCallIdentity, HookContext } from "./approvals.js";
import type { SenderResolver, VerifiedSender } from "./company.js";
import { insideApprovalFacts, outsideContact, outsideSenderGuard } from "./outside-sender.js";

const API = { conversationId: 7, taskId: 9 };
const OUTSIDE: VerifiedSender = {
  origin: "external",
  channel: "email",
  contact: "pat@elsewhere.example",
};
const from =
  (sender: VerifiedSender | undefined): SenderResolver =>
  async () =>
    sender;

type BeforeTool = (
  call: { readonly name: string; readonly arguments: object },
  api: typeof API,
) => Promise<unknown>;

const guard = (sender: SenderResolver): BeforeTool =>
  (
    outsideSenderGuard(sender, (call) =>
      call.name === "list_secrets" ? `No ${String(call.arguments.kind)} for them.` : undefined,
    ) as unknown as { handlers: { beforeTool: BeforeTool } }
  ).handlers.beforeTool;

const SECRET = { name: "list_secrets", arguments: { kind: "payroll" } };

describe("outsideSenderGuard", () => {
  it("blocks a refused call from an outside sender with the role's words", async () => {
    expect(await guard(from(OUTSIDE))(SECRET, API)).toEqual({ block: "No payroll for them." });
  });

  it("lets staff and a sender the host does not know through", async () => {
    expect(await guard(from({ ...OUTSIDE, origin: "internal" }))(SECRET, API)).toBeUndefined();
    expect(await guard(from(undefined))(SECRET, API)).toBeUndefined();
  });

  it("asks who the sender is, by the call's identity, only for a call the role refuses", async () => {
    const sender = vi.fn(from(OUTSIDE));
    expect(await guard(sender)({ name: "read_company", arguments: {} }, API)).toBeUndefined();
    expect(sender).not.toHaveBeenCalled();
    await guard(sender)(SECRET, API);
    expect(sender).toHaveBeenCalledWith(API);
  });

  it("answers nothing when the host cannot say who is asking", async () => {
    const failing: SenderResolver = async () => {
      throw new Error("the board could not be read");
    };
    await expect(guard(failing)(SECRET, API)).rejects.toThrow("the board could not be read");
  });
});

describe("outsideContact", () => {
  it("is an outside sender's contact, and nothing for anyone else", async () => {
    expect(await outsideContact(from(OUTSIDE), API)).toBe("pat@elsewhere.example");
    expect(await outsideContact(from({ ...OUTSIDE, origin: "internal" }), API)).toBeUndefined();
    expect(await outsideContact(from(undefined), API)).toBeUndefined();
    expect(await outsideContact(undefined, API)).toBeUndefined();
  });
});

describe("insideApprovalFacts", () => {
  const CONTEXT = {} as HookContext;
  const CALL: ApprovalCallIdentity = { conversationId: "conversation-1", taskId: "task-1" };
  const FACTS = { summary: "Close NC-201", facts: { id: "NC-201" } };

  it("asks nobody and reads nothing for an outside sender", async () => {
    const reader = vi.fn(async () => FACTS);
    const facts = insideApprovalFacts(from(OUTSIDE), "Not for them.", reader);
    await expect(facts({}, CONTEXT, CALL)).rejects.toThrow("Not for them.");
    expect(reader).not.toHaveBeenCalled();
  });

  it("reads the facts for staff, an unknown sender and no resolver", async () => {
    const args = { reportId: "NC-201" };
    for (const sender of [from({ ...OUTSIDE, origin: "internal" }), from(undefined), undefined]) {
      const reader = vi.fn(async () => FACTS);
      expect(await insideApprovalFacts(sender, "Not for them.", reader)(args, CONTEXT, CALL)).toBe(
        FACTS,
      );
      expect(reader).toHaveBeenCalledWith(args, CONTEXT, CALL);
    }
  });
});
