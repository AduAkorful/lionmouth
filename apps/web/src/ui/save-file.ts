/** Hands someone a file that was made or fetched here, the way a download arrives. */
export function saveFile(name: string, type: string, contents: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([contents], { type }));
  link.download = name;
  link.click();
  // The browser has to have read it by then.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
