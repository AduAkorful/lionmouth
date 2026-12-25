/** Names and codes as the vault takes them, so that a signed sentence has only one meaning. */

/** A name or label the vault accepts: up to 32 plain characters, with single spaces between words. */
export function isName(text: string): boolean {
  return text.length <= 32 && /^[A-Za-z0-9\-_'&/#]+(?: [A-Za-z0-9\-_'&/#]+)*$/.test(text);
}

/** What a name can be made of, for people whose own name doesn't fit. */
export const NAME_RULE =
  "Names can have up to 32 of the letters A to Z without accents, digits, spaces and - _ ' & / #.";

/** An asset code: up to 12 letters and digits. */
export function isCode(text: string): boolean {
  return /^[A-Za-z0-9]{1,12}$/.test(text);
}

/** What to call the file with a vault's records: "Studio-money-CBS7ACFD-records.csv". */
export const recordsName = ({ name, id }: { name: string; id: string }): string =>
  `${name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Multisig"}-${id.slice(0, 8)}-records.csv`;
