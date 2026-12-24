import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  hkdfSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

import type { DeviceView } from "@lionmouth/shared";

import type { Clock } from "../vaults/vaults.ts";

export const CURVE = "prime256v1";
/** How long a point on that curve is. */
export const POINT = 65;
/** How long the secret is that a browser shares with whoever may write to it. */
export const SECRET = 16;

/**
 * The notification services of the browsers. The address a device gives us must be at one of them, or
 * anyone could have this server send requests to wherever they like.
 * From https://github.com/pushpad/known-push-services, without the ones for testing.
 */
const SERVICES = [
  /^(android|fcm)\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
  /\.push\.apple\.com$/,
];
/** Refuses every message from someone who doesn't say how they can be reached. */
const APPLE = SERVICES.at(-1)!;

/** In seconds. The services take a signature for a day, and Apple wants a new one once an hour at most. */
const TOKEN_LIFE = 12 * 3_600;
const TOKEN_USE = 6 * 3_600;
/** In milliseconds. */
const PATIENCE = 10_000;

export interface Delivery {
  /** In seconds. If the device is off for longer than this, the message is dropped. */
  life: number;
  /** Wakes up a phone that is saving power. */
  urgent: boolean;
  /** While the device is off, a newer message with the same topic takes the place of an older one. */
  topic: string;
}

/** A new pair of keys that says who we are, to be kept for as long as any device should hear from us. */
export const newPushKey = (): Buffer =>
  generateKeyPairSync("ec", { namedCurve: CURVE }).privateKey.export({
    type: "pkcs8",
    format: "der",
  });

/**
 * Sends messages to browsers through the notification services of their makers, as RFC 8030 has it.
 * The services pass them on, but can't read them.
 */
export class Push {
  /** In base64url. A browser takes messages only from the server whose key it was given. */
  readonly key: string;
  readonly #private: KeyObject;
  readonly #contact: string | null;
  readonly #now: Clock;
  readonly #fetch: typeof fetch;
  /** The signed statement of who we are, for each service. */
  readonly #tokens = new Map<string, { token: string; until: number }>();

  constructor(key: Uint8Array, contact: string | null, now: Clock, send: typeof fetch = fetch) {
    this.#private = createPrivateKey({ key: Buffer.from(key), type: "pkcs8", format: "der" });
    const { x, y } = createPublicKey(this.#private).export({ format: "jwk" });
    this.key = Buffer.concat([
      Buffer.of(4),
      Buffer.from(x!, "base64url"),
      Buffer.from(y!, "base64url"),
    ]).toString("base64url");
    this.#contact = contact;
    this.#now = now;
    this.#fetch = send;
  }

  /** Whether a device's address is one we send to. */
  takes(endpoint: string): boolean {
    const url = URL.parse(endpoint);
    if (url?.protocol !== "https:" || url.port || url.username || url.password) return false;
    return (
      SERVICES.some((service) => service.test(url.hostname)) &&
      (this.#contact !== null || !APPLE.test(url.hostname))
    );
  }

  /** Returns whether the device still exists. Anything else that goes wrong is thrown. */
  async send(device: DeviceView, message: string, { life, urgent, topic }: Delivery) {
    if (!this.takes(device.endpoint)) throw new Error("This address isn't at a known service");
    const { origin, host } = new URL(device.endpoint);
    const reply = await this.#fetch(device.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${this.#tokenFor(origin)}, k=${this.key}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(life),
        Urgency: urgent ? "high" : "normal",
        Topic: topic,
      },
      body: new Uint8Array(encrypt(message, device)),
      // A known service has no reason to send us anywhere else.
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE),
    });
    await reply.body?.cancel();
    if (reply.status === 404 || reply.status === 410) return false;
    if (!reply.ok) throw new Error(`${host} said ${reply.status}`);
    return true;
  }

  /** RFC 8292. Without it, the services take nothing. */
  #tokenFor(service: string): string {
    const now = this.#now();
    const last = this.#tokens.get(service);
    if (last && last.until > now) return last.token;
    const text = [
      { typ: "JWT", alg: "ES256" },
      { aud: service, exp: now + TOKEN_LIFE, ...(this.#contact && { sub: this.#contact }) },
    ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .join(".");
    const key = { key: this.#private, dsaEncoding: "ieee-p1363" } as const;
    const signature = sign("sha256", Buffer.from(text), key).toString("base64url");
    const token = `${text}.${signature}`;
    this.#tokens.set(service, { token, until: now + TOKEN_USE });
    return token;
  }
}

/** Only a test chooses these. If one of them were used twice, the messages could be read. */
interface Chance {
  salt: Buffer;
  privateKey: Buffer;
}

/** RFC 8291: locks a message so that only that browser can read it. */
export function encrypt(message: string, device: Omit<DeviceView, "endpoint">, chance?: Chance) {
  const theirs = Buffer.from(device.p256dh, "base64url");
  const pair = createECDH(CURVE);
  if (chance) pair.setPrivateKey(chance.privateKey);
  else pair.generateKeys();
  const ours = pair.getPublicKey();
  const salt = chance?.salt ?? randomBytes(16);
  const derive = (
    from: Uint8Array,
    salt: Uint8Array,
    info: readonly Uint8Array[],
    length: number,
  ) => Buffer.from(hkdfSync("sha256", from, salt, Buffer.concat(info), length));

  const auth = Buffer.from(device.auth, "base64url");
  const words = [Buffer.from("WebPush: info\0"), theirs, ours];
  const shared = derive(pair.computeSecret(theirs), auth, words, 32);
  const key = derive(shared, salt, [Buffer.from("Content-Encoding: aes128gcm\0")], 16);
  const nonce = derive(shared, salt, [Buffer.from("Content-Encoding: nonce\0")], 12);

  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // The 2 marks the end of the last record, and there is only one.
  const locked = [cipher.update(message), cipher.update(Buffer.of(2)), cipher.final()];
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4_096);
  const head = [salt, recordSize, Buffer.of(ours.length), ours];
  return Buffer.concat([...head, ...locked, cipher.getAuthTag()]);
}
