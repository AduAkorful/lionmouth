import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button } from "../src/ui/button.tsx";
import { Hint } from "../src/ui/hint.tsx";
import { Slowly } from "../src/ui/slowly.tsx";

const html = renderToStaticMarkup;

describe("a button that does nothing for now", () => {
  it("shows that it is at work, unless something else is", () => {
    expect(html(<Button busy>Make it</Button>)).toContain('aria-disabled="true" data-busy="true"');
    const waiting = html(<Button waiting>Make it</Button>);
    expect(waiting).toContain('aria-disabled="true"');
    expect(waiting).not.toContain("data-busy");
  });

  it("looks like any other when it can be pressed, and never loses the keyboard", () => {
    expect(html(<Button busy={false}>Make it</Button>)).toBe(
      '<button type="button">Make it</button>',
    );
    expect(html(<Button busy>Make it</Button>)).not.toContain(" disabled");
  });
});

describe("the line below it", () => {
  it("doesn't blame the network before that is slow", () => {
    expect(html(<Slowly>Making it.</Slowly>)).toBe("Making it.");
    expect(html(<Slowly />)).toBe("");
  });

  it("says what is happening, and what went wrong once nothing is", () => {
    expect(html(<Hint busy="Sending it.">It failed.</Hint>)).toContain("Sending it.");
    expect(html(<Hint busy={false}>It failed.</Hint>)).toContain("It failed.");
    expect(html(<Hint busy={false}>It failed.</Hint>)).not.toContain("busy");
  });
});
