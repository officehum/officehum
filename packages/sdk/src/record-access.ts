/**
 * Who a role shows its records to (docs/design/who-may-see-what.md, sections 3 and 4). The manifest
 * says which kinds of record each tool shows (`tools[].shows`) and who may see each kind (`records`),
 * until the business sets a list of its own (`audiences` in an overlay's `settings.json`). `defineRole`
 * builds the check from both, so a role author wires nothing and cannot forget it.
 *
 * - A colleague who may not see a record is refused before the approval gate, so nobody is asked to
 *   approve a call its asker may not make.
 * - Where anyone may ask (`anyoneMayAsk`), the tool runs and its result is replaced with a short
 *   answer before it is saved, so the agent never holds the figures and cannot repeat them.
 * - Where a person may see their own record (`own`), the tool reads `recordScope` and compares it with
 *   the record it is about to show (`mayShow`): only it knows whose that is.
 *
 * An outside sender is the role's own guards' business (`outsideSenderGuard`), unless the host proved
 * they are a person in the office. With no resolver at all nothing is checked. A resolver that throws is
 * never taken for an unknown sender: the call gets no answer.
 */

import {
  type HookApi,
  type HookRegistration,
  hook,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolHooks,
  ToolTask,
} from "@earendil-works/pi-durable";
import type { ApprovalDeclinedHandler, ApprovalFactsReader, HookContext } from "./approvals.js";
import { type AskerCompany, askerOf, inAudience, type SenderPerson } from "./audience.js";
import type { SenderResolver } from "./company.js";
import type { AgentManifest, ToolDeclaration } from "./manifest.js";
import type { SenderCall } from "./outside-sender.js";
import type { ResolvedRecord } from "./resources.js";
import { type Responsibility, responsible } from "./responsibilities.js";
import { textResult } from "./tool-result.js";

/** What a tool may show the person asking: every record, or only their own (and a lead's crew's). */
export interface RecordScope {
  /** Whether they are on the list of every kind of record the tool shows. */
  readonly listed: boolean;
  /** The kinds the tool shows whose list they are on, by name. */
  readonly open: readonly string[];
  readonly person: SenderPerson;
}

/** Whose a record is, as the system that holds it says: the ids of people in the office. */
export interface RecordHolder {
  /** The person it is about; `null` when that is nobody the office knows. */
  readonly personId: string | null;
  /** Who leads their crew, for a record a crew's lead may see. */
  readonly leadPersonId?: string | null;
}

/** Whether a record is the asker's own, or their crew's. Everyone's when nothing checked who asks. */
export function isTheirs(scope: RecordScope | undefined, whose: RecordHolder): boolean {
  if (scope === undefined) return true;
  return whose.personId === scope.person.id || whose.leadPersonId === scope.person.id;
}

/** Whether a tool declared with `own` may show this record: its kind's list, or it is theirs. */
export function mayShow(
  scope: RecordScope | undefined,
  record: string,
  whose: RecordHolder,
): boolean {
  return scope?.open.includes(record) === true || isTheirs(scope, whose);
}

/**
 * Why an approval on a tool with `own` cannot be asked for, in words its asker may read. The facts
 * reader throws it once it has checked the record is theirs to ask about (`call.scope`); any other
 * error is hidden from someone who is not on the list.
 */
export class AskerMayKnowError extends Error {
  override readonly name = "AskerMayKnowError";
}

/** The tool task memo the hook writes and `recordScope` reads. */
const scopeMemo = (callId: string) => `officehum.record-scope.${callId}`;
/** Where `briefly` leaves the short answer, in the result's `details`, which the model never sees. */
const BRIEF_DETAIL = "officehumBrief";

type StoredScope = {
  listed: boolean;
  /** Absent on a call that began before the kinds were told apart. */
  open?: string[];
  person: { id: string; owner: boolean; departments: string[]; responsibilities: string[] };
};

/**
 * What the running call may show, for a tool declared with `own`. `undefined` when nothing checked who
 * is asking: a harness with no resolver, or an outside sender the role's own guards let through.
 */
