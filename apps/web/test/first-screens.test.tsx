import { StrKey } from "@stellar/stellar-sdk";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Route, Router } from "wouter";

import { HowItWorks } from "../src/landing/how-it-works.tsx";
import { Landing } from "../src/landing/landing.tsx";
import { SpotTheFalse } from "../src/practice/spot-the-false.tsx";
import {
  HowItWorks as HowScreen,
  Inside,
  Landing as Front,
  screenAt,
  Thief,
} from "../src/screens.ts";
import { TopBar } from "../src/ui/header.tsx";
import { PagesNav } from "../src/ui/pages-nav.tsx";
import { LookAround } from "../src/vaults/look-around.tsx";

const at = (path: string, element: ReactElement) =>
  renderToStaticMarkup(<Router ssrPath={path}>{element}</Router>);
const links = (page: string) => [...page.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, to]) => to);

describe("finding the way", () => {
  it("leads from the logo to the front page, also from inside a multisig", () => {
    expect(links(at("/vaults", <TopBar />))).toEqual(["/"]);
    const inside = (
      <Route path="/v/:vault" nest>
        <TopBar />
      </Route>
    );
    expect(links(at("/v/CABC/signers", inside))).toEqual(["/"]);
  });

  it("offers the other pages, and never the one that is open", () => {
    expect(links(at("/vaults", <PagesNav />))).toEqual(["/how-it-works"]);
    expect(links(at("/new", <PagesNav />))).toEqual(["/vaults", "/how-it-works"]);
    expect(links(at("/", <Landing />))).toContain("/how-it-works");
    expect(links(at("/how-it-works", <HowItWorks />))).not.toContain("/how-it-works");
  });

  it("fetches the screen that a path shows", () => {
    expect(screenAt("/")).toBe(Front);
    expect(screenAt("/how-it-works")).toBe(HowScreen);
    expect(screenAt("/how-it-works/x")).toBe(Inside);
    expect(screenAt("/thief/0123")).toBe(Thief);
    expect(screenAt("/vaults")).toBe(Inside);
  });
});

describe("what someone without a wallet can do", () => {
  it("is to open a real multisig, or to rob one", () => {
    const [example, thief, ...others] = links(at("/vaults", <LookAround />));
    expect(StrKey.isValidContract(example!.replace("/v/", ""))).toBe(true);
    expect([thief, others]).toEqual(["/thief", []]);
  });
});

describe("what someone with nothing to sign can do", () => {
  it("is to judge a practice bill, and nothing has been said about it yet", () => {
    const page = at("/vaults", <SpotTheFalse />);
    expect([...page.matchAll(/<button[^>]*>([^<]+)/g)].map(([, says]) => says)).toEqual([
      "Pay it",
      "It&#x27;s false",
    ]);
    expect(page).not.toContain("<mark>");
    expect(page).toMatch(/role="status"><\/p>/);
  });
});
