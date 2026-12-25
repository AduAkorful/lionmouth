import {
  billFor,
  DRILL,
  EXPLORER,
  falseBillAmount,
  type QuestionView,
  recordsName,
  type VaultView,
} from "@lionmouth/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pretendDrand } from "../../../packages/shared/test/drand.ts";
import { Unavailable } from "../src/errors.ts";
import { recordsOf } from "../src/vaults/records.ts";
import { startBackend, work } from "./backend.ts";
import {
  call,
  change,
  DAY,
  EVERYONE,
  FakeStellar,
  keys,
  type Name,
  OPENS_AT,
  pay,
  signerOf,
  VAULT,
  WAIT,
} from "./stellar.ts";

let stellar: FakeStellar;
let backend: ReturnType<typeof startBackend>;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  stellar = new FakeStellar(pretendDrand(() => stellar.now_));
  backend = startBackend(stellar);
});

/** Reads a CSV file the way a spreadsheet does. Every line becomes a record of its columns. */
function read(csv: string): Record<string, string>[] {
  const lines: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < csv.length; i += 1) {
    const [char, line] = [csv[i]!, lines.at(-1)!];
    if (char === '"' && quoted && csv[i + 1] === '"') line[line.length - 1]! += csv[(i += 1)];
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) line.push("");
    else if (char === "\n" && !quoted) lines.push([""]);
    else if (char !== "\r" || quoted) line[line.length - 1]! += char;
  }
  const [head, ...rows] = lines.slice(0, -1);
  expect(rows.every((row) => row.length === head!.length)).toBe(true);
  return rows.map((row) => Object.fromEntries(head!.map((name, i) => [name, row[i]!])));
}

async function download() {
  await backend.watcher.tick();
  const reply = await backend.app.request(`/api/vaults/${VAULT}/records`);
  expect(reply.status).toBe(200);
  return { reply, rows: read(await reply.text()) };
}

/** Opens a request, a while after the last one, and settles it as soon as it can be. */
async function settle(id: number): Promise<void> {
  await backend.vaults.view(VAULT);
  await backend.watcher.tick();
  stellar.now_ = Number(stellar.questions.get(id)!.question.opens_at);
  await work(backend.opener);
}
const next = () => Math.max(OPENS_AT, stellar.now_ + 600);

