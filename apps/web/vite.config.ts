import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { pages } from "./build/pages.ts";
import { worker } from "./build/worker.ts";

/** Where the backend runs while the app is being worked on. In production it serves the app itself. */
const API = process.env["API"] ?? "http://localhost:8787";

export default defineConfig({
  plugins: [react(), worker(), pages()],
  server: { proxy: { "/api": API } },
  preview: { proxy: { "/api": API } },
  build: { target: "es2022" },
  // The first test that opens a wallet's code waits for all of it, which takes a busy computer a while.
  test: { testTimeout: 20_000 },
});
