import "@fontsource-variable/mona-sans/standard.css";
import "@fontsource/martian-mono/latin-400.css";
import "./styles/base.css";
import "./styles/ring.css";
import "./styles/screens.css";
import "./styles/landing.css";
import "./styles/thief.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app.tsx";

createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
