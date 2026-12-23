import { parseAmount } from "@lionmouth/shared";
import { describe, expect, it } from "vitest";

import { byWhen, countdown, dayOf, lengthInWords, lengthOf, timeOf } from "../src/data/time.ts";
import { list, reasonOf } from "../src/data/words.ts";
import {
  amountHint,
  cursorIn,
  editAmount,
  finished,
  skipComma,
  withCommas,
} from "../src/ui/amount-input.tsx";

describe("typing an amount", () => {
  const read = (text: string, before = "") => {
    const edit = editAmount(text, before, 7);
    return "value" in edit ? edit.value : null;
  };
  it.each([
    ["5000", "5000"],
    ["5,000", "5000"],
    ["005", "5"],
    ["0.5", "0.5"],
    [".5", "0.5"],
    ["", ""],
    ["123456789012345", "123456789012345"],
    // As it is often copied.
    [" 1 250.50 USDC ", "1250.50"],
    ["$5", "5"],
    ["5,000 xlm", "5000"],
  ])("reads %j as %j", (typed, kept) => expect(read(typed)).toBe(kept));

  it.each([
    "1.2.3",
    "1.250.000",
    "1.123456789",
    "1234567890123456",
    "1E+05",
    "1e9",
    "-5",
    "12abc",
    "5 5",
    "5.000 000",
  ])("doesn't take %j, because cutting it down would make it another amount", (typed) =>
    expect(editAmount(typed, "", 7)).toEqual({ refused: expect.any(String) }),
  );

  /** Types one letter after the other into the box, as it stands after each. */
  const type = (letters: string, before = "") =>
    Array.from(letters).reduce(
      (value, letter) => read(withCommas(value) + letter, value) ?? value,
      before,
    );

  it("never makes a hundred times the amount out of a decimal comma", () => {
    for (const typed of ["1250,50", "1.250,50", "1,5", "12,50"]) {
      for (const value of [type(typed), read(typed)!]) {
        expect(parseAmount(finished(value), 7)).toBeNull();
        expect(amountHint(value)).toMatch(/Use a point/);
      }
    }
  });

  it("takes commas that someone types between the thousands", () => {
    expect(type("1,250.5")).toBe("1250.5");
    expect(type("1,250,000")).toBe("1250000");
    expect(type("50000")).toBe("50000");
    expect(withCommas(type("50000"))).toBe("50,000");
  });

  it("lets a wrong comma be taken out again", () => {
    expect(read("1250", type("1250,"))).toBe("1250");
    expect(read("150", "1250")).toBe("150");
    expect(read("1,50", "1250")).toBe("150");
  });

  it("takes out the digit beside a comma that it drew itself", () => {
    expect(skipComma("5000", 1, "5000", "deleteContentBackward")).toEqual(["000", 0]);
    expect(skipComma("5000", 1, "5000", "deleteContentForward")).toEqual(["500", 1]);
    expect(skipComma("5,00", 4, "5000", "deleteContentBackward")).toEqual(["5,00", 4]);
    // Someone typed this one, so it is there to be taken out.
    expect(skipComma("1250", 1, "1,250", "deleteContentBackward")).toEqual(["1250", 1]);
  });

  it("leaves the cursor before the same digits when the commas move", () => {
    expect(cursorIn("5,000", 0)).toBe(5);
    expect(cursorIn("15,000", 4)).toBe(1);
    expect(cursorIn("5,000", 3)).toBe(1);
    expect(cursorIn("0.5", 1)).toBe(2);
  });

  it("tells nothing apart from an amount that is no money", () => {
    expect(amountHint("")).toMatch(/Type an amount/);
    expect(amountHint("0.00")).toMatch(/more than 0/);
  });

  it("groups only the whole part, so 5,000 and 50,000 never look alike", () => {
    expect(withCommas("5000")).toBe("5,000");
    expect(withCommas("50000.1234")).toBe("50,000.1234");
    expect(withCommas("999")).toBe("999");
  });
});

describe("times", () => {
  const noon = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime() / 1000;

  it("goes by the calendar and not by 24 hours", () => {
    expect(dayOf(noon(22, 23), noon(22, 1))).toBe("today");
    expect(dayOf(noon(23, 0), noon(22, 23))).toBe("tomorrow");
    expect(dayOf(noon(21), noon(22))).toBe("yesterday");
    expect(dayOf(noon(25), noon(22))).toMatch(/^on \p{L}+$/u);
    expect(dayOf(noon(31), noon(22))).toMatch(/31/);
  });

  it("says before when something has to happen", () => {
    expect(byWhen(noon(22, 15), noon(22))).toBe(timeOf(noon(22, 15)));
    expect(byWhen(noon(23), noon(22))).toMatch(/^tomorrow at /);
    expect(byWhen(noon(25), noon(22))).not.toMatch(/^on /);
  });

  it("counts down in hours, and never below zero", () => {
    expect(countdown(8_048)).toEqual({ days: 0, clock: "2:14:08" });
    expect(countdown(90_061)).toEqual({ days: 1, clock: "1:01:01" });
    expect(countdown(-5)).toEqual({ days: 0, clock: "0:00:00" });
  });

  it("writes a length for a list, and for the middle of a sentence", () => {
    expect([60, 3_600, 86_400, 259_200].map(lengthOf)).toEqual([
      "1 minute",
      "1 hour",
      "1 day",
      "3 days",
    ]);
    expect([60, 3_600, 86_400, 259_200].map(lengthInWords)).toEqual([
      "a minute",
      "an hour",
      "a day",
      "3 days",
    ]);
    expect(lengthInWords(5_400)).toBe("1 hour and 30 minutes");
  });
});

describe("sentences", () => {
  it("lists people as someone would say it", () => {
    expect(list([])).toBe("");
    expect(list(["Ama"])).toBe("Ama");
    expect(list(["Ama", "Kofi", "Esi"])).toBe("Ama, Kofi and Esi");
  });

  it("never shows a machine's error to a person", () => {
    expect(reasonOf(new Error('HostError: Error(Contract, #21) {"data":1}'))).toMatch(
      /^Something went wrong/,
    );
    expect(reasonOf("oops")).toMatch(/^Something went wrong/);
    expect(reasonOf(new TypeError("x is not a function"))).toMatch(/^Something went wrong/);
    for (const offline of ["Failed to fetch", "Load failed", "NetworkError when attempting to"]) {
      expect(reasonOf(new TypeError(offline))).toMatch(/^The network can't be reached/);
      expect(reasonOf(new Error(offline))).toMatch(/^The network can't be reached/);
    }
    expect(reasonOf(new Error("Account not found: GABC"))).toMatch(/get test XLM/);
    expect(reasonOf(new Error("Pick a payee."))).toBe("Pick a payee.");
  });
});
