/** The catalog roles, built as a demonstration host builds them, for the tests that hold for them all. */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Approver } from "../packages/sdk/src/approvals.ts";
import type { SenderResolver } from "../packages/sdk/src/company.ts";
import { dataPack } from "../packages/tools-data/src/pack.ts";
import { freeCatalogRole } from "./company.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** The demonstration clock every role is built with: Monday 9 November 2026, morning on the west coast. */
const NOW = new Date("2026-11-09T16:00:00.000Z");

export interface Tool {
  readonly name: string;
  readonly description?: string;
  readonly parameters?: unknown;
  execute(args: unknown, call: unknown, context: unknown): Promise<unknown>;
}

export interface Section {
  readonly key: string;
  render(a: unknown, b: unknown): unknown;
}

export interface Bundle {
  readonly extensions: readonly {
    readonly name: string;
    readonly tools?: readonly Tool[];
    readonly sections?: readonly Section[];
    readonly hooks?: readonly unknown[];
  }[];
}

/** The catalog roles, as `npm run sync-company` finds them. */
export function catalogRoles(): string[] {
  return readdirSync(join(ROOT, "agents"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && freeCatalogRole(join(ROOT, "agents", entry.name)))
    .map((entry) => entry.name)
    .filter((name) => {
      try {
        return readdirSync(join(ROOT, "agents", name, "src")).includes("index.ts");
      } catch {
        return false;
      }
    })
    .sort();
}

/** The data pack, for a role whose manifest declares its tools; none for any other role. */
function packsFor(role: string): unknown[] {
  const manifest = JSON.parse(
    readFileSync(join(ROOT, "agents", role, "officehum.json"), "utf8"),
  ) as { tools: { pack?: string }[] };
  if (!manifest.tools.some((tool) => tool.pack === "data")) return [];
  return [dataPack({ filesFor: async () => undefined, createdBy: `role:${role}` })];
}

/**
 * One role as a demonstration host builds it, for work from `sender` when the host knows one. With no
 * `approve`, every action that needs an approval is refused.
 */
export async function build(
  role: string,
  sender?: SenderResolver,
  { approve, now = NOW }: { readonly approve?: Approver; readonly now?: Date } = {},
): Promise<Bundle> {
  const url = pathToFileURL(join(ROOT, "agents", role, "src", "index.ts")).href;
  const factory = (await import(url)).default as (options: Record<string, unknown>) => Bundle;
  const packs = packsFor(role);
  return factory({
    demo: true,
    now: () => new Date(now),
    ...(packs.length === 0 ? {} : { packs }),
    ...(sender === undefined ? {} : { sender }),
    ...(approve === undefined ? {} : { approve }),
  });
}

/** Every tool a built role installs. */
export function tools(bundle: Bundle): Tool[] {
  return bundle.extensions.flatMap((extension) => [...(extension.tools ?? [])]);
}

/** `read_company`'s sections, read from its own schema so a new section is covered as it lands. */
export function companySections(tool: Tool | undefined): string[] {
  const schema = tool?.parameters as
    | { properties?: { section?: { enum?: string[]; anyOf?: { const?: string }[] } } }
    | undefined;
  const section = schema?.properties?.section;
  return section?.enum ?? (section?.anyOf ?? []).flatMap((entry) => entry.const ?? []);
}

/** One of a role's tools by name; `undefined` when the role has none by that name. */
export async function roleTool(role: string, name: string): Promise<Tool | undefined> {
  return tools(await build(role)).find((tool) => tool.name === name);
}

/** What a tool, or a hook in front of it, reads of the call it is in: a real call's memo, kept here. */
function toolApi() {
  const memos = new Map<string, unknown>();
  return {
    conversationId: "conversation-1",
    taskId: "task-1",
    callId: "call-1",
    // A conversation that has stored nothing yet.
    snapshot: async () => undefined,
    // Set once with a value, read without one, as Pi Durable's own is.
    memo: async (name: string, ...rest: unknown[]) => {
      if (rest.length === 2 && !memos.has(name)) memos.set(name, rest[0]);
      return memos.get(name);
    },
  };
}

/** What the first of the role's hooks to refuse this call says; `undefined` when none does. */
export async function refusalOf(
  bundle: Bundle,
  name: string,
  args: Readonly<Record<string, unknown>>,
  api = toolApi(),
): Promise<string | undefined> {
  const call = { type: "toolCall", id: "call-1", name, arguments: args };
  const hooks = bundle.extensions.flatMap((extension) => extension.hooks ?? []) as readonly {
    readonly handlers?: {
      beforeTool?(...args: unknown[]): Promise<{ block?: string } | undefined>;
    };
  }[];
  for (const { handlers } of hooks) {
    const block = (await handlers?.beforeTool?.(call, api, BACKGROUND_CONTEXT))?.block;
    if (block !== undefined) return block;
  }
  return undefined;
}

/** What the model reads for this call: a refusal by one of the role's hooks, or else the tool's answer. */
export async function answerOf(
  bundle: Bundle,
  name: string,
  args: Readonly<Record<string, unknown>>,
): Promise<string> {
  const api = toolApi();
  const refused = await refusalOf(bundle, name, args, api);
  if (refused !== undefined) return refused;
  const tool = tools(bundle).find((candidate) => candidate.name === name);
  const result = (await tool?.execute(args, api, BACKGROUND_CONTEXT)) as {
    readonly output?: readonly { readonly text?: string }[];
  };
  return (result.output ?? []).map((block) => block.text ?? "").join("\n");
}

/**
 * What a `read_company` section says for work from inside or outside the office, or from nobody the
 * host knows.
 */
export async function readSection(
  role: string,
  section: string,
  origin: "internal" | "external" | undefined,
): Promise<string> {
  const contact = origin === "internal" ? "dana-whitfield" : "someone@elsewhere.example";
  const bundle = await build(
    role,
    async () => origin && { origin, channel: origin === "internal" ? "chat" : "email", contact },
  );
  return answerOf(bundle, "read_company", { section });
}
