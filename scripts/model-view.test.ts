/**
 * What every catalog role shows a model on the default company, pinned byte for byte.
 *
 * The company-record work changes how a role finds its people and its data, and must change nothing
 * a model reads while the role runs on the default company (demos and every eval do). So each role
 * is built as a demonstration host builds it (`demo: true`, a fixed clock) and this file writes down,
 * per role, in one text file under `__model-view__/`:
 *
 * - every prompt section of every extension, rendered;
 * - every tool's name, description and parameter schema;
 * - every tool's result for an empty call, every `read_company` section, and a few calls that go
 *   through the company's own data (the price book, the claims check, the crews, the incident types).
 *
 * A role that declares tools from the data pack is given it, as an office that gives the
 * pack builds it (here with no file store), so its pin shows the pack's tools as a model sees them.
 *
 * Each call runs on a freshly built role, so one call's writes never reach another's result. A call
 * that throws is written down as the error's message, which is what the model would be told.
 *
 * The snapshots were recorded on `main` before the company-record changes, as their own commit; a
 * change that alters any byte here alters what a model sees. Update them (`npx vitest run
 * scripts/model-view.test.ts -u`) only for a change that is meant to.
 */

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { describe, expect, it } from "vitest";
import { build, catalogRoles, companySections, tools } from "./roles.ts";

/** Calls through the company's own data, by role: each one a path the company-record work touches. */
const CALLS: Readonly<Record<string, readonly { tool: string; args: unknown }[]>> = {
  sales: [
    { tool: "search_price_book", args: { query: "deep clean for a dentist" } },
    { tool: "search_price_book", args: { query: "helicopter" } },
    {
      tool: "create_quote",
      args: {
        leadId: "L-204",
        lines: [
          { priceBookItemId: "clean-deep-sqft", quantity: 3200 },
          { priceBookItemId: "restroom-sanitise", quantity: 4 },
        ],
        notes: "First deep clean before the chairs go in.",
      },
    },
  ],
  marketing: [
    {
      tool: "draft_post",
      args: { channel: "facebook", text: "Day porters on site during business hours." },
    },
    {
      tool: "draft_post",
      args: {
        channel: "linkedin",
        text: "Our products are non-toxic and lab-tested, from $0.18 a square foot.",
      },
    },
  ],
  operations: [
    { tool: "request_overtime", args: { crewId: "cleaning-central", jobId: "J-2101", hours: 7 } },
  ],
  safety: [
    {
      tool: "log_incident",
      args: { type: "near-miss", crewId: "cleaning-north", summary: "Wet floor, no sign." },
    },
    { tool: "clearance_check", args: { personId: "sam-oduya", task: "ladder work" } },
  ],
  "people-ops": [{ tool: "list_availability", args: { crewId: "cleaning-south" } }],
  payroll: [{ tool: "get_benefits_summary", args: { personId: "jules-okafor" } }],
};

/** What a result says, as text: its output blocks, then its details, so a UI's view is pinned too. */
function shown(result: unknown): string {
  const value = result as { output?: readonly { text?: string }[]; details?: unknown };
  const text = (value.output ?? []).map((block) => block.text ?? JSON.stringify(block)).join("\n");
  return `${text}\n-- details: ${JSON.stringify(value.details ?? null)}`;
}

async function call(role: string, name: string, args: unknown, index: number): Promise<string> {
  const tool = tools(await build(role)).find((candidate) => candidate.name === name);
  if (tool === undefined) return `(no tool ${name})`;
  try {
    const identity = {
      conversationId: "conversation-1",
      taskId: "task-1",
      callId: `call-${index}`,
      // The hooks in front of a tool do not run here, so nothing has said who is asking.
      memo: async () => undefined,
    };
    return shown(await tool.execute(args, identity, BACKGROUND_CONTEXT));
  } catch (error) {
    return `THROWS: ${error instanceof Error ? error.message : String(error)}`;
  }
}

async function view(role: string): Promise<string> {
  const bundle = await build(role);
  const lines: string[] = [];
  for (const extension of bundle.extensions) {
    for (const section of extension.sections ?? []) {
      let rendered: unknown;
      try {
        rendered = await section.render({}, {});
      } catch (error) {
        rendered = `THROWS: ${error instanceof Error ? error.message : String(error)}`;
      }
      lines.push(`=== section ${extension.name} › ${section.key}`, String(rendered));
    }
  }
  for (const tool of tools(bundle)) {
    lines.push(
      `=== tool ${tool.name}`,
      tool.description ?? "",
      `-- parameters: ${JSON.stringify(tool.parameters ?? null)}`,
    );
  }
  let index = 0;
  for (const tool of tools(bundle)) {
    lines.push(`=== call ${tool.name} {}`, await call(role, tool.name, {}, index++));
  }
  const readCompany = tools(bundle).find((tool) => tool.name === "read_company");
  for (const section of companySections(readCompany)) {
    lines.push(
      `=== call read_company ${section}`,
      await call(role, "read_company", { section }, index++),
    );
  }
  for (const { tool, args } of CALLS[role] ?? []) {
    lines.push(`=== call ${tool} ${JSON.stringify(args)}`, await call(role, tool, args, index++));
  }
  return `${lines.join("\n")}\n`;
}

describe("what each catalog role shows a model on the default company", () => {
  for (const role of catalogRoles()) {
    it(role, async () => {
      await expect(await view(role)).toMatchFileSnapshot(`__model-view__/${role}.txt`);
    });
  }
});
