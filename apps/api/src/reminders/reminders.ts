import { createHash } from "node:crypto";

import type { RemindersRequest, ReminderView } from "@lionmouth/shared";

import { Refused } from "../errors.ts";
import { log } from "../log.ts";
import { type Clock, clock, type Vaults } from "../vaults/vaults.ts";
import type { Push } from "./push.ts";
import type { DueReminder, ReminderStore } from "./reminder-store.ts";

/** How many reminders to send in one go. */
const AT_ONCE = 50;
/** The longest topic that the notification services take. */
const TOPIC = 32;

/** Tells signers on their own devices that something needs them. */
export class Reminders {
  readonly #store: ReminderStore;
  readonly #push: Push;
  readonly #vaults: Vaults;
  readonly #now: Clock;

  constructor(store: ReminderStore, push: Push, vaults: Vaults, now: Clock = clock) {
    this.#store = store;
    this.#push = push;
    this.#vaults = vaults;
    this.#now = now;
  }

  /** What a browser needs to know us by. */
  get key(): string {
    return this.#push.key;
  }

  /**
   * Nobody has to prove that a wallet is theirs, because a reminder says nothing that the vault doesn't
   * tell everyone.
   */
  async set({ wallet, device, on }: RemindersRequest): Promise<void> {
    if (!on) return this.#store.remove(wallet, device.endpoint);
    if (!this.#push.takes(device.endpoint)) {
      throw new Refused("NoReminders", "Lionmouth can't send reminders to this browser.");
    }
    // What is already going on counts as known, so the copy has to have it.
    await this.#vaults.ofWallet(wallet);
    this.#store.add(wallet, device, this.#now());
  }

  /** Sends whatever is due. The services are asked at the same time, so a slow one delays no other. */
  async tick(): Promise<void> {
    const once = new Map<string, DueReminder[]>();
    for (const due of this.#store.due(this.#now(), AT_ONCE)) {
      if (due.moment === "asked" && due.own) {
        this.#store.told(due, this.#now());
        continue;
      }
      // Two wallets on one device still belong to one person.
      const key = [due.at.endpoint, due.vault, due.question, due.moment].join(" ");
      once.set(key, [...(once.get(key) ?? []), due]);
    }
    await Promise.all([...once.values()].map((same) => this.#remind(same)));
  }

  async #remind(same: readonly DueReminder[]): Promise<void> {
    const { at: device, moment, vault, name, question, label, opensAt, until } = same[0]!;
    const at = moment === "soon" ? opensAt : until;
    const message: ReminderView = { moment, vault, name, question, label, at };
    try {
      const exists = await this.#push.send(device, JSON.stringify(message), {
        life: until - this.#now(),
        urgent: moment === "waiting",
        topic: topicOf(same[0]!),
      });
      if (!exists) return this.#store.forget(device.endpoint);
      for (const one of same) this.#store.told(one, this.#now());
    } catch (error) {
      log("A reminder wasn't sent", error);
      for (const one of same) this.#store.failed(one, this.#now());
    }
  }
}

/** Different for each device, or its service could tell who signs together. */
function topicOf({ at, vault, question }: DueReminder): string {
  const hash = createHash("sha256").update(`${at.auth} ${vault} ${question}`);
  return hash.digest("base64url").slice(0, TOPIC);
}
