/** The three parts of the app. Whoever only reads the front page never fetches the other two. */
import { screen } from "./ui/screen.tsx";

export const Landing = screen(async () => (await import("./landing/landing.tsx")).Landing);
export const Thief = screen(async () => (await import("./thief/thief.tsx")).Thief);
export const Inside = screen(async () => (await import("./inside.tsx")).Inside);

/** The part that shows this path. `app.tsx` has the same rules. */
export const screenAt = (path: string) =>
  path === "/" ? Landing : /^\/thief(\/|$)/.test(path) ? Thief : Inside;
