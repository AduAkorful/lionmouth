/**
 * Makes the file that shows reminders. It is on its own at the top of the site, because a browser only
 * lets it look after pages below its own address, and under one name, because the browser asks for that
 * name again to see whether it has changed.
 */
import { join } from "node:path";

import { build, type Plugin, type Rolldown } from "vite";

const NAME = "reminders.js";

export function worker(): Plugin {
  let root = "";
  return {
    name: "lionmouth:worker",
    configResolved(config) {
      root = config.root;
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: NAME, source: await bundle(root) });
    },
    configureServer({ middlewares }) {
      middlewares.use(`/${NAME}`, (_, reply, next) => {
        bundle(root).then(
          (code) => reply.setHeader("Content-Type", "text/javascript").end(code),
          next,
        );
      });
    },
  };
}

async function bundle(root: string): Promise<string> {
  const output = (await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      rolldownOptions: { input: join(root, "worker/reminders.ts"), output: { format: "iife" } },
    },
  })) as Rolldown.RolldownOutput;
  return output.output[0].code;
}
