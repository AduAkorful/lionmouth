import { existsSync } from "node:fs";
import { join, sep } from "node:path";

import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";

/** Stellar, the helper that hands out test money, and drand, which the browser asks by itself. */
const ASKED_BY_THE_APP = [
  "https://soroban-testnet.stellar.org",
  "https://horizon-testnet.stellar.org",
  "https://friendbot.stellar.org",
  "https://api.drand.sh",
];

/**
 * What a page of ours may load and who may show it. If someone slips a script into a page, the
 * browser doesn't run it, and it has nowhere to send anything.
 */
export const guard = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com"],
    // Wallets bring their own logos.
    imgSrc: ["'self'", "data:", "https:"],
    connectSrc: ["'self'", ...ASKED_BY_THE_APP],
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

/** The built app, or null if it isn't there. */
export function serveWeb(folder: string): Hono | null {
  if (!existsSync(join(folder, "index.html"))) return null;
  const hashed = join(folder, "assets") + sep;
  const app = new Hono();
  app.use(
    serveStatic({
      root: folder,
      onFound: (path, c) => {
        // These names change with their contents. Everything else has to be asked for again.
        const forever = path.startsWith(hashed);
        c.header("Cache-Control", forever ? "public, max-age=31536000, immutable" : "no-cache");
      },
    }),
  );
  // The app has its own screen for each path. A missing file is a mistake, and stays one.
  app.get("*", async (c, next) => {
    if (/\.[^/]*$/.test(c.req.path)) return next();
    c.header("Cache-Control", "no-cache");
    return serveStatic({ path: join(folder, "index.html") })(c, next);
  });
  return app;
}
