import { existsSync } from "node:fs";
import { join, sep } from "node:path";

import { serveStatic } from "@hono/node-server/serve-static";
import type { PhoneLinkView } from "@lionmouth/shared";
import { type Context, Hono } from "hono";
import { except } from "hono/combine";
import { etag } from "hono/etag";
import { secureHeaders } from "hono/secure-headers";

/** Stellar, the helper that hands out test money, and drand, which the browser asks by itself. */
const ASKED_BY_THE_APP = [
  "https://soroban-testnet.stellar.org",
  "https://horizon-testnet.stellar.org",
  "https://friendbot.stellar.org",
  "https://api.drand.sh",
];

/** Asked before and after a phone wallet signs anything. The first time, that is in a hidden frame. */
const VOUCHES_FOR_US = "https://verify.walletconnect.org";

/**
 * What a page of ours may load and who may show it. If someone slips a script into a page, the
 * browser doesn't run it, and it has nowhere to send anything.
 */
export const guard = (phones: PhoneLinkView | null) =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      // Wallets bring their own logos.
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: [
        "'self'",
        ...ASKED_BY_THE_APP,
        ...(phones ? [phones.relay, VOUCHES_FOR_US] : []),
      ],
      // WalletConnect's proof for the wallet that a request really comes from our address.
      frameSrc: phones ? [VOUCHES_FOR_US] : ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      // Nobody may put our pages in a frame and trick someone into clicking on them.
      frameAncestors: ["'none'"],
    },
    xFrameOptions: "DENY",
    // Some wallets open in a window of their own, and have to be able to answer.
    crossOriginOpenerPolicy: "same-origin-allow-popups",
    strictTransportSecurity: "max-age=15552000",
  });

/**
 * The built page for a path. Each one starts with what is on that screen, so there is something to read
 * before the app itself has arrived. `apps/web/build/pages.ts` makes them.
 */
const pageAt = (path: string): string =>
  path === "/"
    ? "index.html"
    : path === "/how-it-works" || path === "/thief"
      ? `${path.slice(1)}.html`
      : path.startsWith("/thief/")
        ? "game.html"
        : "app.html";

/** What the app is going to ask the API for first, by the path it opens on. */
const FIRST_ASKED: readonly (readonly [RegExp, string])[] = [
  [/^\/v\/(C[A-Z2-7]{55})(?:\/|$)/, "/api/vaults/"],
  [/^\/join\/([0-9a-f]{32})$/, "/api/setups/"],
  [/^\/thief\/([0-9a-f]{32})$/, "/api/thief/"],
];

/** Makes the browser ask for it along with the app's code, and not only once that has arrived. */
function askAhead(c: Context): void {
  for (const [page, api] of FIRST_ASKED) {
    const id = page.exec(c.req.path)?.[1];
    if (id) c.header("Link", `<${api}${id}>; rel=preload; as=fetch; crossorigin`);
  }
}

/** The built app, or null if it isn't there. */
export function serveWeb(folder: string): Hono | null {
  if (!existsSync(join(folder, "index.html"))) return null;
  const hashed = join(folder, "assets") + sep;
  const options = {
    // The build leaves a small copy next to each file.
    precompressed: true,
    onFound: (path: string, c: Context) => {
      // These names change with their contents. Everything else has to be asked for again.
      const forever = path.startsWith(hashed);
      c.header("Cache-Control", forever ? "public, max-age=31536000, immutable" : "no-cache");
    },
  };
  const app = new Hono();
  // The app has its own screen for each path. A missing file is a mistake, and stays one.
  const isFile = (c: Context) => /\.[^/]*$/.test(c.req.path);
  app.get(
    "*",
    except(isFile, etag(), (c, next) => {
      askAhead(c);
      return serveStatic({ ...options, path: join(folder, pageAt(c.req.path)) })(c, next);
    }),
  );
  app.use(serveStatic({ ...options, root: folder }));
  return app;
}