export async function recordScope(
  api: Pick<ToolExecutionApi, "callId" | "memo">,
  context: HookContext,
): Promise<RecordScope | undefined> {
  const scope = await api.memo<StoredScope>(scopeMemo(api.callId), context);
  return scope === undefined ? undefined : { ...scope, open: scope.open ?? [] };
}

/**
 * `result` with the short answer beside it: what a colleague who may ask for this, but may not see its
 * records, is told instead. Name no figure in it. Of the result's `details` only a true or false `found`
 * is kept: the model never reads it, and the office's completion check does.
 */
export function briefly<R extends object>(result: R, text: string): R {
  const details: unknown = "details" in result ? result.details : undefined;
  const kept = details !== null && typeof details === "object" ? details : {};
  return { ...result, details: { ...kept, [BRIEF_DETAIL]: text } };
}

export interface RecordAccessOptions {
  readonly manifest: AgentManifest;
  /** The role's kinds of record with the lists in effect, read at each call: a reload changes them. */
  readonly records: () => Readonly<Record<string, ResolvedRecord>>;
  readonly sender: SenderResolver;
  /** The role's company: who can help, and who is asking for a host with no people records. */
  readonly company?: AskerCompany | undefined;
}

export interface RecordAccess {
  /** Before the approval gate: refuses a call its asker may not make, and shortens an answer. */
  readonly hook: HookRegistration;
  /** After the approval gate, which can hold a call for hours: asks again before the tool runs. */
  readonly recheck: HookRegistration;
  /** An approval's facts reader whose refusal says nothing of the record to someone not on the list. */
  facts(tool: string, reader: ApprovalFactsReader): ApprovalFactsReader;
  /** A declined handler whose words are kept from someone not on the list. */
  declined(tool: string, handler: ApprovalDeclinedHandler): ApprovalDeclinedHandler;
}

type Verdict =
  | { readonly kind: "unchecked" }
  | { readonly kind: "refused"; readonly block: string }
  | { readonly kind: "allowed"; readonly scope: RecordScope };

/** A result the harness wrote itself in place of running the tool: it holds nothing of the record. */
const NOT_RUN = new Set(["tool_unavailable", "invalid_arguments", "blocked"]);
/** A result rebuilt from a call that was cut off: nobody knows how far it got. */
const CUT_OFF = new Set(["interrupted", "restart_limit", "aborted", "abandoned"]);

