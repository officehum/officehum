/**
 * What a role does about work the host verified as coming from outside the office: a customer's or a
 * supplier's email or text, or work another role handed over from one, since a hand-off keeps its
 * root's sender.
 *
 * Only an `external` sender is treated differently. A member of staff, a sender the host does not
 * know and a role given no resolver are answered as before. A resolver that throws is never taken for
 * an unknown sender: the call gets no answer.
 */

import { type HookRegistration, hook, ToolTask } from "@earendil-works/pi-durable";
import type { ApprovalFactsReader } from "./approvals.js";
import type { SenderResolver } from "./company.js";

/** A tool call as a guard sees it: what the model called, and with what. */
export interface GuardedCall {
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

/** The identity of a call, as a hook, a tool or an approval's facts reader is given it. */
export type SenderCall = Parameters<SenderResolver>[0];

/**
 * Refuses the calls an outside sender may not make. `refusal` is the role's own rule: the words the
 * model reads for a call that is refused, or `undefined` for one anybody may make. The sender is only
 * looked up for a call it refuses.
 *
 * A hook rather than a check inside each tool, so it stands in front of whatever `execute` the host
 * runs, an eval's stub included. It writes nothing, so a replay or a restart refuses the same way.
 */
export function outsideSenderGuard(
  sender: SenderResolver,
  refusal: (call: GuardedCall) => string | undefined,
): HookRegistration {
  return hook(ToolTask, {
    beforeTool: async (call, api) => {
      const block = refusal({
        name: call.name,
        arguments: call.arguments as Readonly<Record<string, unknown>>,
      });
      if (block === undefined) return undefined;
      return (await outsideContact(sender, api)) === undefined ? undefined : { block };
    },
  });
}

/**
 * An approval's facts, read only for a sender the role answers. The gate reads them before any other
 * hook runs, so this is where an outside sender's gated call is refused: nobody is asked to approve
 * it, and what the reader says about the record (already decided, already placed) never reaches them.
 */
export function insideApprovalFacts(
  sender: SenderResolver | undefined,
  refusal: string,
  reader: ApprovalFactsReader,
): ApprovalFactsReader {
  return async (args, context, call) => {
    if ((await outsideContact(sender, call)) !== undefined) throw new Error(refusal);
    return reader(args, context, call);
  };
}

/**
 * The contact an outside sender's work came from, for a role that shows a client their own records and
 * nobody else's. `undefined` for staff, a sender the host does not know, or no resolver.
 */
export async function outsideContact(
  sender: SenderResolver | undefined,
  call: SenderCall,
): Promise<string | undefined> {
  if (sender === undefined) return undefined;
  const asker = await sender({ conversationId: call.conversationId, taskId: call.taskId });
  return asker?.origin === "external" ? asker.contact : undefined;
}
