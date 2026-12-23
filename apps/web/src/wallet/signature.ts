const LENGTH = 64;

/**
 * Reads the signature a wallet returned, or returns null if it isn't one.
 *
 * SEP-53 says what to sign, but not how to write the signature down. Varial, xBull and OneKey use
 * base64, Scopuly uses hex, and older versions of Varial returned the bytes themselves.
 */
export function readSignature(answer: unknown): Uint8Array | null {
  const bytes = typeof answer === "string" ? fromText(answer.trim()) : answer;
  return bytes instanceof Uint8Array && bytes.length === LENGTH ? Uint8Array.from(bytes) : null;
}

function fromText(text: string): Uint8Array | null {
  // 128 hex digits are also valid base64, but for 96 bytes, so this can't misread a signature.
  if (/^[0-9a-f]{128}$/i.test(text)) {
    return Uint8Array.from({ length: LENGTH }, (_, i) =>
      parseInt(text.slice(2 * i, 2 * i + 2), 16),
    );
  }
  try {
    return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}
