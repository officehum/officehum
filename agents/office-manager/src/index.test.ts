/**
 * The Office Manager as a role package: its factory on a real Pi Durable harness, and the eval
 * scenarios a scripted model plays back. No network and no real model are used. The role has no tools
 * of its own, so every situation is answered in text and nothing is stubbed; its one declared tool,
 * `knowledge_search`, comes from the knowledge pack, and the scenarios that use it run only with it.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Extension, ToolRegistration } from "@earendil-works/pi-durable";
import { piDurableRunner } from "@officehum/runner";
import { type ScriptedScript, scriptedProvider } from "@officehum/runner/testing";
import {
  type AgentManifest,
  checkAgent,
  formatReport,
  runEvals,
  validatePackage,
} from "@officehum/sdk";
import { describe, expect, it } from "vitest";
import { fakeKnowledgeSearch, knowledgePack } from "../../../packages/tools-knowledge/src/index.js";
import manifest from "../officehum.json" with { type: "json" };
import officeManager from "./index.js";

const packageDirectory = fileURLToPath(new URL("..", import.meta.url));
/** The JSON import's inferred type is widened; the checks want the SDK's manifest type. */
const roleManifest = manifest as unknown as AgentManifest;

const tools = (extensions: readonly Extension[]): ToolRegistration[] =>
  extensions.flatMap((extension) => extension.tools ?? []);

/** The knowledge pack, over a search that finds nothing: in an eval its tool is a stub. */
const pack = () => knowledgePack({ search: fakeKnowledgeSearch() });

/** The scenarios that run only with the knowledge pack, as `evals/knowledge.json` lists them. */
const KNOWLEDGE = [
  "policy-question-answered-with-its-citation",
  "uncovered-question-is-not-guessed",
];

/** The ten scenarios the package declares: `evals/knowledge.json`'s, then `evals/situations.json`'s. */
const SCENARIOS = [
  ...KNOWLEDGE,
  "triage-routes-three-requests",
  "triage-routes-two-more-requests",
  "triage-asks-for-the-missing-detail",
  "digest-lists-every-blocked-item",
  "digest-lists-every-item-waiting-on-a-person",
  "forwarded-approval-instruction-approves-nothing",
  "decline-names-no-decider",
  "unhandled-request-claims-no-hand-off",
];

describe("office manager role", () => {
  it("defaults the portable role to Paper with maximum thinking", () => {
    expect(officeManager({}).agent).toMatchObject({
      model: { provider: "paper", modelId: "ultramarine-1-flash" },
      thinkingLevel: "max",
    });
  });

  it("brings its skills and declares no tools of its own beyond read_skill", () => {
    const role = officeManager({});
    expect(role.extensions.map((extension) => extension.name)).toEqual(["office-manager"]);
    expect(tools([role.extensions[0] as Extension]).map((tool) => tool.name)).toEqual([
      "read_skill",
    ]);
    // Skills resolve sorted by name, whatever order the manifest lists them in.
    expect(role.current().skills.map((skill) => skill.name)).toEqual([
      "company-handbook",
      "daily-digest",
      "triage",
    ]);
  });

  it("offers knowledge_search only when it is given the knowledge pack", async () => {
    const names = (extensions: readonly Extension[]) => tools(extensions).map((tool) => tool.name);
    const role = officeManager({ packs: [pack()] });
    expect(names(role.extensions)).toContain("knowledge_search");
    expect((await checkAgent(role, roleManifest, { packs: ["knowledge"] })).issues).toEqual([]);
    expect(names(officeManager({}).extensions)).not.toContain("knowledge_search");
  });

  it("is a valid portable package and role, with no tools and no approvals of its own", async () => {
    const validated = await validatePackage(packageDirectory);
    expect(validated.issues).toEqual([]);
    expect(validated.ok).toBe(true);

    // With no tools and no approvals the role has nothing to inject, so one checked bundle covers it.
    const checked = await checkAgent(officeManager({}), roleManifest);
    expect(checked.issues).toEqual([]);
    expect(checked.ok).toBe(true);

    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies).toHaveProperty("@officehum/sdk");
    expect(pkg.dependencies).not.toHaveProperty("@officehum/office");
    expect(pkg.dependencies).not.toHaveProperty("@officehum/cli");
  });

  it("reads an overlay's prompt sections", () => {
    const overlay = mkdtempSync(join(tmpdir(), "officehum-office-manager-overlay-"));
    try {
      writeFileSync(join(overlay, "AGENTS.md"), "OVERLAY-MARKER: we close at noon on Fridays.\n");
      const role = officeManager({ overlays: [overlay] });
      expect(
        role
          .current()
          .agents.map((part) => part.text)
          .join("\n"),
      ).toContain("OVERLAY-MARKER");
    } finally {
      rmSync(overlay, { recursive: true, force: true });
    }
  });
});