export function recordAccess(options: RecordAccessOptions): RecordAccess {
  const { manifest, sender, company } = options;
  const tools = new Map(manifest.tools.map((tool) => [tool.name, tool]));
  const called = (call: ToolCallLike) => asCalled(tools.get(call.name), call);

  const shownBy = (tool: ToolDeclaration | undefined): ResolvedRecord[] => {
    const records = options.records();
    return recordsShown(tool).flatMap((name) => records[name] ?? []);
  };

  /** Who to ask instead: whoever holds the first responsibility the lists name, else the owner. */
  const helper = (records: readonly ResolvedRecord[]): string => {
    for (const { audience } of records) {
      if (typeof audience === "string") continue;
      for (const id of audience.responsibilities ?? []) {
        const person =
          company === undefined ? undefined : responsible(company, id as Responsibility);
        if (person !== undefined) return person.name;
      }
    }
    return "The owner of the office";
  };

  const judge = async (tool: ToolDeclaration | undefined, call: SenderCall): Promise<Verdict> => {
    const records = shownBy(tool);
    if (tool === undefined || records.length === 0) return { kind: "unchecked" };
    const asker = await sender({ conversationId: call.conversationId, taskId: call.taskId });
    const person = askerOf(asker, company);
    if (person === undefined && asker?.origin === "external") return { kind: "unchecked" };
    const closed = records.filter((record) => !inAudience(record.audience, person));
    const labels = joined((closed.length > 0 ? closed : records).map((record) => record.label));
    if (person === undefined) {
      return {
        kind: "refused",
        block: `Not shown: the office does not know who is asking, and ${labels} are only for people it knows. ${helper(records)} can help. Say so, and nothing about what the records hold.`,
      };
    }
    const listed = closed.length === 0;
    if (listed || tool.own === true || tool.anyoneMayAsk === true) {
      const lists = options.records();
      const open = recordsShown(tool).filter((name) => {
        const record = lists[name];
        return record !== undefined && inAudience(record.audience, person);
      });
      return { kind: "allowed", scope: { listed, open, person } };
    }
    return {
      kind: "refused",
      block: `Not shown: ${labels} are not open to the person asking. ${helper(closed)} can help. Say so, and nothing about what the records hold.`,
    };
  };

  const hidden = (tool: ToolDeclaration | undefined) => {
    const records = shownBy(tool);
    const labels = joined(records.map((record) => record.label));
    const open =
      tool?.own === true
        ? `only their own ${labels} are open to the person asking`
        : `${labels} are not open to the person asking`;
    return `${open}. ${helper(records)} can help.`;
  };

  /**
   * What an approval's asker may see. Its own words are kept from anyone not on the list, with `own`
   * too: they come before the tool has checked whose record it is.
   */
  const scopeFor = async (name: string, call: SenderCall): Promise<RecordScope | undefined> => {
    const verdict = await judge(tools.get(name), call);
    return verdict.kind === "allowed" ? verdict.scope : undefined;
  };

  const beforeTool: ToolHooks["beforeTool"] = async (call, api, context) => {
    const tool = called(call);
    const changed = {
      block: `Not done: what the person asking may see changed while this waited. ${hidden(tool)}`,
    };
    const verdict = await judge(tool, api);
    if (verdict.kind === "refused") return { block: verdict.block };
    if (verdict.kind === "unchecked") {
      // Someone the office knew when this began, and now does not, is no ordinary outside sender.
      const known = recordsShown(tool).length > 0 && (await scopeOf(api, call.id, context));
      return known ? changed : undefined;
    }
    // The first answer stands for the tool and for `afterTool`, which run in this same task.
    const pinned = await api.memo<StoredScope>(scopeMemo(call.id), stored(verdict.scope), context);
    const lost = pinned.open?.some((name) => !verdict.scope.open.includes(name)) === true;
    return lost || (pinned.listed && !verdict.scope.listed) ? changed : undefined;
  };
  const gated = new Set(manifest.approvals.map((approval) => approval.tool));

  return {
    recheck: hook(ToolTask, {
      beforeTool: (call, api, context) =>
        gated.has(call.name) ? beforeTool(call, api, context) : undefined,
    }),
    hook: hook(ToolTask, {
      beforeTool,
      afterTool: async (call, result, api, context) => {
        const tool = called(call);
        if (tool?.anyoneMayAsk !== true) return undefined;
        const scope = await scopeOf(api, call.id, context);
        return isBrief(tool, scope) ? shortened(result, hidden(tool)) : undefined;
      },
    }),
    facts(name, reader) {
      const guarded: ApprovalFactsReader = async (args, context, call) => {
        const scope = await scopeFor(name, call);
        try {
          return await reader(args, context, scope === undefined ? call : { ...call, scope });
        } catch (error) {
          context.abortSignal?.throwIfAborted();
          if (scope?.listed !== false || error instanceof AskerMayKnowError) throw error;
          throw new Error(`Not done. The reason is not shown: ${hidden(tools.get(name))}`);
        }
      };
      return reader.fields === undefined
        ? guarded
        : Object.assign(guarded, { fields: reader.fields });
    },
    declined(name, handler) {
      return async (args, declined, context) => {
        const kept = (await scopeFor(name, declined))?.listed === false;
        try {
          const said = await handler(args, declined, context);
          return kept ? undefined : said;
        } catch (error) {
          context.abortSignal?.throwIfAborted();
          if (!kept) throw error;
          throw new Error("the reason is not open to the person asking");
        }
      };
    },
  };
}

