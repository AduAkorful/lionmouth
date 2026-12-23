/** What the app's pages look like before any of its code has arrived. Only the build uses this. */
import { renderToString } from "react-dom/server";
import { Router } from "wouter";

import { App } from "./app.tsx";
import { FrontBar } from "./landing/front-bar.tsx";
import { screenAt } from "./screens.ts";
import { TopBar } from "./ui/header.tsx";

/** A page that is the same for everyone, exactly as the app itself draws it. */
export async function draw(path: string): Promise<string> {
  await screenAt(path).fetch();
  return renderToString(
    <Router ssrPath={path}>
      <App />
    </Router>,
  );
}

/** The top of a page whose contents aren't known yet. */
export function drawTop(path: string): string {
  return renderToString(
    <Router ssrPath={path}>
      <div className="inside">
        {path.startsWith("/thief") ? <FrontBar /> : <TopBar />}
        <p className="loading">Loading</p>
      </div>
    </Router>,
  );
}
