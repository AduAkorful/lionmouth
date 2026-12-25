/**
 * What a team has to keep about its multisig: who asked for what, who answered what and when, and the
 * transaction that proves it. It is a table for a spreadsheet, with a line for each signer of each
 * request.
 */
import {
  type ActionView,
  type ChangeKind,
  EXPLORER,
  hasPassed,
  isDrill,
  type QuestionView,
  readAction,
  sayAction,
  type VaultView,
  verdictOf,
} from "@lionmouth/shared";

/** The first line. Times are written the way spreadsheets read them. */
const COLUMNS = [
  "Request",
  "Name",
  "Asked by",
  "Asked (UTC)",
  "Proof of asking",
  "Answers open (UTC)",
  "Outcome",
  "What was decided",
  "Settled (UTC)",
  "Proof",
  "Signer",
  "Wallet",
  "Answer",
  "Result",
  "Signed (UTC)",
  "Minutes to sign",
  "Proof of signing",
] as const;

/** What happens to a request last, if Stellar says anything about it at all. */
const ENDS: ReadonlySet<ChangeKind> = new Set(["paid", "called", "changed", "stopped", "no-match"]);

type Cell = string | number | null;
type SignerChange = Extract<
  ActionView,
  { change: "add-signer" | "remove-signer" | "replace-signer" }
>;
interface Someone {
  name: string;
  wallet: string;
}

/** Everything the vault was ever asked, oldest first. `questions` must have all of them. */
export function recordsOf(vault: VaultView): string {
  const names = namesOf(vault);
  const questions = [...vault.questions].sort((a, b) => a.id - b.id);
  const rows = questions.flatMap((question) => {
    const { signers, complete } = signersOf(question, vault);
    const request = requestCells(question, signers, vault, names);
    const lines = signers.map((signer) => [
      ...request,
      signer.name,
      signer.wallet,
      ...answerCells(question, signer, vault),
    ]);
    // Better a line that says so than a record that leaves people out without a word.
    const others = ["Others", null, "Not known, because the signers have changed since"];
    return complete ? lines : [...lines, [...request, ...others, null, null, null, null]];
  });
  return [COLUMNS, ...rows].map((cells) => cells.map(written).join(",") + "\r\n").join("");
}

function requestCells(
  question: QuestionView,
  signers: readonly Someone[],
  vault: VaultView,
  names: ReadonlyMap<string, string>,
): Cell[] {
  const { id, label, askedBy, opensAt, action, history } = question;
  const asked = history.find(({ kind }) => kind === "asked");
  const end = history.filter(({ kind }) => ENDS.has(kind)).at(-1);
  return [
    id,
    label,
    names.get(askedBy) ?? askedBy,
    when(asked?.at),
    proof(asked?.transaction),
    when(opensAt),
    outcomeOf(question, signers, vault, names),
    action && say(action, vault),
    when(end?.at),
    proof(end?.transaction),
  ];
}

function outcomeOf(
  question: QuestionView,
  signers: readonly Someone[],
  { id }: VaultView,
  names: ReadonlyMap<string, string>,
): string {
  const { status, action, stoppedBy, answers } = question;
  if (status === "no-match" && isDrill(question)) {
    const passed = answers.filter(({ signer, action }) =>
      hasPassed(verdictOf({ vault: id, question: question.id, wallet: signer }, action)),
    );
    return `Drill, ${passed.length} of ${signers.length} passed`;
  }
  if (status === "done") return { pay: "Paid", call: "Called", change: "Changed" }[action!.kind];
  if (status === "stopped") return `Stopped by ${names.get(stoppedBy!) ?? stoppedBy}`;
  return {
    asked: "Not open yet",
    waiting: "Waiting, can still be stopped",
    "no-match": "No match",
    expired: "Ran out of time",
    "called-off": "Called off, the signers changed",
  }[status];
}

