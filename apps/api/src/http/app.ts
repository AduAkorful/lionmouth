import type { PhoneLinkView, SettingsView } from "@lionmouth/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { every } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";

import { NoGame, NoSetup, NotAVault, NotYours, Refused, Unavailable } from "../errors.ts";
import { log } from "../log.ts";
import type { Reminders } from "../reminders/reminders.ts";
import type { Setups } from "../setups/setups.ts";
import type { Games } from "../thief/games.ts";
import type { Live } from "../vaults/live.ts";
import type { Vaults } from "../vaults/vaults.ts";
import { DAY, HOUR, MINUTE, rateLimit } from "./rate-limit.ts";
import { reminderRoutes } from "./reminder-routes.ts";
import { fail } from "./reply.ts";
import { BadRequest } from "./request.ts";
import { setupRoutes } from "./setup-routes.ts";
import { thiefRoutes } from "./thief-routes.ts";
import { vaultRoutes } from "./vault-routes.ts";
import { guard } from "./web.ts";

const READS_PER_MINUTE = 120;
const CHANGES_PER_MINUTE = 30;
/** Each of these is kept for a month. */
const PROPOSALS_PER_MINUTE = 10;
/**
 * We pay for these, from a few accounts with 10,000 XLM each. While the test network is full, asking or
 * answering costs 3 to 81 XLM and a new vault 24 to 155. So the most one visitor can use up in an hour
 * is about a third of what is there, and what is used up is replaced.
 */
const CALLS_PER_HOUR = 100;
const CREATIONS_PER_HOUR = 12;
/** In the thief demo we pay for all of it. A game takes a vault, and an attack up to seven calls. */
const GAMES_PER_HOUR = 6;
const ATTACKS_PER_HOUR = 40;

/** Everything the API speaks for. */
interface Parts {
  vaults: Vaults;
  setups: Setups;
  games: Games;
  reminders: Reminders;
  live: Live;
}

interface Extras {
  /** The built app, for every path that isn't ours. */
  web?: Hono | null;
  /** How the app reaches wallets on a phone. */
  phones?: PhoneLinkView | null;
  /** Resolves once what was changed so far is kept, even if the server's disk isn't. */
  saved?: () => Promise<void>;
}

/** The web server. `visitor` tells visitors apart, so nobody can use up everyone's share. */
export function createApp(
  { vaults, setups, games, reminders, live }: Parts,
  visitor: (c: Context) => string,
  { web = null, phones = null, saved = async () => {} }: Extras = {},
): Hono {
  const limit = (most: number, period: number) => rateLimit(most, period, visitor);
  const changes = limit(CHANGES_PER_MINUTE, MINUTE);
  /** For what exists nowhere else. Nobody is told that it worked before it is safe. */
  const safely: MiddlewareHandler = async (c, next) => {
    await next();
    if (c.res.ok && c.req.method !== "GET") await saved();
  };

  const api = new Hono();
  // There are no logins and no cookies, so any page may ask. The app tells the time by the date.
  api.use(cors({ exposeHeaders: ["Date"], maxAge: DAY }));
  // It leaves the live updates alone, which have to arrive one by one.
  api.use(compress());
  api.get("/health", (c) => c.json({ ok: true }));
  api.use(limit(READS_PER_MINUTE, MINUTE));
  api.get("/settings", (c) =>
    c.json({ phones, reminderKey: reminders.key } satisfies SettingsView),
  );
  api.route("/", vaultRoutes(vaults, live, every(changes, limit(CALLS_PER_HOUR, HOUR))));
  api.use("/setups/*", safely);
  api.use("/reminders", safely);
  api.route(
    "/",
    setupRoutes(setups, {
      changes,
      proposals: limit(PROPOSALS_PER_MINUTE, MINUTE),
      creations: limit(CREATIONS_PER_HOUR, HOUR),
    }),
  );
  api.route(
    "/",
    thiefRoutes(games, {
      games: limit(GAMES_PER_HOUR, HOUR),
      attacks: limit(ATTACKS_PER_HOUR, HOUR),
    }),
  );
  api.route("/", reminderRoutes(reminders, changes));
  api.all("*", nothingHere);

  const app = new Hono();
  app.use(guard(phones));
  app.route("/api", api);
  if (web) app.route("/", web);
  app.notFound(nothingHere);
  app.onError((error, c) => {
    if (error instanceof BadRequest) return fail(c, 400, "BadRequest", error.message);
    if (error instanceof NotAVault) return fail(c, 404, "NotAVault", error.message);
    if (error instanceof NoSetup) return fail(c, 404, "NoSetup", error.message);
    if (error instanceof NoGame) return fail(c, 404, "NoGame", error.message);
    if (error instanceof NotYours) return fail(c, 403, "NotYours", error.message);
    if (error instanceof Refused) return fail(c, 409, error.code, error.message);
    log(`${c.req.method} ${c.req.path} failed`, error);
    if (error instanceof Unavailable) return fail(c, 503, "Unavailable", error.message);
    return fail(c, 502, "Unavailable", "Stellar can't be reached right now. Please try again.");
  });
  return app;
}

function nothingHere(c: Context) {
  return fail(c, 404, "NotFound", "There is nothing here.");
}
