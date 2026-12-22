import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Store } from "../src/vaults/store.ts";
import { FakeStellar, VAULT } from "./stellar.ts";

let folder: string;
let path: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "lionmouth-"));
  path = join(folder, "deeper", "copy.db");
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("Store", () => {
  it("keeps its copy between starts", async () => {
    const first = new Store(path);
    first.save(VAULT, await new FakeStellar().vault(), [], 10);
    first.close();
    const second = new Store(path);
    expect(second.readAt(VAULT)).toBe(10);
    second.close();
  });

  it("starts over when the tables have changed", async () => {
    const first = new Store(path);
    first.save(VAULT, await new FakeStellar().vault(), [], 10);
    first.close();
    const file = new DatabaseSync(path);
    file.exec("PRAGMA user_version = 999");
    file.close();
    const second = new Store(path);
    expect(second.readAt(VAULT)).toBeNull();
    second.close();
  });

  it("never touches a database that belongs to something else", () => {
    path = join(folder, "other.db");
    const other = new DatabaseSync(path);
    other.exec("CREATE TABLE photos (name TEXT); INSERT INTO photos VALUES ('cat')");
    other.close();
    expect(() => new Store(path)).toThrow("another program");
    const after = new DatabaseSync(path);
    expect(after.prepare("SELECT name FROM photos").all()).toHaveLength(1);
    after.close();
  });
});
