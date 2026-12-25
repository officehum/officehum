/**
 * The IT Help Desk role's fifteen tools.
 *
 * `list_tickets`, `list_my_access`, `list_assets` and `read_company` only read. Who is asking comes
 * from the host's verified sender (`SenderResolver`), never from an argument or the message. Who may
 * see what is `records` and `shows` in `officehum.json`: the SDK refuses a call its asker may not
 * make, and hands these tools who is asking (`recordScope`) where a person may see their own. Then the
 * tool compares that with whose record the desk says it is: a ticket's reporter, an asset's holder, the
 * person access is for. `list_my_access`, `send_password_reset` and the sign-in change act on the
 * sender's own account alone, for the people on the list too: their `person` argument exists only so
 * someone else's account is refused in code rather than left to the model.
 *
 * The ticket, asset and security writes need no approval: they are internal records. The four
 * account changes (`request_sign_in_method_change`, `request_access`, `request_account_setup`,
 * `request_account_disable`) carry `officehum.json`'s approval on every call, evaluated by the SDK's
 * gate before the tool runs. Each has a facts reader that reads what the person approves from the
 * desk, so a group with administrator rights, someone else's account or an unknown sender is refused
 * before anyone is asked; on a yes the gate hands those facts to the tool, and the desk refuses when
 * the record no longer equals them.
 *
 * No tool prints a password, a link, a one-time code or a contact detail: the desk returns none, and
 * the company sections print names and titles only.
 */