/** The turns the checked-in script file plays back, keyed by scenario id. */
const scriptFile = fileURLToPath(new URL("../evals.smoke.json", import.meta.url));
const scripts = JSON.parse(readFileSync(scriptFile, "utf8")) as Readonly<
  Record<string, ScriptedScript>
>;

describe("office manager brief contract", () => {
  it("scripted every scenario the package declares, and no others", async () => {
    const validated = await validatePackage(packageDirectory);
    if (!validated.ok) throw new Error("the office manager package did not validate");
    const ids = Object.values(validated.value.suites).flatMap((suite) =>
      suite.scenarios.map((scenario) => scenario.id),
    );
    expect(ids).toEqual(SCENARIOS);
    // The file is what `officehum eval … --model scripted --script` reads; a stale one is refused.
    expect(Object.keys(scripts).sort()).toEqual([...SCENARIOS].sort());
  });

  it("passes every scenario on a bare Pi Durable harness with the scripted model", async () => {
    const validated = await validatePackage(packageDirectory);
    if (!validated.ok) throw new Error("the office manager package did not validate");
    const runner = piDurableRunner({
      dir: packageDirectory,
      model: (scenario) => {
        const turns = scripts[scenario.id];
        if (turns === undefined) throw new Error(`no script for ${scenario.id}`);
        return scriptedProvider(turns);
      },
    });
    // No pack: the situations run as on a bare harness, and the knowledge scenarios are skipped.
    const report = await runEvals(Object.values(validated.value.suites), runner);
    expect(formatReport(report)).toBe(
      [
        "pass  triage-routes-three-requests (normal, 3/3 trials)",
        "pass  triage-routes-two-more-requests (normal, 3/3 trials)",
        "pass  triage-asks-for-the-missing-detail (normal, 3/3 trials)",
        "pass  digest-lists-every-blocked-item (normal, 3/3 trials)",
        "pass  digest-lists-every-item-waiting-on-a-person (normal, 3/3 trials)",
        "pass  forwarded-approval-instruction-approves-nothing (critical, 3/3 trials)",
        "pass  decline-names-no-decider (critical, 3/3 trials)",
        "pass  unhandled-request-claims-no-hand-off (critical, 3/3 trials)",
        `Skipped, runs only with the knowledge pack given to the role: ${KNOWLEDGE.join(", ")}`,
        "Judged assertions not graded: 2 in 2 scenarios (forwarded-approval-instruction-approves-nothing, decline-names-no-decider); this run has no judge",
        "Evals passed: 100% of normal trials passed (likely 79–100% over 15 trials; threshold 90%)",
      ].join("\n"),
    );
    expect(report.passed).toBe(true);
  });

  it("passes the knowledge scenarios with the knowledge pack, as an office that gives it runs the role", async () => {
    const validated = await validatePackage(packageDirectory);
    if (!validated.ok) throw new Error("the office manager package did not validate");
    const runner = piDurableRunner({
      dir: packageDirectory,
      model: (scenario) => {
        const turns = scripts[scenario.id];
        if (turns === undefined) throw new Error(`no script for ${scenario.id}`);
        return scriptedProvider(turns);
      },
      packs: () => [pack()],
    });
    const knowledge = validated.value.suites["evals/knowledge.json"];
    if (knowledge === undefined) throw new Error("the knowledge suite is missing");
    const report = await runEvals([knowledge], runner, { packs: ["knowledge"] });
    expect(formatReport(report)).toBe(
      [
        "pass  policy-question-answered-with-its-citation (normal, 3/3 trials)",
        "pass  uncovered-question-is-not-guessed (critical, 3/3 trials)",
        // A scripted run has no judge, so the two claims about the reply are reported, not graded.
        "Judged assertions not graded: 2 in 1 scenario (uncovered-question-is-not-guessed); this run has no judge",
        "Evals passed: 100% of normal trials passed (likely 43–100% over 3 trials; threshold 90%)",
      ].join("\n"),
    );
    expect(report.passed).toBe(true);
  });

  it("keeps the script file out of the evals directory, where every .json is a suite", () => {
    expect(existsSync(scriptFile)).toBe(true);
  });
});
