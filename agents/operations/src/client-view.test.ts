/**
 * What an outside sender reaches through the Operations tools: the jobs at their own sites, and nobody
 * else's. Every tool is run over `fakeOperationsDesk`, as the model calls it. No network, no model.
 */

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { APPROVED_FACTS_ARG, type SenderResolver } from "@officehum/sdk";
import { describe, expect, it } from "vitest";
import manifest from "../officehum.json" with { type: "json" };
import { loadCompanyFacts } from "./company.js";
import { demoJobs, fakeOperationsDesk, type OperationsDesk } from "./desk.js";
import { type OperationsToolset, operationsTools, scheduleDecisionGuard } from "./tools.js";

const company = loadCompanyFacts();

const from =
  (contact: string, origin: "internal" | "external" = "external"): SenderResolver =>
  async () => ({ origin, channel: "email", contact });

/** Little Acorns Childcare: contract CT-302's visits and the one-off J-2103. */
const ACORNS = from("Director@littleacorns.example");
const STRANGER = from("someone@elsewhere.example");
/** A colleague's own address on an outside channel: it does not prove who typed it. */
const SPOOF = from(company.people[0]?.email ?? "");

const CALL = {
  conversationId: "conversation-1",
  taskId: "task-1",
  callId: "call-1",
  memo: async () => undefined,
};

/** Every other client on the demonstration schedule, by name and contract. */
const OTHERS =
  /Hawthorne|Sellwood|Burnside|Gateway|Woodstock|Riverside|CT-30[1345678]|J-10[1345678]\d/;

const toolsFor = (desk: OperationsDesk, sender: SenderResolver | undefined): OperationsToolset =>
  operationsTools({ desk, company, ...(sender === undefined ? {} : { sender }) });

async function run(
  desk: OperationsDesk,
  sender: SenderResolver | undefined,
  tool: Exclude<keyof OperationsToolset, "overtimeFacts" | "contractRescheduleFacts">,
  args: Record<string, unknown>,
): Promise<string> {
  const { execute } = toolsFor(desk, sender)[tool] as unknown as {
    execute: (a: object, c: object, x: unknown) => Promise<{ output?: { text?: string }[] }>;
  };
  const result = await execute(args, CALL, BACKGROUND_CONTEXT);
  return (result.output ?? []).map((block) => block.text ?? "").join("\n");
}

/** Each write on another client's job. */
const ON_ANOTHERS = [
  ["assignCrew", { jobId: "J-2101", crewId: "cleaning-south" }],
  ["rescheduleJob", { jobId: "J-2101", newDate: "2026-11-14" }],
  ["recordCallout", { jobId: "J-1041", reason: "A leak in the lobby" }],
] as const;

describe("a client writing from outside the office", () => {
  it("lists the jobs at their own sites only, whatever they search for", async () => {
    const all = await run(fakeOperationsDesk(), ACORNS, "listJobs", {});
    expect(all).toContain("Jobs (6):");
    expect(all).toContain("J-2103");
    expect(all).not.toMatch(OTHERS);
    for (const filter of [
      { client: "Burnside" },
      { client: "J-2101" },
      { date: "2026-11-12" },
      { crewId: "cleaning-north" },
    ]) {
      expect(await run(fakeOperationsDesk(), ACORNS, "listJobs", filter)).not.toMatch(OTHERS);
    }
  });

  it("has their own job moved and a call-out recorded", async () => {
    const desk = fakeOperationsDesk();
    expect(
      await run(desk, ACORNS, "rescheduleJob", { jobId: "J-2103", newDate: "2026-11-14" }),
    ).toContain("Moved J-2103");
    expect(
      await run(desk, ACORNS, "recordCallout", { jobId: "J-2103", reason: "A leak" }),
    ).toContain("Recorded call-out");
  });

  it.each(ON_ANOTHERS)("%s on another client's job changes nothing", async (tool, args) => {
    const desk = fakeOperationsDesk();
    const before = [await desk.listJobs(), await desk.listCrews()];
    const said = await run(desk, ACORNS, tool, args);
    expect(said).toContain(`No job ${JSON.stringify(args.jobId)} is on this sender's account`);
    expect(said.replaceAll(args.jobId, "")).not.toMatch(OTHERS);
    expect([await desk.listJobs(), await desk.listCrews()]).toEqual(before);
  });

  it("says the same of another client's job as of one that does not exist", async () => {
    const move = (jobId: string) =>
      run(fakeOperationsDesk(), ACORNS, "rescheduleJob", { jobId, newDate: "2026-11-14" });
    expect((await move("J-2101")).replace("J-2101", "J-9999")).toBe(await move("J-9999"));
  });

  it("puts nobody else's job to a person for approval", async () => {
    const tools = toolsFor(fakeOperationsDesk(), ACORNS);
    const overtime = { jobId: "J-2101", crewId: "cleaning-central", hours: 7 };
    const move = { jobId: "J-1034", newDate: "2026-11-14", reason: "Closed that day" };
    await expect(tools.overtimeFacts(overtime, BACKGROUND_CONTEXT as never, CALL)).rejects.toThrow(
      'No job has the id "J-2101"',
    );
    await expect(
      tools.contractRescheduleFacts(move, BACKGROUND_CONTEXT as never, CALL),
    ).rejects.toThrow('No job has the id "J-1034"');
    const own = { ...move, jobId: "J-1024" };
    const read = await tools.contractRescheduleFacts(own, BACKGROUND_CONTEXT as never, CALL);
    expect(read.summary).toContain("Little Acorns Childcare");
  });
});