function answerCells(question: QuestionView, { wallet }: Someone, vault: VaultView): Cell[] {
  const { status, action, answers, history } = question;
  const answer = answers.find(({ signer }) => signer === wallet)?.action;
  const sealed = history.find(({ kind, signer }) => kind === "sealed" && signer === wallet);
  const asked = askedAt(question);
  const signed = question.sealedBy.includes(wallet);
  const says = answer
    ? say(answer, vault)
    : !signed
      ? status === "asked"
        ? "Not signed yet"
        : "Didn't sign"
      : status === "asked"
        ? "Signed, still locked"
        : "Signed, never opened";
  const seat = { vault: vault.id, question: question.id, wallet };
  const result = !answer
    ? null
    : isDrill(question)
      ? DRILLED[verdictOf(seat, answer)]
      : action && (say(action, vault) === says ? "Matches" : "Differs");
  return [
    says,
    result,
    when(sealed?.at),
    sealed && asked !== null ? Math.round((sealed.at - asked) / 6) / 10 : null,
    proof(sealed?.transaction),
  ];
}

const DRILLED = {
  paid: "Right, the bill was real",
  spotted: "Right, the bill was false",
  fooled: "Wrong, the bill was false",
  mistrusted: "Wrong, the bill was real",
  wrong: "Wrong, it wasn't on the bill",
} as const;

/**
 * Who could sign a request. Only the vault's present signers are certain, and those our copy noted down
 * when they changed. If it met the vault after that, only those who did sign are known.
 */
function signersOf(question: QuestionView, vault: VaultView) {
  const listed: Someone[] = question.former?.signers ?? vault.signers;
  const complete = changesAfter(question, vault).every(
    (change) =>
      (change.change === "remove-signer" || !listed.some(isNew(change.signer))) &&
      (change.change === "add-signer" || listed.some(({ name }) => name === change.name)),
  );
  const names = namesOf(vault);
  const signed = [...new Set([...question.sealedBy, ...question.answers.map((one) => one.signer)])];
  const known = complete ? listed : [];
  const rest = signed
    .filter((wallet) => !known.some((one) => one.wallet === wallet))
    .map((wallet) => ({ name: names.get(wallet) ?? "Former signer", wallet }));
  return { signers: [...known, ...rest], complete };
}

const isNew = (added: Someone) => (one: Someone) => one.wallet === added.wallet;

/** What was done to the signers since a request was asked, or may have been. */
function changesAfter(question: QuestionView, { questions }: VaultView): SignerChange[] {
  return questions.flatMap((other) => {
    const { status, action } = other;
    if (status !== "done" || action?.kind !== "change" || !isAboutSigners(action)) return [];
    const at = other.history.find(({ kind }) => kind === "changed")?.at;
    const asked = askedAt(question);
    // Stellar tells the times of the last week. So what has no time is older than what has one.
    const isBefore = question.id > other.id && asked !== null && (at === undefined || at < asked);
    return isBefore ? [] : [action];
  });
}

const isAboutSigners = (action: ActionView): action is ActionView & SignerChange =>
  action.kind === "change" &&
  ["add-signer", "remove-signer", "replace-signer"].includes(action.change);

/** What everyone who ever signed here is called, as far as we know. Present names count first. */
function namesOf({ signers, questions }: VaultView): Map<string, string> {
  const former = questions.flatMap((question) => question.former?.signers ?? []);
  return new Map([...former, ...signers].map(({ name, wallet }) => [wallet, name]));
}

const askedAt = ({ history }: QuestionView): number | null =>
  history.find(({ kind }) => kind === "asked")?.at ?? null;

const say = (action: ActionView, { assets }: VaultView) => sayAction(readAction(action), assets);

const proof = (transaction: string | undefined) =>
  transaction ? `${EXPLORER}/tx/${transaction}` : null;

/** "2026-12-25 20:00:00", which spreadsheets take for a time. */
const when = (at: number | null | undefined) =>
  at ? new Date(at * 1000).toISOString().slice(0, 19).replace("T", " ") : null;

/**
 * One cell. A spreadsheet runs whatever starts like a formula, and a signer decides what a request is
 * called, so such a text gets an apostrophe in front.
 */
function written(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") return String(cell);
  const text = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
