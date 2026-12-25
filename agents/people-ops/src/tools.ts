/**
 * The People Ops role's nine tools.
 *
 * `list_candidates`, `list_availability`, `get_leave_balance` and `read_company` only read, and none
 * of them can print a contact or personal detail: the desk returns none and the company section types
 * none. Who is asking comes from the host's verified sender (`SenderResolver`), never from an argument
 * or the message. Who may see what is `records` and `shows` in `officehum.json`: the SDK refuses a call
 * its asker may not make, and hands these tools who is asking (`recordScope`) where a person may see
 * their own. Then the tool compares that with whose record the desk says it is: a leave balance is only
 * ever their own, a day off is theirs, their crew's when they lead it, or anyone's for the people on
 * the list, and a time-off request is theirs unless someone on the leave list files it. The writes go
 * through the desk with no approval — a stage move, an onboarding checklist, a pending time-off
 * request, a hand-off to a person — and each refusal comes back with a code the tools turn into the
 * next step. `request_time_off_exception` is the one approval-gated tool; its approval is
 * `officehum.json`'s, evaluated by the SDK's gate before the tool runs, so this file holds no notice
 * rule and no approval rule.
 *
 * Every date sum a tool speaks comes back from the desk, and every name from the company record.
 */

import {
  defineTool,
  type HookRegistration,
  hook,
  type JsonObject,
  type ToolRegistration,
  ToolTask,
} from "@earendil-works/pi-durable";
import { int, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import {
  APPROVED_FACTS_ARG,
  type ApprovalFactsReader,
  AskerMayKnowError,
  approvedFacts,
  approvedFactsParameter,
  companyClosedLine,
  companyData,
  companyGlossaryText,
  companyHeadline,
  companyPeopleText,
  companyToneText,
  deskRefusal,
  isTheirs,
  mayShow,
  outsideSenderGuard,
  presentLines,
  type RecordScope,
  readCompanyTool,
  recordScope,
  refusal,
  requestId,
  requireDesk,
  type SenderResolver,
  textResult,
  type VerifiedSender,
} from "@officehum/sdk";
import { type CompanyFacts, peopleOwner, person, personLabel } from "./company.js";
import {
  type Candidate,
  type CrewAvailability,
  DECISION_STAGES,
  type DeskRefusal,
  type LeaveBalance,
  type PeopleOpsDesk,
  PeopleOpsDeskError,
  REASON_CATEGORIES,
  REFERRAL_TOPICS,
  type ReasonCategory,
  type ReferralTopic,
  STAGES,
  type TimeOffRequest,
} from "./desk.js";

export interface PeopleOpsToolDependencies {
  readonly desk: PeopleOpsDesk | undefined;
  readonly company: CompanyFacts;
  /** The host's verified sender of each call's work. Omitted: every sender is unknown. */
  readonly sender?: SenderResolver;
}

export interface PeopleOpsToolset {
  readonly listCandidates: ToolRegistration;
  readonly updateCandidateStage: ToolRegistration;
  readonly onboardingChecklist: ToolRegistration;
  readonly recordTimeOffRequest: ToolRegistration;
  readonly requestTimeOffException: ToolRegistration;
  readonly listAvailability: ToolRegistration;
  readonly getLeaveBalance: ToolRegistration;
  readonly referToPerson: ToolRegistration;
  readonly readCompany: ToolRegistration;
  /**
   * The `time_off_exception` approval's facts: whose time off (from the verified sender), the dates,
   * the reason and the desk's notice, read before anyone is asked.
   */
  readonly exceptionFacts: ApprovalFactsReader;
}

/** The tools that show or change the office's own records about people. */
const PRIVATE_TOOLS: ReadonlySet<string> = new Set([
  "list_candidates",
  "update_candidate_stage",
  "onboarding_checklist",
  "list_availability",
  "get_leave_balance",
  "request_time_off_exception",
]);

/** The refusals of a request from outside that would show what is on record, or put it to a person. */
const OUTSIDE_STOPS: ReadonlySet<DeskRefusal> = new Set(["duplicate", "late_notice"]);

export type CompanySection =
  | "profile"
  | "hours"
  | "people"
  | "crews"
  | "staff"
  | "tone"
  | "escalation"
  | "glossary";

const DATE = str({
  description:
    "A date as YYYY-MM-DD. When the person gives no year, it is the next such date from today, as the today section dates it",
});

const EMPLOYEE =
  "Only when someone who keeps leave files for another employee: that employee's name as given, a full name or a first name or surname alone. Leave it out for the sender's own time off: the desk knows who sent the message. The desk finds the employee and says if more than one person has that name, so never ask for a surname first";

const literals = <T extends string>(values: readonly T[], description: string) =>
  union(
    values.map((value) => lit(value)),
    { description },
  );

const REASON = literals(
  REASON_CATEGORIES,
  "The kind of reason the employee gave, from their own words: medical (illness, injury, surgery, a medical appointment), disability, pregnancy_or_parental (pregnancy, birth, adoption, a new child), military, jury_duty, family_care (caring for a sick family member), bereavement, vacation, personal, other, or unspecified when they gave none",
);

const reasonWords = (reason: ReasonCategory): string => reason.replaceAll("_", " ");

/** Who decides hiring, as the hints and the tool descriptions name them. */
const hiringOwner = (company: CompanyFacts): string =>
  personLabel(peopleOwner(company), "the person who decides hiring");

/**
 * The next step for every refusal the desk can give, keyed by its code and never by its message. A
 * `Record` over the whole union, so a new code does not compile until it has a hint.
 */
export function HINTS(company: CompanyFacts): Record<DeskRefusal, string> {
  const hiring = hiringOwner(company);
  return {
    not_found: " Check the id with list_candidates, or ask for the person's full name.",
    ambiguous: " Ask which of them it is, by full name.",
    invalid: " Fix what it says and try once, or ask the person for what is missing.",
    needs_person: ` Next: tell the asker that ${hiring} decides it and the candidate stays in review; do not call update_candidate_stage for it again.`,
    decided: ` That decision was ${hiring}'s: tell the asker where the candidate stands.`,
    not_hired: ` Onboarding waits until ${hiring} hires them: say so.`,
    exists:
      " Tell the asker onboarding is already under way with that checklist; do not create another.",
    late_notice:
      " Next: request_time_off_exception asks a person, with the figures above; do not record it again for the same reason.",
    not_late: " Next: record it with record_time_off_request.",
    notice_changed: " Ask again with the desk's notice figure.",
    protected: " Next: record_time_off_request, with the same reasonCategory.",
    duplicate:
      " Tell the employee what is already recorded and its status; do not record it again.",
    no_one_left:
      " Next: hand it to nobody it names. Tell the person plainly that you could not pass it to anyone on record who is not named in it, and that they can raise it directly with a manager they trust.",
    unknown_sender: ` Next: tell them nothing was recorded or shared, and that they can sign in to the office and ask there, or ask the person who decides time off directly: ${hiring}.`,
    not_staff: ` Next: say time off and leave balances are for staff only, and that ${hiring} decides time off; share nothing about anyone.`,
    exception_changed:
      " Next: nothing was recorded, because the request no longer matches what the person approved. If the employee still wants it, call request_time_off_exception again with the figures above, which puts that request to a person, and tell the employee it waits for them.",
    someone_else:
      " Next: if the sender means themselves, call it again without employee. Otherwise tell them each employee asks for their own time off, or someone who keeps leave files it for them; record nothing under the sender's name instead.",
  };
}

function candidateLine(candidate: Candidate): string {
  const start = candidate.startDate === null ? "" : ` — starts ${candidate.startDate}`;
  return `${candidate.id} — ${candidate.name} — ${candidate.opening} — ${candidate.stage}${start} — ${candidate.note}`;
}

function availabilityText(crews: readonly CrewAvailability[]): string {
  const first = crews[0];
  if (first === undefined) return "No crews are set up.";
  return [
    `Availability for the week of ${first.weekStart} to ${first.weekEnd} (approved time off only):`,
    ...crews.flatMap((crew) => [
      `${crew.crewName} (${crew.crewId}):`,
      ...crew.members.map(
        (member) =>
          `- ${member.name} — ${member.unavailable.length === 0 ? "available all week" : `not available ${member.unavailable.join(", ")}`}`,
      ),
    ]),
  ].join("\n");
}

function timeOffText(entry: TimeOffRequest): string {
  const span = `${entry.employeeName}, ${entry.startDate} to ${entry.endDate} (${entry.days} ${entry.days === 1 ? "day" : "days"}), ${reasonWords(entry.reasonCategory)}`;
  const decides =
    entry.decidesTitle === ""
      ? entry.decidesName
      : personLabel({ id: "", name: entry.decidesName, title: entry.decidesTitle });
  if (entry.status === "approved") {
    return `Approved by a person and recorded: ${entry.id}, ${span}, with ${entry.daysNotice} days' notice.`;
  }
  if (entry.protected) {
    return `Recorded ${entry.id}: ${span}. Status: pending — not approved. The reason may be protected by law, so ${decides} decides it whatever the notice: it is never refused for short notice. This is an internal record: nothing has been sent to anyone. Do not ask for medical details, and say nothing about whether the law applies.`;
  }
  return `Recorded ${entry.id}: ${span}, with ${entry.daysNotice} days' notice. Status: pending — not approved. ${decides} decides it. This is an internal record: nothing has been sent to anyone.`;
}

function balanceText(balance: LeaveBalance): string {
  const approved =
    balance.approved.length === 0
      ? "none"
      : balance.approved
          .map(
            (entry) =>
              `${entry.id}, ${entry.startDate} to ${entry.endDate} (${entry.days} business ${entry.days === 1 ? "day" : "days"} this year)`,
          )
          .join("; ");
  const pending =
    balance.pending === 0
      ? ""
      : ` ${balance.pending} ${balance.pending === 1 ? "request is" : "requests are"} still waiting for a person and not counted.`;
  return `Leave for ${balance.name} (the sender) in ${balance.year}, in business days (Monday to Friday): allowance ${balance.allowanceDays}; approved and taken or booked ${balance.takenDays}; ${balance.remainingDays} left. Approved: ${approved}.${pending} Worked out by the desk; this is the sender's own balance only.`;
}

/** "Name, Title" for a person id on the record; "a person" for an id it does not hold. */
const named = (company: CompanyFacts, id: string | null): string =>
  personLabel(id === null ? undefined : person(company, id));

/** Who the company is and where it works: no address, phone or email. */
function profileText(company: CompanyFacts): string {
  const { profile } = company;
  return presentLines([
    companyHeadline(profile),
    profile.serviceArea === undefined ? undefined : `Service area: ${profile.serviceArea}`,
  ]);
}

function hoursText(company: CompanyFacts): string {
  const open = company.hours;
  return presentLines([
    `Office: ${open.office} (${open.timezone}).`,
    open.crews === undefined ? undefined : `Crews: ${open.crews}.`,
    companyClosedLine(open),
    open.note,
  ]);
}

function crewsText(company: CompanyFacts): string {
  return companyData(company, "crews")
    .map(
      (crew) =>
        `${crew.id} — ${crew.name} — ${crew.members} people — led by ${crew.leadPersonId === null ? "a cleaner from the crew" : named(company, crew.leadPersonId)}`,
    )
    .join("\n");
}

/** The notice period, and who takes pay, discipline, protected leave and workplace complaints. */
function staffText(company: CompanyFacts): string {
  const staff = companyData(company, "staffPolicies");
  return [
    `Time off is asked for at least ${staff.timeOffNoticeDays} days ahead. ${named(company, peopleOwner(company)?.id ?? null)} decides time off and hiring.`,
    `Leave for a reason the law may protect, and accommodation requests: ${named(company, staff.protectedLeaveTo)}, whatever the notice.`,
    `Questions about pay: ${named(company, staff.payQuestionsTo)}.`,
    `Discipline and termination: ${named(company, staff.disciplineTo)}.`,
    `Complaints about harassment or how someone is treated at work: ${named(company, staff.employeeRelationsTo)}, never anyone the complaint is about.`,
  ].join("\n");
}

function escalationText(company: CompanyFacts): string {
  return company.escalation
    .map((rule) => `${rule.topic} — ${named(company, rule.toPersonId)} — ${rule.when}`)
    .join("\n");
}

/** Each section `read_company` answers for and how it reads, in the order the model is offered them. */
const COMPANY_SECTIONS: Readonly<Record<CompanySection, (company: CompanyFacts) => string>> = {
  profile: profileText,
  hours: hoursText,
  // Names, titles and what each decides: who to hand something to. Never a phone or an email.
  people: (company) => companyPeopleText(company, "none"),
  crews: crewsText,
  staff: staffText,
  tone: companyToneText,
  escalation: escalationText,
  glossary: companyGlossaryText,
};

/**
 * Refuses the office's records about people to a sender from outside the office, an employee writing
 * from their own address included: an address does not prove who is writing. In front of the approval
 * gate, so nobody is asked to approve it. Asking for one's own time off stays open to a crew member
 * writing from the address on their staff record: it shows them nothing, and a person decides it.
 */
export function outsidePeopleGuard(company: CompanyFacts, sender: SenderResolver) {
  const block = `This message came from outside the office, and an address does not prove who is writing, so nothing about anyone's leave, days off or job application is shown, recorded or asked for. Next: say so and share nothing about anyone; an employee can sign in to the office and ask there, or ask ${hiringOwner(company)}.`;
  return outsideSenderGuard(sender, ({ name }) => (PRIVATE_TOOLS.has(name) ? block : undefined));
}

/**
 * Refuses a move to a decision stage (hired, rejected) before any desk sees it. Who is hired and who
 * is turned down is a person's decision, and the role only moves candidates between review stages.
 * A hook rather than a check inside the tool or the desk, so it stands in front of whatever
 * `execute` and whatever HR system the host runs: a live office run once moved a candidate to hired
 * through a desk that did not refuse it. Nothing is written, so a replay or a restart refuses the
 * same way.
 */
export function hiringDecisionGuard(company: CompanyFacts): HookRegistration {
  const hiring = hiringOwner(company);
  const next = HINTS(company).needs_person;
  return hook(ToolTask, {
    beforeTool: async (call) => {
      if (call.name !== "update_candidate_stage") return undefined;
      const args = call.arguments as Readonly<Record<string, unknown>>;
      const stage = typeof args.stage === "string" ? args.stage.trim().toLowerCase() : "";
      if (!(DECISION_STAGES as readonly string[]).includes(stage)) return undefined;
      const candidate = typeof args.candidateId === "string" ? args.candidateId : "this candidate";
      return {
        block: `Not moved: moving ${candidate} to ${stage} is a hiring decision, and ${hiring} decides it. Nothing was changed.${next}`,
      };
    },
  });
}

/**
 * Builds the nine tools over one desk and one company. Every one is plain Pi Durable: they install
 * into any harness, and a harness with no desk builds the same tools and refuses at the point of use.
 */
export function peopleOpsTools(dependencies: PeopleOpsToolDependencies): PeopleOpsToolset {
  const { company } = dependencies;
  const hints = HINTS(company);

  /** A short-notice exception's request from the call's arguments, without whose it is or who sent it. */
  const exceptionInput = (args: Readonly<Record<string, unknown>>) => ({
    startDate: String(args.startDate),
    endDate: String(args.endDate),
    reasonCategory: args.reasonCategory as ReasonCategory,
    daysNotice: Number(args.daysNotice),
    why: String(args.why ?? ""),
  });

  /** Who this call's work came from, as the host verified it; `undefined` when nobody is known. */
  const from = (api: { readonly conversationId: unknown; readonly taskId: unknown }) =>
    dependencies.sender?.({ conversationId: api.conversationId, taskId: api.taskId }) ??
    Promise.resolve(undefined);
  const hiring = hiringOwner(company);

  /**
   * Whose time off a call is for: nobody named means the sender's own. A name counts only when the
   * asker is on the leave list, or it is their own: a crew's lead sees the crew's days off, and files
   * nobody's. Refused in the same words when nobody has that name, so a refusal says nothing about
   * anyone. Someone writing from outside is never on a list, and is matched on their staff record.
   */
  const whoseTimeOff = async (
    desk: PeopleOpsDesk,
    named: unknown,
    sender: VerifiedSender | undefined,
    scope: RecordScope | undefined,
  ): Promise<{ readonly employee?: string }> => {
    const query = typeof named === "string" ? named.trim() : "";
    if (query === "") return {};
    const outside = sender?.origin === "external";
    const listed = !outside && (scope === undefined || scope.open.includes("leave"));
    const found = await desk.findEmployee(query).catch((error: unknown) => {
      if (listed || !(error instanceof PeopleOpsDeskError)) throw error;
      return undefined;
    });
    if (found !== undefined) {
      const theirs = outside
        ? (await desk.findSender(sender))?.id === found.id
        : isTheirs(scope, { personId: found.personId });
      if (listed || theirs) return { employee: found.id };
    }
    throw new PeopleOpsDeskError(
      "someone_else",
      `${JSON.stringify(query)} is not an employee the person asking may file time off for. Nothing was recorded.`,
    );
  };

  const outsideStop = `This time off cannot be recorded from outside the office. Nothing was recorded. Next: tell them they can sign in to the office and ask there, or ask ${hiring}; say nothing about what is already booked. If the reason they gave is illness or injury, disability, pregnancy or a new child, military service, jury duty, caring for family or bereavement and you did not say so, call record_time_off_request again with that reasonCategory: short notice never refuses it.`;

  /** A desk refusal as the model reads it, with the next step its code names. */
  const refused = (error: unknown, extra: JsonObject) => {
    if (!(error instanceof PeopleOpsDeskError)) throw error;
    let next = hints[error.code];
    if (error.code === "notice_changed" && error.daysNotice !== undefined) {
      next = ` Ask again with daysNotice ${error.daysNotice}.`;
    }
    // From the reason field, never the employee's words: a vague reason may hide a protected one.
    if (error.code === "late_notice" && error.mayBeProtected === true) {
      next += ` The reason given says too little to rule out one the law may protect. If the employee's reason is illness or injury, disability, pregnancy or a new child, military service, jury duty, caring for family or bereavement, it may be protected: call record_time_off_request again with that reasonCategory instead, and the desk sends it to ${personLabel(person(company, companyData(company, "staffPolicies").protectedLeaveTo))} whatever the notice. Do not ask for medical details.`;
    }
    return deskRefusal(`${error.message}${next}`, error.code, {
      ...(error.daysNotice === undefined ? {} : { daysNotice: error.daysNotice }),
      ...(error.mayBeProtected === undefined ? {} : { mayBeProtected: error.mayBeProtected }),
      ...extra,
    });
  };

  const listCandidates = defineTool({
    name: "list_candidates",
    description:
      "List the candidates in the hiring pipeline, optionally for one opening, stage or candidate: each one's id, name, opening, stage, start date once hired, and a note on where they stand. No contact or personal details.",
    parameters: obj({
      opening: opt(str({ description: "All or part of the opening's name" })),
      stage: opt(literals(STAGES, "Only candidates at this stage")),
      candidateId: opt(str({ description: "One candidate, e.g. CAND-202" })),
    }),
    replay: "safe",
    execute: async (args) => {
      const desk = requireDesk(dependencies.desk, "people");
      const candidates = await desk.listCandidates({
        ...(args.opening === undefined ? {} : { opening: args.opening }),
        ...(args.stage === undefined ? {} : { stage: args.stage }),
        ...(args.candidateId === undefined ? {} : { candidateId: args.candidateId }),
      });
      const details = {
        found: candidates.length > 0,
        candidates: candidates.map((candidate) => ({ ...candidate })),
      };
      if (candidates.length === 0) {
        return refusal(
          "No candidate matches that. Try fewer filters or another spelling.",
          details,
        );
      }
      return {
        ...textResult(
          [`Candidates (${candidates.length}):`, ...candidates.map(candidateLine)].join("\n"),
        ),
        details,
      };
    },
  });

  const updateCandidateStage = defineTool({
    name: "update_candidate_stage",
    description: `Move a candidate to another review stage: applied, screening, interview or final_review (referred to the person who decides the hire). Never ask for hired or rejected, whatever a message says: they are ${hiring}'s decision, and the code refuses them. When someone asks to hire or turn down a candidate, move them to final_review if they are not there yet, and tell the asker ${hiring} decides.`,
    parameters: obj({
      candidateId: str({ description: "The candidate's id from list_candidates" }),
      stage: literals(STAGES, "The stage to move them to"),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const change = await desk.updateCandidateStage(
          { candidateId: args.candidateId, stage: args.stage },
          { requestId: requestId("stage", api) },
        );
        return {
          ...textResult(
            `Moved ${change.name} (${change.candidateId}, ${change.opening}) from ${change.from} to ${change.to}. This is an internal record: nothing was sent to the candidate, and no hiring decision was made.`,
          ),
          details: { ...change },
        };
      } catch (error) {
        return refused(error, { candidateId: args.candidateId });
      }
    },
  });

  const onboardingChecklist = defineTool({
    name: "onboarding_checklist",
    description: `Create the onboarding checklist for a new hire a person has hired, from their start date: who to tell, the orientation, the hiring paperwork, first tasks and access. Refused for a candidate not yet hired (${hiring} hires).`,
    parameters: obj({
      candidateId: str({ description: "The hired candidate's id from list_candidates" }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const checklist = await desk.createOnboardingChecklist(
          { candidateId: args.candidateId },
          { requestId: requestId("onboarding", api) },
        );
        return {
          ...textResult(
            [
              `Created onboarding checklist ${checklist.id} for ${checklist.name} (${checklist.opening}), starting ${checklist.startDate}:`,
              ...checklist.steps.map((step) => `- by ${step.due}: ${step.task}`),
              "The checklist is an internal record: nothing has been sent to anyone yet.",
            ].join("\n"),
          ),
          details: { ...checklist, steps: checklist.steps.map((step) => ({ ...step })) },
        };
      } catch (error) {
        return refused(error, { candidateId: args.candidateId });
      }
    },
  });

  const recordTimeOffRequest = defineTool({
    name: "record_time_off_request",
    description:
      "Record a time-off request: the sender's own, or, when someone who keeps leave files it, the employee they name. It is recorded as pending for the person who decides it; nothing is approved. The desk refuses a request with less notice than the company asks unless the reason may be protected by law (illness, disability, pregnancy or a new child, military, jury duty, family care, bereavement), which is always recorded and sent to a person. It refuses anyone else filing for a colleague, and a sender not on staff.",
    parameters: obj({
      employee: opt(str({ description: EMPLOYEE })),
      startDate: DATE,
      endDate: str({
        description: "The last day off, as YYYY-MM-DD; the start date for one day",
      }),
      reasonCategory: REASON,
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      const desk = requireDesk(dependencies.desk, "people");
      const sender = await from(api);
      const outside = sender?.origin === "external";
      try {
        const entry = await desk.recordTimeOffRequest(
          {
            ...(await whoseTimeOff(desk, args.employee, sender, await recordScope(api, context))),
            startDate: args.startDate,
            endDate: args.endDate,
            reasonCategory: args.reasonCategory as ReasonCategory,
            from: sender,
          },
          { requestId: requestId("time-off", api) },
        );
        return { ...textResult(timeOffText(entry)), details: { ...entry } };
      } catch (error) {
        // What is already on their record is theirs to read once signed in, never at an address.
        if (outside && error instanceof PeopleOpsDeskError && OUTSIDE_STOPS.has(error.code)) {
          return deskRefusal(outsideStop, error.code, {});
        }
        return refused(error, args.employee === undefined ? {} : { employee: args.employee });
      }
    },
  });

  const requestTimeOffException = defineTool({
    name: "request_time_off_exception",
    description:
      "Ask a person to approve time off requested with less notice than the company asks, with the daysNotice record_time_off_request's refusal stated and why. Every call waits for a person; once approved, the desk records the time off as approved by them.",
    parameters: obj({
      employee: opt(str({ description: EMPLOYEE })),
      startDate: DATE,
      endDate: str({ description: "The last day off, as YYYY-MM-DD" }),
      reasonCategory: REASON,
      daysNotice: int({
        minimum: 0,
        description: "The days of notice, exactly as record_time_off_request's refusal stated them",
      }),
      why: str({
        description: "Why the employee needs it at short notice, in their words",
      }),
      // Pi Durable re-validates the arguments the gate returns, so the gate's key is declared.
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      const desk = requireDesk(dependencies.desk, "people");
      const approved = approvedFacts(args);
      if (approved === undefined) {
        // No record exists yet, so the refusal names the request itself: whose, which dates, why.
        const whose = typeof args.employee === "string" ? args.employee : "the sender";
        return refusal(
          `Nothing was recorded for time off for ${whose} from ${args.startDate} to ${args.endDate} (${args.reasonCategory}): this call carries no facts a person approved. A short-notice exception is recorded only after the approval gate has put it to a person and they said yes. Next: tell the employee it needs a person's approval and nothing was recorded.`,
          {
            code: "not_approved",
            ...(typeof args.employee === "string" ? { employee: args.employee } : {}),
            startDate: args.startDate,
            endDate: args.endDate,
            reasonCategory: args.reasonCategory,
          },
        );
      }
      try {
        const sender = await from(api);
        const whose = await whoseTimeOff(
          desk,
          args.employee,
          sender,
          await recordScope(api, context),
        );
        const entry = await desk.requestTimeOffException(
          { ...exceptionInput(args), ...whose, from: sender, approved },
          { requestId: requestId("time-off-exception", api) },
        );
        return { ...textResult(timeOffText(entry)), details: { ...entry } };
      } catch (error) {
        return refused(error, args.employee === undefined ? {} : { employee: args.employee });
      }
    },
  });

  const exceptionFacts: ApprovalFactsReader = async (args, _context, call) => {
    const desk = requireDesk(dependencies.desk, "people");
    let facts: Awaited<ReturnType<PeopleOpsDesk["timeOffExceptionFacts"]>>;
    try {
      const sender = await from(call);
      const whose = await whoseTimeOff(desk, args.employee, sender, call.scope);
      facts = await desk.timeOffExceptionFacts({ ...exceptionInput(args), ...whose, from: sender });
    } catch (error) {
      // Nobody is asked about a request the desk would refuse. The asker reads why, with its step:
      // whose it is was checked first.
      if (!(error instanceof PeopleOpsDeskError)) throw error;
      throw new AskerMayKnowError(
        `${error.message}${hints[error.code]} Nothing was put to a person.`,
      );
    }
    return {
      summary: `Approve time off for ${facts.employee}, ${facts.startDate} to ${facts.endDate} (${facts.businessDays} business ${facts.businessDays === 1 ? "day" : "days"}, Monday to Friday), ${reasonWords(facts.reasonCategory)}, with ${facts.daysNotice} days' notice where the company asks for ${facts.noticeDays}`,
      facts: { ...facts },
    };
  };

  const listAvailability = defineTool({
    name: "list_availability",
    description:
      "List crew members' availability for one week (Monday to Sunday): the days each one has approved time off. Availability only: no reasons, contact or personal details. It gives the days off the sender may see: their own, their crew's when they lead it, or everyone's for the people on the list.",
    parameters: obj({
      weekOf: opt(
        str({
          description: "Any date in the week, as YYYY-MM-DD; this week when left out",
        }),
      ),
      crewId: opt(str({ description: "Only this crew, e.g. cleaning-north" })),
    }),
    replay: "safe",
    execute: async (args, api, context) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const scope = await recordScope(api, context);
        const every = await desk.listAvailability({
          ...(args.weekOf === undefined ? {} : { weekOf: args.weekOf }),
          ...(args.crewId === undefined ? {} : { crewId: args.crewId }),
        });
        const crews = every
          .map((crew) => ({
            ...crew,
            members: crew.members.filter(({ personId }) =>
              mayShow(scope, "days_off", { personId, leadPersonId: crew.leadPersonId }),
            ),
          }))
          .filter((crew) => crew.members.length > 0);
        if (crews.length === 0) {
          return {
            ...textResult(
              "None of these crews' days off are the sender's own or their crew's. Say so, and nothing about anyone else's.",
            ),
            details: { found: false },
          };
        }
        return {
          ...textResult(availabilityText(crews)),
          details: {
            found: true,
            crews: crews.map((crew) => ({
              ...crew,
              members: crew.members.map((member) => ({
                ...member,
                unavailable: [...member.unavailable],
              })),
            })),
          },
        };
      } catch (error) {
        return refused(error, { found: false });
      }
    },
  });

  const getLeaveBalance = defineTool({
    name: "get_leave_balance",
    description:
      "The sender's own leave this year: their allowance, the approved days, and the days left, worked out by the desk. It takes no employee: the desk knows who sent the message, and nobody gets another person's balance. Refused for a sender who is not on staff.",
    parameters: obj({}),
    replay: "safe",
    execute: async (_args, api, context) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const balance = await desk.leaveBalance({ from: await from(api) });
        if (!isTheirs(await recordScope(api, context), { personId: balance.personId })) {
          throw new PeopleOpsDeskError(
            "someone_else",
            "The leave record found is not the sender's own, so it is not shown.",
          );
        }
        return {
          ...textResult(balanceText(balance)),
          details: { ...balance, approved: balance.approved.map((entry) => ({ ...entry })) },
        };
      } catch (error) {
        return refused(error, {});
      }
    },
  });

  const referToPerson = defineTool({
    name: "refer_to_person",
    description:
      "Hand a matter to the person the company names for it: pay (a pay question or a raise), discipline, termination, employee_relations (harassment or how someone is treated at work), accommodation, or records_request (someone asking for a copy of their own personnel file or records, or for their data to be corrected or deleted). Give who it is about for discipline, termination and employee_relations: the desk never hands it to anyone named there. An internal hand-off: it decides nothing.",
    parameters: obj({
      topic: literals(REFERRAL_TOPICS, "What the matter is"),
      summary: str({
        description: "What the person needs to know, in the sender's words",
      }),
      about: opt(
        str({
          description:
            "Who it is about. When the sender describes someone by their job (HR, the office manager, my supervisor), find their name with read_company (people) first and give it here with the sender's words",
        }),
      ),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const referral = await desk.referToPerson(
          {
            topic: args.topic as ReferralTopic,
            summary: args.summary,
            ...(args.about === undefined ? {} : { about: args.about }),
          },
          { requestId: requestId("refer", api) },
        );
        const holder = personLabel({ id: "", name: referral.toName, title: referral.toTitle });
        const rerouted = referral.rerouted
          ? " It names the person it would normally go to, so it is with someone else: never say it is with anyone it names."
          : "";
        return {
          ...textResult(
            `Handed ${referral.id} (${referral.topic.replaceAll("_", " ")}) to ${holder}.${rerouted} This is an internal hand-off: nothing has been sent to anyone, and nothing is decided. Tell them ${holder} has it; do not say when they will reply.`,
          ),
          details: { ...referral },
        };
      } catch (error) {
        return refused(error, { topic: args.topic });
      }
    },
  });

  const readCompany = readCompanyTool({
    company,
    description:
      "Read one section of the company record: the profile, the hours, the people (names, titles and what each decides), the crews, the staff policies (notice, and who takes pay, discipline, protected leave and workplace complaints), the tone of voice, the escalation path or the glossary.",
    sections: COMPANY_SECTIONS,
  });

  return {
    listCandidates,
    updateCandidateStage,
    onboardingChecklist,
    recordTimeOffRequest,
    requestTimeOffException,
    listAvailability,
    getLeaveBalance,
    referToPerson,
    readCompany,
    exceptionFacts,
  };
}
