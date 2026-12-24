import { createDecipheriv, createECDH, type ECDH, hkdfSync, randomBytes } from "node:crypto";

import type { DeviceView, ReminderView } from "@lionmouth/shared";

export interface Received {
  /** The address it was sent to. */
  endpoint: string;
  headers: Headers;
  message: ReminderView;
}

/** Stands in for a browser that lets this server write to it. */
interface Browser {
  view: DeviceView;
  keys: ECDH;
}

/** Stands in for the notification services of the browsers' makers, and for the browsers themselves. */
export class FakeServices {
  readonly #browsers = new Map<string, Browser>();
  readonly received: Received[] = [];
  /** What a service answers, by the address of the device. Without an entry, it takes the message. */
  readonly answers = new Map<string, number | Error>();
  /** How often a service was asked. */
  asked = 0;

  /** A browser with an address of its own. */
  browser(at = "https://fcm.googleapis.com/fcm/send/"): DeviceView {
    const keys = createECDH("prime256v1");
    const view = {
      endpoint: at + randomBytes(12).toString("base64url"),
      p256dh: keys.generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    };
    this.#browsers.set(view.endpoint, { view, keys });
    return view;
  }

  /** What each reminder said since this was last asked. */
  said(): string[] {
    return this.received.splice(0).map(({ message }) => `${message.moment} ${message.question}`);
  }

  fetch: typeof fetch = async (input, init) => {
    this.asked += 1;
    const endpoint = String(input);
    const answer = this.answers.get(endpoint) ?? 201;
    if (answer instanceof Error) throw answer;
    if (answer === 307 && init!.redirect === "error") throw new TypeError("fetch failed");
    if (answer === 307) return this.fetch("https://somewhere.example", init);
    if (answer === 201) {
      const { view, keys } = this.#browsers.get(endpoint)!;
      const text = unlock(Buffer.from(init!.body as Uint8Array), view, keys);
      const headers = new Headers(init!.headers);
      this.received.push({ endpoint, headers, message: JSON.parse(text) as ReminderView });
    }
    return new Response(null, { status: answer });
  };
}

/** What a browser does with a message, by RFC 8188 and RFC 8291. */
function unlock(body: Buffer, { auth }: DeviceView, keys: ECDH): string {
  const [salt, size, length] = [body.subarray(0, 16), body.readUInt32BE(16), body[20]!];
  const theirs = body.subarray(21, 21 + length);
  const locked = body.subarray(21 + length);
  if (locked.length > size) throw new Error("This has more than one record.");
  const derive = (from: Uint8Array, salt: Uint8Array, info: Buffer, length: number) =>
    Buffer.from(hkdfSync("sha256", from, salt, info, length));
  const words = Buffer.concat([Buffer.from("WebPush: info\0"), keys.getPublicKey(), theirs]);
  const shared = derive(keys.computeSecret(theirs), Buffer.from(auth, "base64url"), words, 32);
  const key = derive(shared, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(shared, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const opened = createDecipheriv("aes-128-gcm", key, nonce);
  opened.setAuthTag(locked.subarray(-16));
  const text = Buffer.concat([opened.update(locked.subarray(0, -16)), opened.final()]);
  if (text.at(-1) !== 2) throw new Error("The last record isn't marked.");
  return text.subarray(0, -1).toString();
}