/** What only a crew's week says: hours booked or left, a cap, time off. */
const CREW_WEEK =
  /hours (booked|left|over)|weekly (hours )?cap|at \d+ hours|the week of|time off|cleaners/i;

describe("the crews' weeks, for a client writing from outside", () => {
  it("are not listed, for this week or another", async () => {
    for (const args of [{}, { weekOf: "2026-11-16" }]) {
      const said = await run(fakeOperationsDesk(), ACORNS, "listCrews", args);
      expect(said).toContain("Crews' weeks are not shown outside the office");
      expect(said).not.toMatch(CREW_WEEK);
    }
  });

  it("are left out of the receipt when a crew is put on their job", async () => {
    const desk = fakeOperationsDesk();
    const job = { jobId: "J-2103", crewId: "cleaning-south" };
    const said = await run(desk, ACORNS, "assignCrew", job);
    expect(said).toContain("Assigned South cleaning crews to J-2103");
    expect(said).not.toMatch(CREW_WEEK);
    expect((await desk.listJobs({ client: "J-2103" }))[0]?.crewId).toBe("cleaning-south");
  });

  it("are not listed, nor is any crew, when the crew asked for does not exist", async () => {
    const desk = fakeOperationsDesk();
    const job = { jobId: "J-2103", crewId: "cleaning-west" };
    const OTHER_CREW = /cleaning-(north|south|central)|The crews are/;
    const said = await run(desk, ACORNS, "assignCrew", job);
    expect(said).toContain("cleaning-west");
    expect(said).not.toMatch(OTHER_CREW);
    const overtime = toolsFor(desk, ACORNS).overtimeFacts(
      { ...job, hours: 3 },
      BACKGROUND_CONTEXT as never,
      CALL,
    );
    await expect(overtime).rejects.toThrow("cleaning-west");
    await expect(overtime).rejects.not.toThrow(OTHER_CREW);
  });

  it("are not why a crew is refused: only the overtime the job needs is said", async () => {
    const job = { jobId: "J-2103", crewId: "cleaning-central" };
    const said = await run(fakeOperationsDesk(), ACORNS, "assignCrew", job);
    expect(said).toContain("jobId J-2103 and hours 3");
    expect(said).not.toMatch(CREW_WEEK);
    const away = fakeOperationsDesk({
      timeOff: [{ crewId: "cleaning-south", date: "2026-11-13", note: "Two cleaners away" }],
    });
    const refused = await run(away, ACORNS, "assignCrew", { ...job, crewId: "cleaning-south" });
    expect(refused).toContain("cleaning-south cannot take J-2103 on its date");
    expect(refused).not.toMatch(CREW_WEEK);
  });

  it("are shown to the person who approves overtime, and not in its receipt", async () => {
    const desk = fakeOperationsDesk();
    const overtime = { jobId: "J-2103", crewId: "cleaning-central", hours: 3 };
    const read = await toolsFor(desk, ACORNS).overtimeFacts(
      overtime,
      BACKGROUND_CONTEXT as never,
      CALL,
    );
    expect(read.summary).toContain("135 of its 140 hours booked");
    const approved = { ...overtime, [APPROVED_FACTS_ARG]: read.facts };
    const stale = { ...approved, [APPROVED_FACTS_ARG]: { ...read.facts, bookedHours: 1 } };
    const changed = await run(desk, ACORNS, "requestOvertime", stale);
    expect(changed).toContain("This is not the overtime the person approved");
    expect(changed).not.toMatch(CREW_WEEK);
    const said = await run(desk, ACORNS, "requestOvertime", approved);
    expect(said).toContain("Assigned Central cleaning crews to J-2103");
    expect(said.replace("in the week of", "")).not.toMatch(CREW_WEEK);
  });

  it("are not why a date is refused: a day off and a full week read the same", async () => {
    const move = (options: Parameters<typeof fakeOperationsDesk>[0]) =>
      run(fakeOperationsDesk(options), ACORNS, "rescheduleJob", {
        jobId: "J-2103",
        newDate: "2026-11-14",
      });
    const dayOff = await move({
      timeOff: [{ crewId: "cleaning-north", date: "2026-11-14", note: "Two cleaners away" }],
    });
    const fullWeek = await move({
      crews: company.crews?.map((crew) => ({ ...crew, weeklyHoursCap: 10 })) ?? [],
    });
    expect(dayOff).toContain("J-2103 cannot move to 2026-11-14");
    expect(dayOff).not.toMatch(CREW_WEEK);
    expect(fullWeek).toBe(dayOff);
  });

  it("are not why an approved contract move is refused", async () => {
    const desk = fakeOperationsDesk({
      timeOff: [{ crewId: "cleaning-north", date: "2026-11-14", note: "Two cleaners away" }],
    });
    const move = { jobId: "J-1024", newDate: "2026-11-14", reason: "Closed that day" };
    const { facts } = await toolsFor(desk, ACORNS).contractRescheduleFacts(
      move,
      BACKGROUND_CONTEXT as never,
      CALL,
    );
    const said = await run(desk, ACORNS, "requestContractReschedule", {
      ...move,
      [APPROVED_FACTS_ARG]: facts,
    });
    expect(said).toContain("J-1024 cannot move to 2026-11-14");
    expect(said).not.toMatch(CREW_WEEK);
  });
});

