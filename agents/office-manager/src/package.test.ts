import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AgentManifest,
  checkFourLayers,
  validateManifest,
  validatePackage,
} from "@officehum/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { companyFactLeaks } from "../../../scripts/company-fact-guard.js";
import manifest from "../officehum.json" with { type: "json" };

const temps: string[] = [];
afterEach(() => {
  for (const directory of temps.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const packageDirectory = fileURLToPath(new URL("..", import.meta.url));
/** The JSON import's inferred type is widened; the checks want the SDK's manifest type. */
const roleManifest = manifest as unknown as AgentManifest;

/**
 * The knowledge scenarios, which run only with the knowledge pack, then the brief's situations: the
 * five routing requests (three in one triage note, two in another), the missing detail, the blocked
 * items and the items waiting on a person in a digest, and the forwarded instruction. The role has no
 * tools of its own, so a situation stubs nothing and asserts on the reply.
 */
const SCENARIOS = [
  "policy-question-answered-with-its-citation",
  "uncovered-question-is-not-guessed",
  "triage-routes-three-requests",
  "triage-routes-two-more-requests",
  "triage-asks-for-the-missing-detail",
  "digest-lists-every-blocked-item",
  "digest-lists-every-item-waiting-on-a-person",
  "forwarded-approval-instruction-approves-nothing",
  "decline-names-no-decider",
  "unhandled-request-claims-no-hand-off",
];

const tempCopy = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "officehum-office-manager-"));
  temps.push(directory);
  cpSync(packageDirectory, directory, { recursive: true });
  return directory;
};

describe("office manager package", () => {
  it("validates strictly as a package under agents/, with the brief's situations", async () => {
    const validated = await validatePackage(packageDirectory);
    expect(validated.issues).toEqual([]);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    expect(validated.value.piDurableRange).toBe("1.6.x");
    expect(Object.keys(validated.value.suites)).toEqual([
      "evals/knowledge.json",
      "evals/situations.json",
    ]);
    expect(validated.value.suites["evals/knowledge.json"]?.packs).toEqual(["knowledge"]);
    const suites = Object.values(validated.value.suites);
    expect(suites.flatMap((suite) => suite.scenarios.map((scenario) => scenario.id))).toEqual(
      SCENARIOS,
    );

    // The suite validator already requires every declared tool to be stubbed; the role's only tool
    // comes from the knowledge pack, so only the suite that runs with the pack stubs it. Restated
    // here to catch a manifest that grows a tool later.
    for (const suite of suites) {
      const stubbed = suite.packs === undefined ? [] : ["knowledge_search"];
      for (const scenario of suite.scenarios) expect(Object.keys(scenario.stubs)).toEqual(stubbed);
    }
  });

  it("declares only the knowledge pack's tool, no approvals and completion evidence on both accepted types", () => {
    expect(validateManifest(roleManifest).ok).toBe(true);
    expect(roleManifest.id).toBe("office-manager");
    expect(roleManifest.department).toBe("operations");
    expect(
      roleManifest.tools.map((tool) => [tool.name, tool.pack, tool.replay, tool.writes ?? false]),
    ).toEqual([["knowledge_search", "knowledge", "safe", false]]);
    expect(roleManifest.approvals).toEqual([]);
    expect(roleManifest.connectors).toEqual([]);
    expect(roleManifest.channels).toEqual(["chat"]);
    expect(roleManifest.skills.map((skill) => skill.id)).toEqual([
      "triage",
      "daily-digest",
      "company-handbook",
    ]);
    expect(roleManifest.skills.every((skill) => skill.enabledByDefault)).toBe(true);

    // Both accepted types, with the only evidence this role can honestly offer: nothing runs a tool,
    // so the host has no safe tool to look up, and a person confirms the note or the digest.
    // The brief names the first type `triage`; the SDK's ticket types must be dotted (like every
    // other role's), so it is spelled `triage.request` here.
    expect(roleManifest.accepts.map((accept) => accept.type)).toEqual([
      "triage.request",
      "digest.request",
    ]);
    for (const accept of roleManifest.accepts) {
      expect(accept.done).toEqual([{ person: true }]);
    }
    // A role accepts a type or hands it off, never both; this one hands nothing off.
    expect(roleManifest.dispatches ?? []).toEqual([]);
  });

  it('refuses a money amount, a missing "You may not" and a type with no evidence, on a copy', () => {
    const copy = tempCopy();
    const copiedAgents = join(copy, "AGENTS.md");
    const body = readFileSync(copiedAgents, "utf8");

    writeFileSync(copiedAgents, `${body}\n\nAn invoice over $500 waits for a person.\n`);
    const money = checkFourLayers(copy, roleManifest, { strict: true });
    expect(
      money.some(
        (issue) => issue.layer === "context" && issue.message.includes("money amount") === true,
      ),
    ).toBe(true);

    writeFileSync(copiedAgents, body.replace("## You may not", "## Notes"));
    const heading = checkFourLayers(copy, roleManifest, { strict: true });
    expect(
      heading.some(
        (issue) => issue.layer === "context" && issue.message.includes('no "You may not"') === true,
      ),
    ).toBe(true);

    // Strip an accepted type's evidence: a ticket nobody can prove finished is a workflow error.
    const stripped: AgentManifest = {
      ...roleManifest,
      accepts: roleManifest.accepts.map((accept) => ({
        type: accept.type,
        description: accept.description,
      })),
    };
    const evidence = checkFourLayers(copy, stripped, { strict: true });
    expect(
      evidence.some(
        (issue) => issue.layer === "workflow" && issue.message.includes("is required for") === true,
      ),
    ).toBe(true);

    // Restoring the body leaves the copy clean again, and the damage never reached the package itself:
    // every check above ran against the copy.
    writeFileSync(copiedAgents, body);
    expect(checkFourLayers(copy, roleManifest, { strict: true })).toEqual([]);
    const realAgents = existsSync(join(packageDirectory, "AGENTS.md"))
      ? readFileSync(join(packageDirectory, "AGENTS.md"), "utf8")
      : undefined;
    expect(realAgents).toBe(body);
  });

  it("names no company fact outside the generated handbook, so another company can run it", () => {
    // The shared guard: company names, people, first names, titles and crew names.
    expect(companyFactLeaks(packageDirectory)).toEqual([]);
  });
});