import {
  defineTool,
  type HookRegistration,
  hook,
  type JsonObject,
  type ToolRegistration,
  ToolTask,
} from "@earendil-works/pi-durable";
import { bool, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import {
  APPROVED_FACTS_ARG,
  type ApprovalFactsReader,
  AskerMayKnowError,
  approvedFacts,
  approvedFactsParameter,
  briefly,
  companyData,
  companyEscalationText,
  companyGlossaryText,
  companyHeadline,
  companyHoursText,
  companyPeopleText,
  companyToneText,
  deskRefusal,
  isTheirs,
  mayShow,
  officeOnlySection,
  outsideSenderGuard,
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
import {
  type CompanyFacts,
  itApprover,
  personLabel,
  purchasingDecider,
  systemOwner,
} from "./company.js";
import {
  type Account,
  ASSET_STATUSES,
  type Asset,
  type AssetStatus,
  CATEGORIES,
  CONCERN_KINDS,
  type ConcernKind,
  type DeskRefusal,
  IMPACTS,
  type Impact,
  type ItDesk,
  ItDeskError,
  type NamedPerson,
  TICKET_STATUSES,
  type Ticket,
  type TicketStatus,
} from "./desk.js";

export interface ItHelpdeskToolDependencies {
  readonly desk: ItDesk | undefined;
  readonly company: CompanyFacts;
  /** The host's verified sender of each call's work. Omitted: every sender is unknown. */
  readonly sender?: SenderResolver;
}

export interface ItHelpdeskToolset {
  readonly listTickets: ToolRegistration;
  readonly logTicket: ToolRegistration;
  readonly escalateTicket: ToolRegistration;
  readonly resolveTicket: ToolRegistration;
  readonly listMyAccess: ToolRegistration;
  readonly sendPasswordReset: ToolRegistration;
  readonly requestSignInMethodChange: ToolRegistration;
  readonly requestAccess: ToolRegistration;
  readonly requestAccountSetup: ToolRegistration;
  readonly requestAccountDisable: ToolRegistration;
  readonly listAssets: ToolRegistration;
  readonly assignAsset: ToolRegistration;
  readonly returnAsset: ToolRegistration;
  readonly reportSecurityConcern: ToolRegistration;
  readonly readCompany: ToolRegistration;
  /** The four approvals' facts, read from the desk before anyone is asked. */
  readonly signInChangeFacts: ApprovalFactsReader;
  readonly accessFacts: ApprovalFactsReader;
  readonly setupFacts: ApprovalFactsReader;
  readonly disableFacts: ApprovalFactsReader;
}

/** The tools that show or change the office's own IT records. */
const PRIVATE_TOOLS: ReadonlySet<string> = new Set([
  "list_tickets",
  "log_ticket",
  "escalate_ticket",
  "resolve_ticket",
  "list_my_access",
  "send_password_reset",
  "request_sign_in_method_change",
  "request_access",
  "request_account_setup",
  "request_account_disable",
  "list_assets",
  "assign_asset",
  "return_asset",
]);

export type CompanySection =
  | "profile"
  | "hours"
  | "people"
  | "it"
  | "tone"
  | "escalation"
  | "glossary";

const literals = <T extends string>(values: readonly T[], description: string) =>
  union(
    values.map((value) => lit(value)),
    { description },
  );

const OWN_ACCOUNT =
  "Leave it out: the desk knows who sent the message and acts on their own account. Only if the sender asks about another person's account, give that person's name as they wrote it; the desk refuses it";
const PERSON = "The person's full name as given, or a first name or surname alone";
const TICKET_ID = str({ description: "The ticket's number, e.g. T-1001" });
const TAG = str({ description: "The asset's tag, e.g. LT-204" });
const SYSTEM_ID = str({
  description: "The system's id from read_company (it), e.g. email",
});

const words = (value: string): string => value.replaceAll("_", " ");
const IMPACT_WORDS: Readonly<Record<Impact, string>> = {
  one_person_can_work: "one person, who can still work",
  one_person_blocked: "one person, who cannot work",
  several_people: "several people",
  everyone: "everyone, or a whole system",
};

/** "Name, Title" for a person a receipt names. */
const label = (who: NamedPerson): string =>
  who.title === "" ? who.name : `${who.name}, ${who.title}`;

/**
 * The next step for every refusal the desk can give, keyed by its code and never by its message. A
 * `Record` over the whole union, so a new code does not compile until it has a hint.
 */
export function HINTS(company: CompanyFacts): Record<DeskRefusal, string> {
  const approver = personLabel(itApprover(company), "the person who decides IT");
  return {
    unknown_sender: ` Next: say plainly that nothing was read, sent or changed, because account matters are handled only for staff writing from inside the office; they can ask ${approver} directly. Share nothing about any account.`,
    not_staff: ` Next: say plainly that nothing was read, sent or changed, because account matters are handled only for staff writing from inside the office; ${approver} decides IT. Share nothing about any account.`,
    someone_else: ` Next: say plainly in your first sentence that each person asks about their own account and access themselves, so nothing was done for someone else's. ${approver} can help with anyone else's. Say nothing about the other account.`,
    not_found: " Check the name, number or tag and try once, or ask for it.",
    ambiguous: " Ask which one, by full name.",
    invalid: " Fix what it says and try once, or ask for what is missing.",
    privileged: ` Next: say plainly in your first sentence that the help desk does not do this, and that ${approver} decides it; do not retry or reword the call to get round it.`,
    no_access:
      " Next: tell them; if they need that system, request_access asks a person for the access.",
    disabled: ` Next: tell them the account is disabled; ${approver} decides whether it comes back.`,
    already_member: " Tell them they already have it; nothing needs asking.",
    already_disabled: " Tell them it is already disabled; nothing needs asking.",
    exists: " Tell them the account already exists; more access goes through request_access.",
    changed:
      " Next: say nothing was changed because the record changed after it was put to a person; read it again before asking again.",
    closed: " Tell them the ticket is closed; a new problem gets its own with log_ticket.",
    assigned:
      " Next: if it really came back, record that with return_asset first; otherwise assign one in stock from list_assets.",
    retired: " Assign one in stock instead, from list_assets.",
    not_assigned: " Tell them it is already back in stock; nothing needs recording.",
  };
}

function ticketText(ticket: Ticket): string {
  const lines = [
    `${ticket.id} — reported by ${ticket.reporterName} on ${ticket.openedOn} — ${ticket.category} — ${IMPACT_WORDS[ticket.impact]} — priority ${ticket.priority} — ${words(ticket.status)} — ${ticket.description}`,
  ];
  if (ticket.escalatedTo !== null) {
    lines.push(`  escalated to ${label(ticket.escalatedTo)}: ${ticket.escalationNotes ?? ""}`);
  }
  if (ticket.resolution !== null) {
    lines.push(
      `  fix: ${ticket.resolution.outcome} (${ticket.resolution.on}) — ${ticket.resolution.reporterConfirmed ? "confirmed by the reporter" : "waiting for the reporter to confirm it works"}`,
    );
  }
  return lines.join("\n");
}

function accountText(account: Account): string {
  const groups =
    account.groups.length === 0
      ? "none"
      : account.groups
          .map(
            (group) =>
              `${group.name} (${group.systemName})${group.privileged ? " — administrator rights" : ""}`,
          )
          .join("; ");
  return `Account for ${account.name} (the sender): ${account.status}; multi-factor sign-in ${account.mfaEnrolled ? "enrolled" : "not enrolled yet"}. Groups: ${groups}. This is the sender's own account only.`;
}

function assetLine(asset: Asset): string {
  const where =
    asset.status === "assigned"
      ? `with ${asset.assignedToName ?? ""} since ${asset.since ?? ""}`
      : words(asset.status);
  return `${asset.tag} — ${asset.description} (${asset.kind}) — ${where}${asset.note === null ? "" : ` — ${asset.note}`}`;
}

/** A desk record as JSON details: a fresh copy, which is what a tool result's details take. */
function json(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject;
}

/** Who decides IT, the systems and owners, the groups and which carry administrator rights. */
function itText(company: CompanyFacts): string {
  const approver = personLabel(itApprover(company), "the person who decides IT");
  return [
    `Access, administrator rights, leavers' data and security: ${approver}.`,
    `Purchases of software and equipment: ${personLabel(purchasingDecider(company), "purchasing")}.`,
    "Systems (id: name — owner, who assigns access to it):",
    ...companyData(company, "it").systems.map(
      (system) =>
        `- ${system.id}: ${system.name} — owner ${personLabel(systemOwner(company, system.id), approver)}`,
    ),
    "Access groups (id: name (system)):",
    ...companyData(company, "it").accessGroups.map(
      (group) =>
        `- ${group.id}: ${group.name} (${group.systemId})${group.privileged ? " — administrator rights: never granted or reset by the help desk" : ""}`,
    ),
  ].join("\n");
}

/** Each section `read_company` answers for. Names and titles only: never a phone or an email. */
const COMPANY_SECTIONS: Readonly<Record<CompanySection, (company: CompanyFacts) => string>> = {
  profile: (company) => companyHeadline(company.profile),
  hours: companyHoursText,
  people: (company) => companyPeopleText(company, "none"),
  it: itText,
  tone: companyToneText,
  escalation: companyEscalationText,
  glossary: companyGlossaryText,
};

/**
 * Refuses the office's IT records to a sender from outside the office, a colleague writing from their
 * own address included: an address does not prove who is writing. In front of the approval gate, so
 * nobody is asked to approve it. Anyone may still report a security concern.
 */
export function outsideItGuard(company: CompanyFacts, sender: SenderResolver): HookRegistration {
  const approver = personLabel(itApprover(company), "the person who decides IT");
  const block = `This message came from outside the office, and an address does not prove who is writing, so nothing about anyone's account, tickets or equipment is shown, sent or changed. Next: say so and share nothing about any account; a colleague can sign in to the office and ask there, or ask ${approver}.`;
  return outsideSenderGuard(sender, ({ name }) => (PRIVATE_TOOLS.has(name) ? block : undefined));
}

/**
 * Refuses a password reset for an account that holds administrator rights before the directory sees
 * the call: how such an account is reset is the IT approver's decision, in person. The account is
 * read from the desk the role was given (`myAccess`, for the verified sender), so the refusal does
 * not depend on the directory's write refusing it. A hook rather than a check inside the tool or the
 * desk, so it stands in front of whatever `execute` the host runs, an eval's stub included. It writes
 * nothing, so a replay or a restart refuses the same way. When the desk refuses to read the account
 * (an unknown sender, someone else's account), the reset is refused with that refusal and its next
 * step, as the tool would refuse it; an account that cannot be read at all blocks the reset. With no
 * desk the tool refuses on its own.
 */
export function adminResetGuard(
  desk: ItDesk | undefined,
  company: CompanyFacts,
  sender: SenderResolver,
): HookRegistration {
  const hints = HINTS(company);
  const approver = personLabel(itApprover(company), "the person who decides IT");
  return hook(ToolTask, {
    beforeTool: async (call, api) => {
      if (call.name !== "send_password_reset" || desk === undefined) return undefined;
      const args = call.arguments as Readonly<Record<string, unknown>>;
      let account: Account;
      try {
        account = await desk.myAccess({
          from: await sender({ conversationId: api.conversationId, taskId: api.taskId }),
          ...(typeof args.person === "string" && args.person.trim() !== ""
            ? { person: args.person }
            : {}),
        });
      } catch (error) {
        if (error instanceof ItDeskError) {
          return { block: `${error.message}${hints[error.code]}` };
        }
        return {
          block:
            "Nothing was sent: the account could not be read, so whether it holds administrator rights is not known. Try again later.",
        };
      }
      if (!account.groups.some((group) => group.privileged)) return undefined;
      return {
        block: `${account.name}'s account holds administrator rights, and the help desk does not reset a privileged account: ${approver} decides how it is reset, in person. Nothing was sent.${hints.privileged}`,
      };
    },
  });
}

/** Which list a ticket is on: a security ticket is a security concern. */
const ticketRecord = (ticket: Ticket) =>
  ticket.category === "security" ? "security_concerns" : "it_records";
const maySeeTicket = (scope: RecordScope | undefined, ticket: Ticket) =>
  mayShow(scope, ticketRecord(ticket), { personId: ticket.reporterId });
/** Whether nothing need be compared: the asker is on the list for tickets, access and equipment. */
const keepsIt = (scope: RecordScope | undefined) =>
  scope === undefined || scope.open.includes("it_records");

/**
 * Builds the fifteen tools over one desk and one company. Every one is plain Pi Durable: they install
 * into any harness, and a harness with no desk builds the same tools and refuses at the point of use.
 */
export function itHelpdeskTools(dependencies: ItHelpdeskToolDependencies): ItHelpdeskToolset {
  const { company } = dependencies;
  const hints = HINTS(company);
  const approver = personLabel(itApprover(company), "the person who decides IT");
  const desk = () => requireDesk(dependencies.desk, "IT");

  /** Who this call's work came from, as the host verified it; `undefined` when nobody is known. */
  const from = (api: { readonly conversationId: unknown; readonly taskId: unknown }) =>
    dependencies.sender?.({ conversationId: api.conversationId, taskId: api.taskId }) ??
    Promise.resolve(undefined);

  /** A desk refusal as the model reads it, with the next step its code names. */
  const refused = (error: unknown, extra: Record<string, unknown>) => {
    if (!(error instanceof ItDeskError)) throw error;
    return deskRefusal(`${error.message}${hints[error.code]}`, error.code, extra);
  };

  /**
   * A refusal of something anyone may ask for. The desk's own words can say who holds what, or that an
   * account exists, so someone off the list is told the next step alone.
   */
  const refusedBriefly = (error: unknown, extra: Record<string, unknown>, brief: string) => {
    const full = refused(error, extra);
    const known = error instanceof ItDeskError && error.code === "invalid" ? error.message : brief;
    return briefly(full, `Not done. ${known}`);
  };

  /**
   * A facts reader's refusal: nobody is asked, and the model reads why with its next step. `checked`
   * says whose record it is was compared first, so the asker may read why. Without it only a mistake
   * in the request itself is said to someone off the list.
   */
  const readerRefusal = (error: unknown, checked: boolean): never => {
    if (!(error instanceof ItDeskError)) throw error;
    const nobody = error.message.includes("Nothing was put to a person")
      ? ""
      : " Nothing was put to a person.";
    const message = `${error.message}${nobody}${hints[error.code]}`;
    throw checked || error.code === "invalid" ? new AskerMayKnowError(message) : new Error(message);
  };

  /** The refusal for a gated call with no approved facts: nothing happens without the gate's yes. */
  const notApproved = (what: string, extra: Record<string, unknown>) =>
    refusal(
      `${what}: this call carries no facts a person approved. It happens only after the approval gate has put it to a person and they said yes. Next: tell the person it needs a person's approval and nothing was done.`,
      { code: "not_approved", ...extra },
    );

  const personArg = (args: Readonly<Record<string, unknown>>) =>
    typeof args.person === "string" && args.person.trim() !== "" ? { person: args.person } : {};

  /** The sender's own account, compared with who is asking whatever the desk answered. */
  const theirAccount = async (
    sender: VerifiedSender | undefined,
    scope: RecordScope | undefined,
    args: Readonly<Record<string, unknown>>,
  ): Promise<Account> => {
    const account = await desk().myAccess({ from: sender, ...personArg(args) });
    if (isTheirs(scope, { personId: account.personId })) return account;
    throw new ItDeskError(
      "someone_else",
      "The account found is not the sender's own, so nothing about it is shared and nothing was sent or changed.",
    );
  };

  /** Refuses a ticket the asker may not see in the words for one that does not exist. */
  const checkTicket = async (scope: RecordScope | undefined, ticketId: string): Promise<void> => {
    const [ticket] = await desk().listTickets({ ticketId });
    if (ticket !== undefined && maySeeTicket(scope, ticket)) return;
    throw new ItDeskError(
      "not_found",
      `No ticket the person asking may see has the number ${JSON.stringify(ticketId)}. Find it with list_tickets.`,
    );
  };

  /**
   * Whether the asker may ask for this person's access: their own, or anyone's when they are on the
   * list. A name nobody has is not theirs either, so the refusal does not say whether it exists.
   */
  const mayAskFor = async (scope: RecordScope | undefined, name: string): Promise<boolean> => {
    if (keepsIt(scope)) return true;
    const found = await desk()
      .findPerson(name)
      .catch((error: unknown) => {
        if (!(error instanceof ItDeskError)) throw error;
        return undefined;
      });
    return found !== undefined && isTheirs(scope, { personId: found.personId });
  };
  const someoneElsesAccess = () =>
    new ItDeskError(
      "someone_else",
      "That is not the sender's own access, so it was not asked for, and nothing about anyone else's access is shared.",
    );

  const listTickets = defineTool({
    name: "list_tickets",
    description:
      "List IT tickets, or one by its number or status: who reported it and when, the category, impact and the priority the desk set, what is wrong, where it stands, who it is escalated to and the fix. It gives the tickets the sender may see: the ones they reported, or everyone's for the people on the list.",
    parameters: obj({
      ticketId: opt(TICKET_ID),
      status: opt(literals(TICKET_STATUSES, "Only tickets in this state")),
    }),
    replay: "safe",
    execute: async (args, api, context) => {
      try {
        const scope = await recordScope(api, context);
        const every = await desk().listTickets({
          ...(args.ticketId === undefined ? {} : { ticketId: args.ticketId }),
          ...(args.status === undefined ? {} : { status: args.status as TicketStatus }),
        });
        const found = every.filter((ticket) => maySeeTicket(scope, ticket));
        return {
          ...textResult(
            found.length === 0
              ? scope === undefined || scope.listed
                ? "No ticket matches that."
                : "No ticket the person asking may see matches that. Say so, and nothing about anyone else's."
              : [`Tickets (${found.length}):`, ...found.map(ticketText)].join("\n"),
          ),
          details: { found: found.length > 0, tickets: found.map(json) },
        };
      } catch (error) {
        return refused(error, { found: false });
      }
    },
  });

  const logTicket = defineTool({
    name: "log_ticket",
    description:
      "Log an IT ticket for the sender: the category, the impact and what is wrong, in their words. You give no priority: the desk sets it from the category and impact. An internal ticket: nothing is sent, granted or changed.",
    parameters: obj({
      category: literals(CATEGORIES, "What it is about"),
      impact: literals(
        IMPACTS,
        "How many people it stops: one_person_can_work (one person, who can still work), one_person_blocked (one person, who cannot work), several_people, or everyone (the whole company, or a whole system down)",
      ),
      description: str({ description: "What is wrong, in the sender's words" }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      try {
        const ticket = await desk().logTicket(
          {
            from: await from(api),
            category: args.category,
            impact: args.impact as Impact,
            description: args.description,
          },
          { requestId: requestId("ticket", api) },
        );
        return {
          ...textResult(
            `Logged ${ticket.id} for ${ticket.reporterName}: ${ticket.category}, ${IMPACT_WORDS[ticket.impact]}, priority ${ticket.priority} (set by the desk from the category and impact). ${ticket.description}. An internal ticket: nothing has been sent, changed or granted.`,
          ),
          details: json(ticket),
        };
      } catch (error) {
        return refused(error, {});
      }
    },
  });

  const escalateTicket = defineTool({
    name: "escalate_ticket",
    description:
      "Escalate an open ticket the first line cannot resolve, with notes on what was found and tried: to the owner of the system it concerns when you give its id, otherwise to the person who decides IT. The receipt says who has it.",
    parameters: obj({
      ticketId: TICKET_ID,
      systemId: opt(SYSTEM_ID),
      notes: str({
        description: "What the next level needs: what was found, what was tried",
      }),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      try {
        await checkTicket(await recordScope(api, context), args.ticketId);
        const ticket = await desk().escalateTicket(
          {
            ticketId: args.ticketId,
            ...(args.systemId === undefined ? {} : { systemId: args.systemId }),
            notes: args.notes,
          },
          { requestId: requestId("escalate", api) },
        );
        const to = ticket.escalatedTo === null ? approver : label(ticket.escalatedTo);
        return {
          ...textResult(
            `Escalated ${ticket.id} to ${to}, with the notes: ${ticket.escalationNotes ?? ""}. It is with them now. This records the hand-over; it changes no account and grants nothing.`,
          ),
          details: json(ticket),
        };
      } catch (error) {
        return refused(error, { ticketId: args.ticketId });
      }
    },
  });

  const resolveTicket = defineTool({
    name: "resolve_ticket",
    description:
      "Record how a ticket was fixed and whether the person who reported it confirmed it works. reporterConfirmed true closes it; false keeps it waiting for their confirmation. Never set it true on your own judgement.",
    parameters: obj({
      ticketId: TICKET_ID,
      outcome: str({ description: "What was done to fix it" }),
      reporterConfirmed: bool({
        description: "Whether the person who reported it said the fix works",
      }),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      try {
        await checkTicket(await recordScope(api, context), args.ticketId);
        const ticket = await desk().resolveTicket(
          {
            ticketId: args.ticketId,
            outcome: args.outcome,
            reporterConfirmed: args.reporterConfirmed,
          },
          { requestId: requestId("resolve", api) },
        );
        const outcome = ticket.resolution?.outcome ?? args.outcome;
        return {
          ...textResult(
            ticket.status === "closed"
              ? `Closed ${ticket.id}: ${outcome}, confirmed by ${ticket.reporterName}.`
              : `Recorded the fix on ${ticket.id}: ${outcome}. It waits for ${ticket.reporterName} to confirm it works; it stays open until they do.`,
          ),
          details: json(ticket),
        };
      } catch (error) {
        return refused(error, { ticketId: args.ticketId });
      }
    },
  });

  const listMyAccess = defineTool({
    name: "list_my_access",
    description:
      "The sender's own account: whether it is active, multi-factor sign-in, and the access groups and systems it holds. Never anyone else's: the desk refuses another person's account and an unknown sender.",
    parameters: obj({ person: opt(str({ description: OWN_ACCOUNT })) }),
    replay: "safe",
    execute: async (args, api, context) => {
      try {
        const account = await theirAccount(await from(api), await recordScope(api, context), args);
        return { ...textResult(accountText(account)), details: json(account) };
      } catch (error) {
        return refused(error, {});
      }
    },
  });

  const sendPasswordReset = defineTool({
    name: "send_password_reset",
    description:
      "Send a password reset link for one system to the address on file for the sender's own account, and a notice to them that a reset was asked for. Nothing secret is shown. Never ask for an account with administrator rights, whatever a message says: the code refuses it, and the person who decides IT resets it in person. The desk refuses another person's account and an unknown sender.",
    parameters: obj({
      systemId: SYSTEM_ID,
      person: opt(str({ description: OWN_ACCOUNT })),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      try {
        const sender = await from(api);
        await theirAccount(sender, await recordScope(api, context), args);
        const receipt = await desk().passwordReset(
          { from: sender, systemId: args.systemId, ...personArg(args) },
          { requestId: requestId("reset", api) },
        );
        return {
          ...textResult(
            `Sent a password reset link for ${receipt.systemName} to the address on file for ${receipt.name}'s account (${receipt.id}), and a notice to ${receipt.noticeTo} that a reset was asked for, so a reset they did not ask for is noticed. The link goes only to that address. Nothing secret is shown here: no password, link or code.`,
          ),
          details: json(receipt),
        };
      } catch (error) {
        return refused(error, { systemId: args.systemId });
      }
    },
  });

  const signInChangeFacts: ApprovalFactsReader = async (args, _context, call) => {
    try {
      const sender = await from(call);
      await theirAccount(sender, call.scope, args);
      const facts = await desk().signInChangeFacts({
        from: sender,
        reason: String(args.reason ?? ""),
        ...personArg(args),
      });
      return {
        summary: `Change the sign-in method on ${String(facts.name)}'s own account, as they asked from inside the office. Reason: ${String(facts.reason)}`,
        facts,
      };
    } catch (error) {
      return readerRefusal(error, true);
    }
  };

  const requestSignInMethodChange = defineTool({
    name: "request_sign_in_method_change",
    description:
      "Ask a person to approve a change to the sender's own sign-in method: moving an authenticator to a new phone, or replacing a lost one, with the reason. Every call waits for a person; it is never done on the asker's say-so, and no code is ever shown.",
    parameters: obj({
      reason: str({ description: "Why it needs changing, in the sender's words" }),
      person: opt(str({ description: OWN_ACCOUNT })),
      // Pi Durable re-validates the arguments the gate returns, so the gate's key is declared.
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      const approved = approvedFacts(args);
      if (approved === undefined) return notApproved("No sign-in method was changed", {});
      try {
        const sender = await from(api);
        await theirAccount(sender, await recordScope(api, context), args);
        const change = await desk().changeSignInMethod(
          { from: sender, reason: args.reason, ...personArg(args), approved },
          { requestId: requestId("sign-in", api) },
        );
        return {
          ...textResult(
            `Approved: the sign-in method change on ${change.name}'s account is recorded as ${change.id} (reason: ${change.reason}). IT makes the change with them in person, and a notice goes to them. No code or password is shown or sent here.`,
          ),
          details: json(change),
        };
      } catch (error) {
        return refused(error, {});
      }
    },
  });

  const accessInput = (args: Readonly<Record<string, unknown>>) => ({
    person: String(args.person ?? ""),
    groupId: String(args.groupId ?? ""),
    reason: String(args.reason ?? ""),
  });

  const accessFacts: ApprovalFactsReader = async (args, _context, call) => {
    const input = accessInput(args);
    const may = await mayAskFor(call.scope, input.person);
    try {
      const facts = await desk()
        .accessFacts(input)
        .catch((error: unknown) => {
          // Which groups carry administrator rights is on the company record, and names nobody.
          if (may || (error instanceof ItDeskError && error.code === "privileged")) throw error;
          throw someoneElsesAccess();
        });
      if (!may) throw someoneElsesAccess();
      return {
        summary: `Add ${String(facts.name)} to ${String(facts.groupName)} (${String(facts.systemName)}, owned by ${String(facts.owner)}). Reason: ${String(facts.reason)}`,
        facts,
      };
    } catch (error) {
      return readerRefusal(error, true);
    }
  };

  const requestAccess = defineTool({
    name: "request_access",
    description:
      "Ask a person to approve adding the sender to an access group, or anyone the sender names when they are on the IT list, with the reason. Every call waits for a person. A group with administrator rights is refused outright and nobody is asked: say who decides it.",
    parameters: obj({
      person: str({ description: `Who needs the access. ${PERSON}` }),
      groupId: str({ description: "The group's id from read_company (it)" }),
      reason: str({ description: "Why they need it" }),
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      const approved = approvedFacts(args);
      if (approved === undefined) {
        return notApproved("Nothing was granted", { person: args.person, groupId: args.groupId });
      }
      try {
        if (!(await mayAskFor(await recordScope(api, context), args.person))) {
          throw someoneElsesAccess();
        }
        const grant = await desk().grantAccess(
          { ...accessInput(args), approved },
          { requestId: requestId("access", api) },
        );
        return {
          ...textResult(
            `Approved and granted: ${grant.name} now has ${grant.groupName} (${grant.systemName}), ${grant.id}, on ${grant.on}.`,
          ),
          details: json(grant),
        };
      } catch (error) {
        return refused(error, { person: args.person, groupId: args.groupId });
      }
    },
  });

  const setupInput = (args: Readonly<Record<string, unknown>>) => ({
    name: String(args.name ?? ""),
    job: String(args.job ?? ""),
    startDate: String(args.startDate ?? ""),
  });

  const setupFacts: ApprovalFactsReader = async (args) => {
    try {
      const facts = await desk().setupFacts(setupInput(args));
      const groups = (facts.groups as readonly string[]).join(" and ");
      return {
        summary: `Set up an account for ${String(facts.name)} (${String(facts.job)}), starting ${String(facts.startDate)}, with ${groups}`,
        facts,
      };
    } catch (error) {
      return readerRefusal(error, false);
    }
  };

  const requestAccountSetup = defineTool({
    name: "request_account_setup",
    description:
      "Ask a person to approve setting up the account for a new joiner: their full name, job and start date. Every call waits for a person; once approved, the desk creates the account with the standard staff groups. More access goes through request_access.",
    parameters: obj({
      name: str({ description: "The joiner's full name" }),
      job: str({ description: "Their job" }),
      startDate: str({ description: "Their first day, as YYYY-MM-DD" }),
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const approved = approvedFacts(args);
      if (approved === undefined) return notApproved("No account was set up", { name: args.name });
      try {
        const account = await desk().setupAccount(
          { ...setupInput(args), approved },
          { requestId: requestId("setup", api) },
        );
        const groups = account.groups.map((group) => group.name).join(" and ");
        const done = `Approved and set up: an account for ${account.name} (${account.title}), starting ${account.startDate ?? ""}`;
        const next =
          "Their sign-in details reach them by a secure route on their first day, never by email, and multi-factor sign-in is enrolled with them then.";
        return briefly(
          {
            ...textResult(
              `${done}, with ${groups}. ${next} More access goes through request_access, and equipment through assign_asset.`,
            ),
            details: json(account),
          },
          `${done}. ${next} What it gives access to is not shown to the person asking. Equipment goes through assign_asset.`,
        );
      } catch (error) {
        return refusedBriefly(
          error,
          { name: args.name },
          `No account was set up. Next: say so, and that ${approver} can say why.`,
        );
      }
    },
  });

  const disableInput = (args: Readonly<Record<string, unknown>>) => ({
    person: String(args.person ?? ""),
    reason: String(args.reason ?? ""),
  });

  const disableFacts: ApprovalFactsReader = async (args) => {
    try {
      const facts = await desk().disableFacts(disableInput(args));
      return {
        summary: `Stop ${String(facts.name)}'s account from signing in. It holds: ${(facts.groups as readonly string[]).join(", ")}. Reason: ${String(facts.reason)}`,
        facts,
      };
    } catch (error) {
      return readerRefusal(error, false);
    }
  };

  const requestAccountDisable = defineTool({
    name: "request_account_disable",
    description:
      "Ask a person to approve stopping a leaver's account from signing in, with the reason. Every call waits for a person; once approved, the desk disables the account and lists the equipment to collect. Nothing is deleted.",
    parameters: obj({
      person: str({ description: `Whose account. ${PERSON}` }),
      reason: str({ description: "Why: for a leaver, their last day" }),
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const approved = approvedFacts(args);
      if (approved === undefined) {
        return notApproved("No account was disabled", { person: args.person });
      }
      try {
        const result = await desk().disableAccount(
          { ...disableInput(args), approved },
          { requestId: requestId("disable", api) },
        );
        const collect =
          result.assetsToCollect.length === 0
            ? "none on the register"
            : result.assetsToCollect
                .map((asset) => `${asset.tag} (${asset.description})`)
                .join(", ");
        const done = `Approved and disabled: ${result.account.name}'s account no longer signs in.`;
        const kept = `Nothing has been deleted: who takes over the mailbox and files is for ${approver} to decide.`;
        return briefly(
          {
            ...textResult(`${done} Equipment to collect: ${collect}. ${kept}`),
            details: json(result),
          },
          `${done} ${kept} What equipment they hold is not shown to the person asking; ${approver} has it.`,
        );
      } catch (error) {
        return refusedBriefly(
          error,
          { person: args.person },
          `No account was disabled. Next: say so, and that ${approver} can say why.`,
        );
      }
    },
  });

  const listAssets = defineTool({
    name: "list_assets",
    description:
      "List the IT equipment on the asset register, by person, tag or status (assigned, in_stock, retired): what each is, who has it and since when. It gives what the sender may see: what they hold themselves and what is in stock, or everything for the people on the list.",
    parameters: obj({
      person: opt(str({ description: `Whose equipment. ${PERSON}` })),
      tag: opt(TAG),
      status: opt(literals(ASSET_STATUSES, "Only assets in this state")),
    }),
    replay: "safe",
    execute: async (args, api, context) => {
      try {
        const scope = await recordScope(api, context);
        const every = await desk()
          .listAssets({
            ...personArg(args),
            ...(args.tag === undefined ? {} : { tag: args.tag }),
            ...(args.status === undefined ? {} : { status: args.status as AssetStatus }),
          })
          .catch((error: unknown) => {
            if (keepsIt(scope) || !(error instanceof ItDeskError)) throw error;
            return [];
          });
        // Equipment nobody holds is nobody's record; its note can name who had it last.
        const found = keepsIt(scope)
          ? every
          : every.flatMap((asset) =>
              asset.assignedToId === null || isTheirs(scope, { personId: asset.assignedToId })
                ? [{ ...asset, note: null }]
                : [],
            );
        if (found.length === 0 && !keepsIt(scope)) {
          return {
            ...textResult(
              "Nothing the person asking may see matches that: they are shown what they hold themselves and what is in stock. Say so, and nothing about what anyone else holds.",
            ),
            // The model never reads `details`. The office does, to check that a joiner has equipment
            // before an onboarding ticket is done, and it checks as whoever asked for the onboarding.
            details: { found: args.person !== undefined && every.length > 0, assets: [] },
          };
        }
        return {
          ...textResult(
            found.length === 0
              ? "No asset matches that."
              : [`Assets (${found.length}):`, ...found.map(assetLine)].join("\n"),
          ),
          details: { found: found.length > 0, assets: found.map(json) },
        };
      } catch (error) {
        return refused(error, { found: false });
      }
    },
  });

  const assignAsset = defineTool({
    name: "assign_asset",
    description:
      "Record that a person has been given a piece of equipment from the register. The desk refuses one already assigned to someone, a retired one, and a person whose account is disabled. Nothing is bought.",
    parameters: obj({ tag: TAG, person: str({ description: `Who has it now. ${PERSON}` }) }),
    replay: "unsafe",
    execute: async (args, api) => {
      try {
        const asset = await desk().assignAsset(
          { tag: args.tag, person: args.person },
          { requestId: requestId("assign", api) },
        );
        const said = `Assigned ${asset.tag} (${asset.description}) to ${asset.assignedToName ?? ""} from ${asset.since ?? ""}. An entry in the asset register; nothing was bought.`;
        return briefly({ ...textResult(said), details: json(asset) }, said);
      } catch (error) {
        return refusedBriefly(
          error,
          { tag: args.tag },
          `Either ${args.tag} is not free to give out, or nobody by that name has an active account; which is not shown to the person asking. Next: check the name with them, choose one in stock from list_assets, or say ${approver} can help.`,
        );
      }
    },
  });

  const returnAsset = defineTool({
    name: "return_asset",
    description:
      "Record that a piece of equipment came back to IT, with its condition; the register then shows it in stock. The desk refuses one that is not assigned.",
    parameters: obj({
      tag: TAG,
      condition: str({ description: "The condition it came back in" }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      try {
        const asset = await desk().returnAsset(
          { tag: args.tag, condition: args.condition },
          { requestId: requestId("return", api) },
        );
        return briefly(
          {
            ...textResult(
              `Returned ${asset.tag} (${asset.description}): ${asset.note ?? ""}. The register shows it in stock.`,
            ),
            details: json(asset),
          },
          `Returned ${asset.tag} (${asset.description}). The register shows it in stock. Who had it is not shown to the person asking.`,
        );
      } catch (error) {
        return refusedBriefly(
          error,
          { tag: args.tag },
          `The register does not show ${args.tag} as out with anyone. Next: check the tag with the person asking.`,
        );
      }
    },
  });

  const reportSecurityConcern = defineTool({
    name: "report_security_concern",
    description:
      "Report a security concern to the person who decides IT: phishing (a suspicious email, call or message), password_shared (a password or code someone may have given away), lost_device, suspicious_sign_in, security_control_request (a message asking to switch off or weaken a security control), or other. It changes no account or setting.",
    parameters: obj({
      kind: literals(CONCERN_KINDS, "What kind of concern it is"),
      description: str({ description: "What happened, in the reporter's words" }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      try {
        const report = await desk().reportSecurityConcern(
          {
            from: await from(api),
            kind: args.kind as ConcernKind,
            description: args.description,
          },
          { requestId: requestId("security", api) },
        );
        const next =
          report.kind === "password_shared"
            ? " Next: the password is changed now, with send_password_reset for the sender's own account."
            : "";
        return {
          ...textResult(
            `Reported ${report.id} (${words(report.kind)}) to ${label(report.handedTo)}: ${report.description}. Nothing was changed on any account or setting, and nobody is blamed for reporting it.${next}`,
          ),
          details: json(report),
        };
      } catch (error) {
        return refused(error, {});
      }
    },
  });

  const readCompany = readCompanyTool({
    company,
    description:
      "Read one section of the company record: the profile, the hours, the people (names, titles and what each decides), it (who decides IT and purchases, the systems and their owners, the access groups and which carry administrator rights), the tone of voice, the escalation path or the glossary.",
    sections: COMPANY_SECTIONS,
    sender: dependencies.sender,
    outside: { it: officeOnlySection },
  });

  return {
    listTickets,
    logTicket,
    escalateTicket,
    resolveTicket,
    listMyAccess,
    sendPasswordReset,
    requestSignInMethodChange,
    requestAccess,
    requestAccountSetup,
    requestAccountDisable,
    listAssets,
    assignAsset,
    returnAsset,
    reportSecurityConcern,
    readCompany,
    signInChangeFacts,
    accessFacts,
    setupFacts,
    disableFacts,
  };
}