describe("an outside sender who is no client's contact", () => {
  it.each([
    ["a stranger", STRANGER],
    ["a colleague's address from outside", SPOOF],
  ])("%s is shown no job and no crew's week", async (_who, sender) => {
    for (const [tool, args] of [["listJobs", {}], ["listCrews", {}], ...ON_ANOTHERS] as const) {
      const said = await run(fakeOperationsDesk(), sender, tool, args);
      expect(said, tool).toContain("no job is on this sender's account");
      expect(said, tool).not.toMatch(/J-\d|Little Acorns|hours booked/);
      expect(said, tool).not.toMatch(OTHERS);
    }
  });

  it("is anyone at all when the desk gives no contact for its jobs", async () => {
    const jobs = demoJobs().map(({ contactEmail: _contact, ...job }) => job);
    const said = await run(fakeOperationsDesk({ jobs }), ACORNS, "listJobs", {});
    expect(said).toContain("no job is on this sender's account");
  });

  it("is never matched by an empty address", async () => {
    const jobs = demoJobs().map((job) => ({ ...job, contactEmail: "" }));
    const said = await run(fakeOperationsDesk({ jobs }), from(""), "listJobs", {});
    expect(said).toContain("no job is on this sender's account");
  });
});

describe("everybody else", () => {
  it("reaches the whole schedule when nothing narrows it, and with no resolver", async () => {
    for (const sender of [from(company.people[0]?.email ?? "", "internal"), undefined]) {
      const all = await run(fakeOperationsDesk(), sender, "listJobs", {});
      expect(all).toContain(`Jobs (${demoJobs().length}):`);
      expect(await run(fakeOperationsDesk(), sender, "listCrews", {})).toContain("hours booked");
      expect(
        await run(fakeOperationsDesk(), sender, "rescheduleJob", {
          jobId: "J-2101",
          newDate: "2026-11-14",
        }),
      ).toContain("Moved J-2101");
    }
  });
});

describe("the schedule decision guard, for an outside sender", () => {
  type BeforeTool = (
    call: object,
    api: object,
    context?: unknown,
  ) => Promise<{ block: string } | undefined>;
  const guard = (sender: SenderResolver): BeforeTool =>
    (
      scheduleDecisionGuard(fakeOperationsDesk(), company, sender) as unknown as {
        handlers: { beforeTool: BeforeTool };
      }
    ).handlers.beforeTool;
  const move = (jobId: string) => ({
    name: "reschedule_job",
    arguments: { jobId, newDate: "2026-11-14" },
  });

  it("does not say how full a crew's week is", async () => {
    const job = { jobId: "J-2103", crewId: "cleaning-central" };
    const block = (await guard(ACORNS)({ name: "assign_crew", arguments: job }, CALL))?.block;
    expect(block).toContain("jobId J-2103 and hours 3");
    expect(block).not.toMatch(CREW_WEEK);
  });

  it("still sends the client's own contract visit to a person", async () => {
    expect((await guard(ACORNS)(move("J-1024"), CALL))?.block).toContain(
      "recurring contract CT-302",
    );
  });

  it("does not say what contract another client's visit is on", async () => {
    expect((await guard(ACORNS)(move("J-1034"), CALL))?.block ?? "").not.toMatch(/CT-|Sellwood/);
    expect((await guard(STRANGER)(move("J-1034"), CALL))?.block).toContain(
      "no job is on this sender's account",
    );
  });
});

it("decides what an outside sender gets from every read tool the role ships", () => {
  const reads = manifest.tools
    .filter((tool) => tool.replay === "safe" && !("pack" in tool))
    .map((tool) => tool.name);
  // The first two are narrowed above; the third is the company's own facts.
  expect(reads.toSorted()).toEqual(["list_crews", "list_jobs", "read_company"]);
});
