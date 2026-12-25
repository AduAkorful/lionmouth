/**
 * Finishes the app once it is built, so that a page shows before any of its code has arrived:
 *
 * - The front page, "How it works" and the thief's first page are drawn now, because they are the same
 *   for everyone. The others start with the top of the page.
 * - Each page has its styles in it, and names every other file it needs at the start. The browser would
 *   otherwise find out one by one.
 * - Everything is compressed here once, and much smaller than a server could do it for each visitor.
 *   Vercel does that by itself.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

import react from "@vitejs/plugin-react";
import { createServer, type Plugin, type Rolldown } from "vite";

import type * as Pages from "../src/pages.tsx";

interface Page {
  /** The backend picks the file for a path. See `pageAt` in `apps/api/src/http/web.ts`. */
  file: string;
  /** What it shows, or for a page that isn't the same for everyone, a path that is like it. */
  path: string;
  whole: boolean;
  title: string;
  /** Where the code of its screen starts. */
  screen: string;
}

const LANDING = "src/landing/landing.tsx";
const HOW = "src/landing/how-it-works.tsx";
const THIEF = "src/thief/thief.tsx";
const INSIDE = "src/inside.tsx";
const PAGES: readonly Page[] = [
  { file: "index.html", path: "/", whole: true, title: "Lionmouth", screen: LANDING },
  {
    file: "how-it-works.html",
    path: "/how-it-works",
    whole: true,
    title: "How it works | Lionmouth",
    screen: HOW,
  },
  {
    file: "thief.html",
    path: "/thief",
    whole: true,
    title: "Rob a multisig | Lionmouth",
    screen: THIEF,
  },
  { file: "game.html", path: "/thief/x", whole: false, title: "Lionmouth", screen: THIEF },
  { file: "app.html", path: "/vaults", whole: false, title: "Lionmouth", screen: INSIDE },
];

/** Most of Stellar's library. Any page that starts with it keeps people waiting. */
const HEAVY = "/xdr/generated/";
/** The one font that every page is written in. */
const FONT = /mona-sans-latin-standard-normal-[^/]*\.woff2$/;

export function pages(): Plugin {
  let folder = "";
  let root = "";
  /** The files each page needs at the start. */
  const needed = new Map<string, string[]>();
  let font = "";
  let backend = "";

  return {
    name: "lionmouth:pages",
    apply: "build",
    configResolved(config) {
      root = config.root;
      folder = join(root, config.build.outDir);
      backend = String(config.env["VITE_API_URL"] ?? "");
    },
    generateBundle(_, bundle) {
      font = Object.keys(bundle).find((name) => FONT.test(name)) ?? this.error("No font.");
      for (const { file, screen } of PAGES) {
        const chunks = chunksOf(bundle, join(root, screen));
        const heavy = chunks.find((chunk) => chunk.moduleIds.some((id) => id.includes(HEAVY)));
        if (heavy) {
          this.error(
            `${file} starts with Stellar's whole library, in ${heavy.fileName}. ` +
              "Take what needs it from src/data/stellar.ts instead.",
          );
        }
        needed.set(
          file,
          chunks.map(({ fileName }) => fileName),
        );
      }
    },
    async closeBundle() {
      const empty = await readFile(join(folder, "index.html"), "utf8");
      const [link, sheet] = /<link rel="stylesheet"[^>]* href="\/([^"]+)">/.exec(empty) ?? [];
      if (!link || !sheet) return this.error("index.html has no styles.");
      const styles = `<style>${(await readFile(join(folder, sheet), "utf8")).trim()}</style>`;
      const drawn = await drawAll(root);
      for (const { file, path, whole, title } of PAGES) {
        const preloads = [
          // A page that isn't the same for everyone asks the backend something at once.
          ...(backend && !whole ? [`<link rel="preconnect" crossorigin href="${backend}" />`] : []),
          `<link rel="preload" as="font" type="font/woff2" crossorigin href="/${font}" />`,
          ...needed
            .get(file)!
            .filter((name) => !empty.includes(`"/${name}"`))
            .map((name) => `<link rel="modulepreload" crossorigin href="/${name}" />`),
        ];
        const page = replace(empty, [
          [link, styles],
          [/<title>.*<\/title>/, `<title>${title}</title>\n    ${preloads.join("\n    ")}`],
          [
            '<div id="app"></div>',
            `<div id="app"${whole ? ` data-shows="${path}"` : ""}>${drawn.get(file)!}</div>`,
          ],
        ]);
        await writeFile(join(folder, file), page);
      }
      if (!process.env["VERCEL"]) await compress(folder);
    },
  };
}

/** A chunk with everything that has to be there before it can start. */
function chunksOf(bundle: Rolldown.OutputBundle, start: string): Rolldown.OutputChunk[] {
  const found = new Set<Rolldown.OutputChunk>();
  const add = (chunk: Rolldown.OutputAsset | Rolldown.OutputChunk | undefined) => {
    if (chunk?.type !== "chunk" || found.has(chunk)) return;
    found.add(chunk);
    for (const name of chunk.imports) add(bundle[name]);
  };
  add(
    Object.values(bundle).find((one) => one.type === "chunk" && one.facadeModuleId === start) ??
      undefined,
  );
  if (found.size === 0) throw new Error(`${start} has no chunk of its own.`);
  return [...found];
}

/** Runs the app's own screens here, without a browser. Returns the contents of each page. */
async function drawAll(root: string): Promise<Map<string, string>> {
  const server = await createServer({
    root,
    configFile: false,
    plugins: [react()],
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { draw, drawTop } = (await server.ssrLoadModule("/src/pages.tsx")) as typeof Pages;
    const drawn = new Map<string, string>();
    for (const { file, path, whole } of PAGES) {
      drawn.set(file, whole ? await draw(path) : drawTop(path));
    }
    return drawn;
  } finally {
    await server.close();
  }
}

function replace(text: string, pairs: readonly (readonly [string | RegExp, string])[]): string {
  return pairs.reduce((text, [what, by]) => {
    const replaced = text.replace(what, () => by);
    if (replaced === text) throw new Error(`index.html has no ${what}.`);
    return replaced;
  }, text);
}

/** Smaller files than this don't get any faster. */
const WORTH_IT = 1_024;

async function compress(folder: string): Promise<void> {
  const files = await readdir(folder, { recursive: true });
  await Promise.all(
    files
      .filter((name) => /\.(css|html|js|svg)$/.test(name))
      .map(async (name) => {
        const path = join(folder, name);
        const contents = await readFile(path);
        if (contents.length < WORTH_IT) return;
        const params = { [constants.BROTLI_PARAM_SIZE_HINT]: contents.length };
        await Promise.all([
          writeFile(`${path}.br`, await promisify(brotliCompress)(contents, { params })),
          writeFile(`${path}.gz`, await promisify(gzip)(contents, { level: 9 })),
        ]);
      }),
  );
}
