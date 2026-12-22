import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    execArgv: ["--disable-warning=ExperimentalWarning"],
    // Locking and unlocking answers is real cryptography, which is slow on a busy computer.
    testTimeout: 30_000,
  },
});
