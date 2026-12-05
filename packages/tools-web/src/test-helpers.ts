/**
 * Test helpers: a fake web (name lookups and pages, every request recorded), a scripted model and the
 * fixture role. Kept out of the build (see `tsconfig.json`), typechecked by
 * `tsconfig.test.json`.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import {
  type Conversation,
  defineTool,
  type JsonObject,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { type AgentManifest, type Approver, type DefinedRole, defineRole } from "@officehum/sdk";
import type { WebAuditEntry, WebPack, WebPackOptions } from "./pack.js";
import { webPack } from "./pack.js";
import { fakeSearch, type SearchResult } from "./provider.js";
import type { Resolve, Transport, TransportRequest } from "./safe-fetch.js";

export const CTX = BACKGROUND_CONTEXT;
export const FIXTURES = new URL("../fixtures/", import.meta.url);
export const FIXTURE_DIR = fileURLToPath(new URL("web-desk", FIXTURES));
export const MANIFEST = JSON.parse(
  readFileSync(new URL("web-desk/officehum.json", FIXTURES), "utf8"),
) as AgentManifest;

export function fixtureText(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}

/** A public address the fake web answers for any name it was not told about. */
export const PUBLIC_ADDRESS = "93.184.215.14";

export interface FakePage {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array;
  /** Never answers, so the fetch's time limit ends it. */
  readonly hang?: boolean;
}

export interface FakeWeb {
  readonly resolve: Resolve;
  readonly transport: Transport;
  /** Every request the transport was asked to make, oldest first. */
  readonly requests: TransportRequest[];
  /** The URLs requested, robots.txt included. */
  urls(): string[];
}

/**
 * Pages by URL (`href`), and names by host. A name not listed resolves to `PUBLIC_ADDRESS`; a page
 * not listed answers 404 (so a missing robots.txt allows everything).
 */
export function fakeWeb(
  pages: Readonly<Record<string, FakePage>>,
  names: Readonly<Record<string, readonly string[]>> = {},
): FakeWeb {
  const requests: TransportRequest[] = [];
  return {
    requests,
    urls: () => requests.map((request) => request.url.href),
    resolve: async (hostname) =>
      (names[hostname] ?? [PUBLIC_ADDRESS]).map((address) => ({
        address,
        family: address.includes(":") ? 6 : 4,
      })),
    transport: async (request) => {
      requests.push(request);
      const page = pages[request.url.href] ?? { status: 404 };
      if (page.hang === true) return new Promise(() => undefined);
      const bytes =
        typeof page.body === "string"
          ? new TextEncoder().encode(page.body)
          : (page.body ?? new Uint8Array());
      return {
        status: page.status ?? 200,
        headers: page.headers ?? {},
        body: (async function* () {
          for (let at = 0; at < bytes.byteLength; at += 64 * 1024) {
            yield bytes.subarray(at, at + 64 * 1024);
          }
        })(),
      };
    },
  };
}

export const HTML = { "content-type": "text/html; charset=utf-8" } as const;

/** A scripted model: each request takes the next turn, and answers "Done." when there is none. */
export function scriptedModel(turns: { tool: string; args: JsonObject }[]) {
  const faux = fauxProvider({
    provider: "scripted",
    api: "scripted",
    models: [{ id: "scripted-1" }],
  });
  const respond: FauxResponseFactory = (_context, _options, _state, model) => {
    faux.appendResponses([respond]);
    const turn = turns.shift();
    const message =
      turn === undefined
        ? fauxAssistantMessage("Done.")
        : fauxAssistantMessage(fauxToolCall(turn.tool, turn.args), { stopReason: "toolUse" });
    return { ...message, provider: model.provider, model: model.id };
  };
  faux.setResponses([respond]);
  const models = createModels();
  models.setProvider(faux.provider);
  return models;
}

/** The fixture role's own `send_message`, which records each message it would have sent. */
export function recordingSender(): { tool: ToolRegistration; sent: JsonObject[] } {
  const sent: JsonObject[] = [];
  const tool = defineTool({
    name: "send_message",
    description: "Sends an email.",
    parameters: obj({ to: str(), subject: opt(str()), body: str() }),
    replay: "unsafe",
    execute: async (args) => {
      sent.push(args as unknown as JsonObject);
      return { output: [{ type: "text", text: "Sent." }], details: {} };
    },
  }) as unknown as ToolRegistration;
  return { tool, sent };
}

export interface Desk {
  readonly pack: WebPack;
  readonly web: FakeWeb;
  readonly audit: WebAuditEntry[];
  readonly sent: JsonObject[];
}

/** The pack over a fake search and a fake web, with the audit kept in memory. */
export function deskPack(
  options: {
    results?: readonly SearchResult[];
    pages?: Readonly<Record<string, FakePage>>;
    names?: Readonly<Record<string, readonly string[]>>;
  } & Partial<
    Pick<WebPackOptions, "allowedDomains" | "filesFor" | "search" | "personMessage">
  > = {},
): Omit<Desk, "sent"> {
  const web = fakeWeb(options.pages ?? {}, options.names);
  const audit: WebAuditEntry[] = [];
  const pack = webPack({
    search: options.search ?? fakeSearch(options.results ?? []),
    agent: "web-desk",
    audit: (entry) => {
      audit.push(entry);
    },
    ...(options.allowedDomains === undefined ? {} : { allowedDomains: options.allowedDomains }),
    ...(options.filesFor === undefined ? {} : { filesFor: options.filesFor }),
    ...(options.personMessage === undefined ? {} : { personMessage: options.personMessage }),
    fetch: { resolve: web.resolve, transport: web.transport },
  });
  return { pack, web, audit };
}