/**
 * Which kinds of record a call's result gave the agent, for a host that keeps what it writes next from
 * people who may not see them. Empty for an everyday record, a short answer, and a call that never ran.
 *
 * A blocked call counts when its asker is on the list, or may see their own: an approval that could not
 * be asked for says why in full to them. An outside sender the role's own guards let through counts too.
 */
export async function recordsGiven(
  manifest: Pick<AgentManifest, "tools">,
  call: ToolCallLike & { readonly id: string },
  result: ToolExecutionResult,
  api: HookApi,
  context: HookContext,
): Promise<readonly string[]> {
  const tool = asCalled(
    manifest.tools.find(({ name }) => name === call.name),
    call,
  );
  const shown = recordsShown(tool);
  if (tool === undefined || shown.length === 0) return [];
  const scope = await scopeOf(api, call.id, context);
  if (isBrief(tool, scope)) return [];
  const notRun = (result.diagnostics ?? []).some(({ code }) => NOT_RUN.has(code ?? ""));
  // With `own`, a facts reader may have told the person asking why, whether or not they are listed.
  const told = scope?.listed === true || (tool.own === true && scope !== undefined);
  return notRun && !told ? [] : shown;
}

/** Whether this call's answer is the short one: anyone may ask for it, and they are not on the list. */
function isBrief(
  tool: ToolDeclaration | undefined,
  scope: Pick<RecordScope, "listed"> | undefined,
): boolean {
  return tool?.anyoneMayAsk === true && scope?.listed === false;
}

/** What the check reads of a tool call. */
type ToolCallLike = { readonly name: string; readonly arguments: unknown };

/** The tool as this call uses it: asked for a section that shows a record, it shows that one too. */
function asCalled(
  tool: ToolDeclaration | undefined,
  call: ToolCallLike,
): ToolDeclaration | undefined {
  if (tool?.sections === undefined) return tool;
  const { section } = (call.arguments ?? {}) as { readonly section?: unknown };
  if (typeof section !== "string" || !Object.hasOwn(tool.sections, section)) return tool;
  return { ...tool, shows: [...recordsShown(tool), tool.sections[section] as string] };
}

/** The records a tool's declaration says it shows: none for everyday (`office`) or public ones. */
export function recordsShown(tool: ToolDeclaration | undefined): readonly string[] {
  const shows = tool?.shows;
  if (shows === undefined || shows === "office" || shows === "anyone") return [];
  return typeof shows === "string" ? [shows] : shows;
}

function scopeOf(api: HookApi, callId: string, context: HookContext) {
  return api.memo<StoredScope>(scopeMemo(callId), context);
}

function stored({ listed, open, person }: RecordScope): StoredScope {
  return {
    listed,
    open: [...open],
    person: {
      id: person.id,
      owner: person.owner,
      departments: [...person.departments],
      responsibilities: [...person.responsibilities],
    },
  };
}

/** The result with everything the tool said replaced, `details` included, and its spend kept. */
function shortened(result: ToolExecutionResult, hidden: string): ToolExecutionResult | undefined {
  const codes = (result.diagnostics ?? []).map((diagnostic) => diagnostic.code ?? "");
  if (codes.some((code) => NOT_RUN.has(code))) return undefined;
  const { details, isError, usage, control } = result;
  const said =
    details !== null && typeof details === "object" && !Array.isArray(details) ? details : {};
  const brief = said[BRIEF_DETAIL];
  const outcome = codes.some((code) => CUT_OFF.has(code))
    ? "This was cut off, so it may or may not have been done; check before asking again."
    : isError === true
      ? "Not done."
      : "Done.";
  return {
    ...textResult(
      typeof brief === "string" ? brief : `${outcome} The details are not shown: ${hidden}`,
    ),
    details:
      typeof brief === "string" && typeof said.found === "boolean" ? { found: said.found } : {},
    ...(isError === undefined ? {} : { isError }),
    ...(usage === undefined ? {} : { usage }),
    ...(control === undefined ? {} : { control }),
  };
}

function joined(labels: readonly string[]): string {
  return new Intl.ListFormat("en", { type: "conjunction" }).format(labels);
}
