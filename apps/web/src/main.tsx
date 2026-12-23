import "@fontsource-variable/mona-sans/standard.css";
import "@fontsource/martian-mono/latin-400.css";
import "./styles/base.css";
import "./styles/ring.css";
import "./styles/screens.css";
import "./styles/landing.css";
import "./styles/thief.css";

import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";

import { App } from "./app.tsx";
import { screenAt } from "./screens.ts";

const root = document.getElementById("app")!;
const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

/** The page already shows this path if it was drawn when the app was built. See `build/pages.ts`. */
const show = () => {
  if (root.dataset["shows"] === location.pathname) hydrateRoot(root, app);
  else createRoot(root).render(app);
};
// Until the code of this screen is here, whatever the page came with stays. If it can't be fetched,
// the app says so itself.
screenAt(location.pathname).fetch().then(show, show);
