import { createPublicKey, verify } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { encrypt, newPushKey, Push } from "../src/reminders/push.ts";
import { FakeServices } from "./services.ts";

const CONTACT = "mailto:someone@lionmouth.example";
const DELIVERY = { life: 600, urgent: false, topic: "topic" };
const HOUR = 3_600;

let now: number;
let services: FakeServices;
let push: Push;

beforeEach(() => {
  now = 1_800_000_000;
  services = new FakeServices();
  push = new Push(newPushKey(), CONTACT, () => now, services.fetch);
});

const bytes = (text: string) => Buffer.from(text, "base64url");

describe("locking a message", () => {
  it("gives the example in RFC 8291", () => {
    const device = {
      p256dh:
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    };
    const chance = {
      salt: bytes("DGv6ra1nlYgDCS1FRnbzlw"),
      privateKey: bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
    };
    const locked = encrypt("When I grow up, I want to be a watermelon", device, chance);
    expect(locked.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
        "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
        "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("never locks two messages the same way", () => {
    const device = services.browser();
    const both = [encrypt("the same", device), encrypt("the same", device)];
    expect(both[0]!.equals(both[1]!)).toBe(false);
  });
});

describe("Push", () => {
  it("sends a message that only the browser can read", async () => {
    const device = services.browser();
    expect(await push.send(device, '{"label":"Invoice 1042"}', DELIVERY)).toBe(true);
    const [{ message, headers }] = services.received as [(typeof services.received)[number]];
    expect(message).toEqual({ label: "Invoice 1042" });
    expect(headers.get("TTL")).toBe("600");
    expect(headers.get("Urgency")).toBe("normal");
    expect(headers.get("Topic")).toBe("topic");
    await push.send(device, "{}", { ...DELIVERY, urgent: true });
    expect(services.received[1]!.headers.get("Urgency")).toBe("high");
  });

  const tokenOf = (index: number) => {
    const said = services.received[index]!.headers.get("Authorization")!;
    const [, token, key] = /^vapid t=(\S+), k=(\S+)$/.exec(said)!;
    const [head, claims, signature] = token!.split(".") as [string, string, string];
    return { token, key, head, claims, signature };
  };

  it("signs who it is, for each service", async () => {
    await push.send(services.browser(), "{}", DELIVERY);
    await push.send(services.browser("https://web.push.apple.com/"), "{}", DELIVERY);
    const { key, head, claims, signature } = tokenOf(0);
    expect(key).toBe(push.key);
    expect(JSON.parse(bytes(head).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(bytes(claims).toString())).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: now + 12 * HOUR,
      sub: CONTACT,
    });
    const point = bytes(push.key);
    const [x, y] = [point.subarray(1, 33), point.subarray(33)].map((half) =>
      half.toString("base64url"),
    ) as [string, string];
    const jwk = { kty: "EC", crv: "P-256", x, y };
    const known = createPublicKey({ key: jwk, format: "jwk" });
    const signed = Buffer.from(`${head}.${claims}`);
    const options = { key: known, dsaEncoding: "ieee-p1363" } as const;
    expect(verify("sha256", signed, options, bytes(signature))).toBe(true);
    expect(JSON.parse(bytes(tokenOf(1).claims).toString()).aud).toBe("https://web.push.apple.com");
  });

  it("signs again only after hours, and long before the last signature runs out", async () => {
    const device = services.browser();
    for (const later of [0, HOUR, 6 * HOUR]) {
      now += later;
      await push.send(device, "{}", DELIVERY);
    }
    expect(tokenOf(1).token).toBe(tokenOf(0).token);
    expect(tokenOf(2).token).not.toBe(tokenOf(0).token);
  });

  it.each([404, 410])("says that a device is gone if the service says %i", async (status) => {
    const device = services.browser();
    services.answers.set(device.endpoint, status);
    expect(await push.send(device, "{}", DELIVERY)).toBe(false);
  });

  it.each([400, 403, 413, 429, 500])("fails if the service says %i", async (status) => {
    const device = services.browser();
    services.answers.set(device.endpoint, status);
    // The rest of the address would let anyone who reads the log write to the device.
    await expect(push.send(device, "{}", DELIVERY)).rejects.toThrow(
      new Error(`fcm.googleapis.com said ${status}`),
    );
  });

  it("isn't sent anywhere else by a service", async () => {
    const device = services.browser();
    services.answers.set(device.endpoint, 307).set("https://somewhere.example", 204);
    await expect(push.send(device, "{}", DELIVERY)).rejects.toThrow("fetch failed");
    expect(services.asked).toBe(1);
  });

  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/abc",
  ])("takes %s", (endpoint) => expect(push.takes(endpoint)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://someone@fcm.googleapis.com/abc",
    "https://fcm.googleapis.com.example.com/abc",
    "https://evilfcm.googleapis.com/abc",
    "https://example.com/?fcm.googleapis.com",
    "https://notify.windows.com.example.com/",
    "https://push.apple.com/abc",
    "https://localhost/abc",
    "https://127.0.0.1/abc",
    "https://[::1]/abc",
    "file:///etc/passwd",
    "nonsense",
  ])("doesn't take %s, and never asks it", async (endpoint) => {
    expect(push.takes(endpoint)).toBe(false);
    const device = { ...services.browser(), endpoint };
    await expect(push.send(device, "{}", DELIVERY)).rejects.toThrow("known service");
    expect(services.asked).toBe(0);
  });

  it("takes no device of Apple's if nobody can be reached about it", async () => {
    const silent = new Push(newPushKey(), null, () => now, services.fetch);
    expect(silent.takes("https://web.push.apple.com/abc")).toBe(false);
    expect(silent.takes("https://fcm.googleapis.com/abc")).toBe(true);
    await silent.send(services.browser(), "{}", DELIVERY);
    expect(JSON.parse(bytes(tokenOf(0).claims).toString())).not.toHaveProperty("sub");
  });
});