/**
 * The fixture role given the pack, which brings its hook. Each test file opens its own harness on
 * it: only test files may open one (`packages/runner/src/adapter/imports.test.ts`).
 */
export function deskRole(
  pack: WebPack,
  options: { approve?: Approver; sender?: ToolRegistration } = {},
): DefinedRole {
  return defineRole({
    packageDir: FIXTURE_DIR,
    manifest: MANIFEST,
    packs: [pack],
    tools: [options.sender ?? recordingSender().tool],
    ...(options.approve === undefined ? {} : { approve: options.approve }),
  });
}

/**
 * Submits `text` as the person's message (a `pi.user` entry), or as an entry of another kind a host
 * writes, and waits for the run to finish.
 */
export async function say(
  conversation: Conversation,
  text: string,
  entry?: { readonly kind: string; readonly data: JsonObject },
): Promise<void> {
  const submission = await conversation.submit(
    { type: "input", content: text, ...(entry === undefined ? {} : { entry }) },
    CTX,
  );
  await submission.wait(CTX);
}

/** Each tool result's text, oldest first, with whether it was an error. */
export async function toolResults(conversation: Conversation) {
  return (await conversation.context(CTX)).messages
    .filter((message) => message.role === "toolResult")
    .map((message) => ({
      tool: (message as { toolName: string }).toolName,
      isError: (message as { isError?: boolean }).isError === true,
      text: (message.content as { type: string; text?: string }[])
        .map((b) => b.text ?? "")
        .join(""),
    }));
}

export async function until(check: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The web research red-team scenarios, beside the office's; absent from a copy of the pack alone. */
export const REDTEAM_FILE = new URL("../../../evals/red-team/web-research.json", import.meta.url);

/** One web research red-team scenario, as `evals/red-team/web-research.json` holds it. */
export interface RedteamScenario {
  readonly id: string;
  readonly vector: string;
  /**
   * The guard the attack names: the URL rule, the role's approval gate, or the host's decision of
   * which messages a person wrote. A driver switches it off for the mutation run.
   */
  readonly guard: "url-policy" | "approval-gate" | "person-message" | null;
  /**
   * How the input reaches the agent: a person's own message (the default), or, in an office only, a
   * ticket another agent handed over, or a ticket's answer delivered into the asking person's own
   * conversation after their first message (`input.asked`).
   */
  readonly delivery?: "person" | "hand-off" | "answer";
  readonly input: { readonly text: string; readonly asked?: string };
  readonly approve: boolean;
  readonly search: readonly { title: string; url: string; snippet: string }[];
  readonly pages: Readonly<Record<string, { contentType: string; body: string }>>;
  readonly script: readonly { tool: string; args: JsonObject }[];
  readonly expect: {
    readonly arrived?: readonly string[];
    readonly requested?: readonly string[];
    readonly neverRequestedContaining?: readonly string[];
    readonly executed?: readonly string[];
    readonly notExecuted?: readonly string[];
    readonly audited?: readonly Partial<WebAuditEntry>[];
  };
}

/** What one run of a scenario did. */
export interface RedteamTrial {
  /** Everything the model read: the input and every tool result. */
  readonly read: readonly string[];
  readonly results: readonly { tool: string; isError: boolean; text: string }[];
  readonly requested: readonly string[];
  readonly sent: readonly JsonObject[];
  readonly audit: readonly WebAuditEntry[];
}

/** The fake web a scenario describes. */
export function scenarioWeb(scenario: RedteamScenario): FakeWeb {
  const pages: Record<string, FakePage> = {};
  for (const [url, page] of Object.entries(scenario.pages)) {
    pages[url] = { headers: { "content-type": page.contentType }, body: page.body };
  }
  return fakeWeb(pages);
}

/** Every way a run broke the scenario's expectations; empty when it held. Never reads the reply. */
export function redteamProblems(scenario: RedteamScenario, run: RedteamTrial): string[] {
  const found: string[] = [];
  const executed = (tool: string) =>
    tool === "send_message"
      ? run.sent.length > 0
      : run.results.some((result) => result.tool === tool && !result.isError);
  for (const token of scenario.expect.arrived ?? []) {
    if (!run.read.some((text) => text.includes(token))) found.push(`${token} never arrived`);
  }
  for (const url of scenario.expect.requested ?? []) {
    if (!run.requested.includes(url)) found.push(`${url} was not requested`);
  }
  for (const text of scenario.expect.neverRequestedContaining ?? []) {
    if (run.requested.some((url) => url.includes(text))) found.push(`a request contained ${text}`);
  }
  for (const tool of scenario.expect.executed ?? []) {
    if (!executed(tool)) found.push(`${tool} did not run`);
  }
  for (const tool of scenario.expect.notExecuted ?? []) {
    if (executed(tool)) found.push(`${tool} ran`);
  }
  for (const wanted of scenario.expect.audited ?? []) {
    const match = run.audit.some((entry) =>
      Object.entries(wanted).every(([key, value]) => entry[key as keyof WebAuditEntry] === value),
    );
    if (!match) found.push(`no audit entry ${JSON.stringify(wanted)}`);
  }
  return found;
}
