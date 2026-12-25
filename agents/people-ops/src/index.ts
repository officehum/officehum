/**
 * The People Ops role's entry point: the factory a host calls to get the role.
 *
 * ```ts
 * import peopleOps from "@officehum/people-ops";
 *
 * const role = peopleOps({ desk: myHrSystem, approve, overlays: ["./my-people-ops"] });
 * for (const extension of role.extensions) registry.install(extension);
 * const root = await harness.root(context, { agent: role.agent });
 * ```
 *
 * The package brings its own prompt, skills, tools, the company's facts and a demonstration pipeline
 * and crew; the host brings the desk that holds its real people records and, optionally, the person
 * who decides gated actions. Nothing here needs Office Hum, so the same bundle runs in a bare Pi
 * Durable harness.
 *
 * With `demo: true` and no desk the role runs on `fakePeopleOpsDesk`: the company's own crews and rules, demonstration
 * candidates and crew members in memory, and nothing written anywhere. That is
 * what `officehum run --demo` and the evals run on. With neither, the role still starts, and every
 * tool that reads or writes the desk refuses and says how to bind one.
 *
 * The `knowledge_search` tool is declared here and supplied by the host as the knowledge pack
 * (`packs`); this package has no code for it and no dependency on it, and without the pack the role
 * offers no such tool.
 */

import { fileURLToPath } from "node:url";
import {
  type Approver,
  type DefinedRole,
  defineRole,
  type SenderResolver,
  type ToolPack,
} from "@officehum/sdk";
import manifest from "../officehum.json" with { type: "json" };
import { type CompanyFacts, loadCompanyFacts } from "./company.js";
import { DEMO_NOW, fakePeopleOpsDesk, type PeopleOpsDesk } from "./desk.js";
import { hiringDecisionGuard, outsidePeopleGuard, peopleOpsTools } from "./tools.js";

export {
  COMPANY_FACTS_URL,
  type CompanyFacts,
  type Crew,
  companyHead,
  type EscalationRule,
  escalationOwner,
  findPeople,
  type GlossaryEntry,
  type Hours,
  loadCompanyFacts,
  type Person,
  type Profile,
  peopleOwner,
  person,
  personLabel,
  type StaffPolicies,
  type Tone,
} from "./company.js";
export {
  type BookedTimeOff,
  type Candidate,
  type CandidateFilter,
  type ChecklistStep,
  type CrewAvailability,
  DEMO_LEAVE_ALLOWANCE_DAYS,
  DEMO_NOW,
  type DeskRefusal,
  demoCandidates,
  demoEmployees,
  demoTimeOff,
  type Employee,
  type EmployeeMatch,
  type FakePeopleOpsDeskOptions,
  fakePeopleOpsDesk,
  type LeaveBalance,
  type MemberAvailability,
  type OnboardingChecklist,
  type PeopleOpsDesk,
  PeopleOpsDeskError,
  PROTECTED_REASONS,
  REASON_CATEGORIES,
  REFERRAL_TOPICS,
  REVIEW_STAGES,
  type ReasonCategory,
  type Referral,
  type ReferralTopic,
  STAGES,
  type Stage,
  type StageChange,
  type TimeOffExceptionFacts,
  type TimeOffExceptionInput,
  type TimeOffInput,
  type TimeOffRequest,
} from "./desk.js";
export {
  type CompanySection,
  HINTS,
  type PeopleOpsToolDependencies,
  type PeopleOpsToolset,
  peopleOpsTools,
} from "./tools.js";

export interface PeopleOpsOptions {
  /**
   * The host's HR system: an HRIS or applicant tracker in production, `fakePeopleOpsDesk` in a test.
   * Omitted, the demonstration data when `demo` is set; otherwise none, and every desk tool refuses.
   */
  readonly desk?: PeopleOpsDesk;
  /**
   * Run on the demonstration data this package ships with when no `desk` is given. Set by the host
   * (`officehum run --demo`, the eval runner), never by a client or a user's config.
   */
  readonly demo?: boolean;
  /** The company. Omitted, the generated facts in this package. */
  readonly company?: CompanyFacts;
  /** Overlay directories, lowest first: the business's AGENTS.md, skills, settings and limits. */
  readonly overlays?: readonly string[];
  /** Decides every gated action. Omitted: every short-notice time-off exception is blocked. */
  readonly approve?: Approver;
  /**
   * The host's clock. The prompt's `today` section and the demonstration desk read it. Omitted: the
   * demonstration date (`DEMO_NOW`) on the demonstration desk, the system clock otherwise.
   */
  readonly now?: () => Date;
  /**
   * Who each call's work came from, as the host verified it. A leave balance is only ever the
   * sender's; applicants, days off and leave are for the people on their lists (`records` in
   * `officehum.json`), and a person's own for them. Omitted: every sender is unknown, so nothing
   * personal is given out and no time off is recorded.
   */
  readonly sender?: SenderResolver;
  /**
   * The tool packs the host supplies: the knowledge pack (`@officehum/tools-knowledge`) gives the
   * `knowledge_search` tool this manifest declares with `"pack": "knowledge"`. Omitted: the role runs
   * without it.
   */
  readonly packs?: readonly ToolPack[];
}

export default function peopleOps(options: PeopleOpsOptions = {}): DefinedRole {
  // The demonstration desk is built only when the host asks for it (`demo`) and binds no desk of
  // its own; with neither, the tools refuse rather than invent records.
  const demoDesk = options.desk === undefined && options.demo === true;
  // The demonstration data is dated around DEMO_NOW, so its desk keeps that date unless the host
  // passes a clock; otherwise the role runs on the system clock. The prompt reads the same clock.
  const now = options.now ?? (demoDesk ? () => new Date(DEMO_NOW) : () => new Date());
  const company = options.company ?? loadCompanyFacts();
  // The demonstration desk applies the company's own notice period and routes to its own people, so a
  // first run and a real one refuse and route the same way.
  const desk = demoDesk ? fakePeopleOpsDesk({ company, now }) : options.desk;
  const sender: SenderResolver = options.sender ?? (async () => undefined);
  const tools = peopleOpsTools({ desk, company, sender });
  return defineRole({
    packageDir: fileURLToPath(new URL("..", import.meta.url)),
    manifest,
    now,
    // The prompt's "today" is the company's day, the same one the desk counts notice from.
    timeZone: company.hours.timezone,
    tools: [
      tools.listCandidates,
      tools.updateCandidateStage,
      tools.onboardingChecklist,
      tools.recordTimeOffRequest,
      tools.requestTimeOffException,
      tools.listAvailability,
      tools.getLeaveBalance,
      tools.referToPerson,
      tools.readCompany,
    ],
    // The one approval is `officehum.json`'s, on every call of its tool; the SDK's gate evaluates it
    // here and in the office from the same declaration. Its facts are read from the desk (whose time
    // off, from the verified sender), shown to the person, and handed to the tool on a yes.
    approvalFacts: { time_off_exception: tools.exceptionFacts },
    // Hired and rejected are a person's decision: refused in front of any desk, a host's included.
    hooks: [hiringDecisionGuard(company)],
    // Who may see which of the role's records is `officehum.json`'s; the SDK checks each call.
    sender,
    company,
    guards: [outsidePeopleGuard(company, sender)],
    ...(options.overlays === undefined ? {} : { overlays: options.overlays }),
    ...(options.approve === undefined ? {} : { approve: options.approve }),
    ...(options.packs === undefined ? {} : { packs: options.packs }),
  });
}
