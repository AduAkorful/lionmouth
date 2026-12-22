/** Nothing private may be logged: no visitor addresses, and no answers before they are on chain. */
export function log(message: string, error?: unknown): void {
  const reason = error === undefined ? "" : `: ${explain(error)}`;
  console.log(`${new Date().toISOString()} ${message}${reason}`);
}

function explain(error: unknown): string {
  // Stellar's library throws the server's reply as it is, which is an object and not an Error.
  if (typeof error !== "object" || error === null || !("message" in error)) return String(error);
  const code = "code" in error ? ` (${String(error.code)})` : "";
  const cause = "cause" in error && error.cause ? `, because: ${explain(error.cause)}` : "";
  return `${String(error.message)}${code}${cause}`;
}