describe("a multisig's records", () => {
  it("say who asked, who answered what, when, and where the proof is", async () => {
    const id = stellar.ask();
    stellar.now_ += 90;
    await stellar.sealAll(id, ["Ama"]);
    stellar.now_ += 60;
    await stellar.sealAll(id, ["Kofi"]);
    await settle(id);
    stellar.now_ += WAIT;
    await work(backend.runner);

    const { reply, rows } = await download();
    expect(reply.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(reply.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Studio-money-${VAULT.slice(0, 8)}-records.csv"`,
    );
    const time = (at: number) => new Date(at * 1000).toISOString().slice(0, 19).replace("T", " ");
    const tx = (kind: string, by: Name | null) =>
      `${EXPLORER}/tx/${stellar.changes.find((one) => one.kind === kind && one.signer === (by && keys[by].publicKey()))!.transaction}`;
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual({
      Request: "1",
      Name: "Invoice 1042",
      "Asked by": "Ama",
      "Asked (UTC)": time(OPENS_AT - 600),
      "Proof of asking": tx("asked", "Ama"),
      "Answers open (UTC)": time(OPENS_AT),
      Outcome: "Paid",
      "What was decided": "pay Acme 5,000 USDC",
      "Settled (UTC)": time(OPENS_AT + WAIT),
      Proof: tx("paid", null),
      Signer: "Kofi",
      Wallet: keys.Kofi.publicKey(),
      Answer: "pay Acme 5,000 USDC",
      Result: "Matches",
      "Signed (UTC)": time(OPENS_AT - 450),
      "Minutes to sign": "2.5",
      "Proof of signing": tx("sealed", "Kofi"),
    });
    expect(rows[2]).toMatchObject({ Signer: "Esi", Answer: "Didn't sign", Result: "" });
  });

  it("tell every way a request can end, and nothing of an answer that isn't open", async () => {
    const answers: [Name, ReturnType<typeof pay>][][] = [
      [
        ["Ama", pay()],
        ["Kofi", pay({ amount: 1n })],
      ],
      [
        ["Ama", call()],
        ["Kofi", call()],
        ["Esi", pay()],
      ],
    ];
    for (const all of answers) {
      const id = stellar.ask(next());
      for (const [name, action] of all) await stellar.sealAll(id, [name], action);
      await settle(id);
    }
    await stellar.sealAll(stellar.ask(next()), ["Esi"], pay({ amount: 77n }));
    const before = await download();
    const outcomes = () =>
      before.rows.map((row) => [row["Outcome"], row["Signer"], row["Answer"], row["Result"]]);
    expect(outcomes()).toEqual([
      ["No match", "Ama", "pay Acme 5,000 USDC", ""],
      ["No match", "Kofi", "pay Acme 0.0000001 USDC", ""],
      ["No match", "Esi", "Didn't sign", ""],
      ...["Ama", "Kofi"].map((name) => [
        "Waiting, can still be stopped",
        name,
        "on Pool, call set_fee with bps 200. Money out: none",
        "Matches",
      ]),
      ["Waiting, can still be stopped", "Esi", "pay Acme 5,000 USDC", "Differs"],
      ["Not open yet", "Ama", "Not signed yet", ""],
      ["Not open yet", "Kofi", "Not signed yet", ""],
      ["Not open yet", "Esi", "Signed, still locked", ""],
    ]);
    // Nothing is settled about a request that waits, though Stellar has said something about it.
    expect(before.rows[3]).toMatchObject({ "Settled (UTC)": "", Proof: "" });

    stellar.stop(2, "Esi");
    stellar.now_ += 3 * DAY;
    const { rows } = await download();
    expect(rows[3]).toMatchObject({ Outcome: "Stopped by Esi" });
    expect(rows[3]!["Settled (UTC)"]).not.toBe("");
    expect(rows[8]).toMatchObject({
      Outcome: "Ran out of time",
      Answer: "Signed, never opened",
      "Settled (UTC)": "",
    });
  });

  it("tell who passed a fire drill", async () => {
    const id = stellar.ask(next(), DRILL);
    const { payees } = await backend.vaults.view(VAULT);
    const bills = EVERYONE.map((name, index) => {
      const seat = { vault: VAULT, question: id, wallet: keys[name].publicKey() };
      return billFor(seat, index, payees);
    });
    const [ama, kofi] = bills as [(typeof bills)[0], (typeof bills)[0]];
    // Ama gets it right, whatever is on the bill, and Kofi doesn't.
    const amounts = [
      ama.isFalse ? falseBillAmount(0) : ama.amount,
      kofi.isFalse ? kofi.amount : falseBillAmount(1),
    ];
    await stellar.sealAll(id, ["Ama"], pay({ amount: amounts[0]! }));
    await stellar.sealAll(id, ["Kofi"], pay({ amount: amounts[1]! }));
    await settle(id);
    const { rows } = await download();
    expect(rows.map(({ Outcome }) => Outcome)).toEqual(Array(3).fill("Drill, 1 of 3 passed"));
    expect(rows.map(({ Result }) => Result)).toEqual([
      `Right, the bill was ${ama.isFalse ? "false" : "real"}`,
      `Wrong, the bill was ${kofi.isFalse ? "false" : "real"}`,
      "",
    ]);
    expect(stellar.paid).toEqual([]);
  });

  it("have every request, also those from long before we met the multisig", async () => {
    for (let i = 0; i < 70; i += 1) {
      stellar.ask(stellar.now_ + 600);
      stellar.now_ += 3 * DAY;
    }
    const { questions } = await backend.vaults.view(VAULT);
    expect(questions).toHaveLength(50);
    const reads = stellar.calls.question;
    const { rows } = await download();
    expect(new Set(rows.map((row) => row["Request"])).size).toBe(70);
    expect(stellar.calls.question - reads).toBe(20);
    // The second time, all of them are here, and the page itself is no longer than before.
    await download();
    expect(stellar.calls.question - reads).toBe(20);
    expect((await backend.vaults.view(VAULT)).questions).toHaveLength(50);
  });

  it("would rather say that they aren't ready than leave something out", async () => {
    for (let i = 0; i < 320; i += 1) {
      stellar.ask(stellar.now_ + 600);
      stellar.now_ += 3 * DAY;
    }
    await backend.vaults.view(VAULT);
    await expect(backend.vaults.withAll(VAULT)).rejects.toThrow(Unavailable);
    expect((await backend.vaults.withAll(VAULT)).questions).toHaveLength(320);
  });

  it("name the signers of that time, and admit it when nobody knows them", async () => {
    const paid = stellar.ask();
    await stellar.sealAll(paid, ["Ama", "Kofi"]);
    await settle(paid);
    const replaced = stellar.ask(next());
    const replace = change({ tag: "ReplaceSigner", values: ["Esi", signerOf("Yaw")] });
    await stellar.sealAll(replaced, ["Ama", "Kofi"], replace);
    await settle(replaced);
    stellar.now_ += WAIT;
    await work(backend.runner);
    await backend.watcher.tick();
    stellar.now_ += 10;
    const later = stellar.ask(next());
    await stellar.sealAll(later, ["Yaw"]);

    const signers = (rows: Record<string, string>[]) =>
      ["1", "2", "3"].map((id) =>
        rows.filter((row) => row["Request"] === id).map((row) => row["Signer"]),
      );
    expect(signers((await download()).rows)).toEqual([
      ["Ama", "Kofi", "Esi"],
      ["Ama", "Kofi", "Esi"],
      ["Ama", "Kofi", "Yaw"],
    ]);
    // A server that comes later finds only the signers of today. It mustn't say that Yaw didn't sign.
    backend = startBackend(stellar);
    await backend.vaults.view(VAULT);
    const { rows } = await download();
    expect(signers(rows)).toEqual([
      ["Ama", "Kofi", "Others"],
      ["Ama", "Kofi", "Others"],
      ["Ama", "Kofi", "Yaw"],
    ]);
    expect(rows[2]!["Answer"]).toBe("Not known, because the signers have changed since");
  });

  it("can't smuggle a formula or another column into a spreadsheet", () => {
    const question = {
      ...{ id: 1, label: "-1&cmd", askedBy: "G", opensAt: 10, expiresAt: 20, status: "expired" },
      ...{ sealedBy: ["G"], answers: [], action: null, waitsUntil: null, stoppedBy: null },
      ...{ signedWithBoth: [], problem: null, short: null, history: [], former: null },
    } as QuestionView;
    const vault = {
      ...{ id: VAULT, name: "A", needed: 2, wait: 60, assets: [], payees: [], contracts: [] },
      signers: [
        { name: '=HYPERLINK("a","b")', wallet: "G", key: { ordinary: "", quantumSafe: null } },
      ],
      questions: [question],
    } as VaultView;
    const csv = recordsOf(vault);
    expect(csv).toContain('\'-1&cmd,"\'=HYPERLINK(""a"",""b"")"');
    expect(read(csv)).toHaveLength(1);
  });

  it("are called after the multisig, in letters every computer takes", () => {
    const name = (name: string) => recordsName({ name, id: VAULT });
    expect(name("R&D / Ops")).toBe(`R-D-Ops-${VAULT.slice(0, 8)}-records.csv`);
    expect(name("&#/")).toBe(`Multisig-${VAULT.slice(0, 8)}-records.csv`);
  });
});
