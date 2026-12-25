/** The four parts of the app. Whoever only reads the front page never fetches the others. */
import { screen } from "./ui/screen.tsx";

export const Landing = screen(async () => (await import("./landing/landing.tsx")).Landing);
export const HowItWorks = screen(
  async () => (await import("./landing/how-it-works.tsx")).HowItWorks,
);
export const Thief = screen(async () => (await import("./thief/thief.tsx")).Thief);
export const Inside = screen(async () => (await import("./inside.tsx")).Inside);

/** The part that shows this path. `app.tsx` has the same rules. */
export const screenAt = (path: string) =>
  path === "/"
    ? Landing
    : path === "/how-it-works"
      ? HowItWorks
      : /^\/thief(\/|$)/.test(path)
        ? Thief
        : Inside;
