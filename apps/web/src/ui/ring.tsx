import { type CSSProperties, type ReactNode, type RefObject, useRef } from "react";

import { arcOf, type Person } from "../data/people.ts";
import { useRing } from "../rings/stage-context.tsx";
import type { Part } from "../rings/stage.ts";
import type { Standing } from "../vault/tally.ts";
import { Face } from "./face.tsx";
import { KeyMark } from "./key-mark.tsx";

/** With more signers than this, a ring only has room for their faces. */
const NAMED = 7;
/** With more than this, their names still fit, but only in a large ring. */
const ROOMY = 3;

/** What the styles call a ring with this many signers around it. */
const roomFor = (count: number) => (count > NAMED ? " crowd" : count > ROOMY ? " snug" : "");

interface RingProps {
  parts: readonly Part[];
  /** Goes in the ring's mouth. */
  children?: ReactNode;
  /** The mouth holds a field, so all of it can be clicked to type there. */
  field?: boolean;
  seats?: ReactNode;
  /** How many signers sit around it. One, unless this says otherwise. */
  count?: number;
  style?: CSSProperties | undefined;
  /** For whoever needs to know where the ring is. */
  gap?: RefObject<HTMLDivElement | null> | undefined;
}

export function Ring(props: RingProps) {
  const { parts, children, field = false, seats, count = 1, style, gap } = props;
  const own = useRef<HTMLDivElement>(null);
  const ref = gap ?? own;
  useRing(ref, parts);
  const Mouth = field ? "label" : "div";
  return (
    <div className={`ring${roomFor(count)}`} ref={ref} style={style}>
      <Mouth className="mouth">{children}</Mouth>
      {seats}
    </div>
  );
}

const MARKS = {
  signed: "M4.4 8.4l2.5 2.4 4.8-5.2",
  differs: "M5 5l6 6M11 5l-6 6",
  unopened: "M4.6 8h6.8",
} as const;

/** Where someone stands, as a tick, a cross, a dash or an empty circle in their colour. */
export function Mark({ person, standing }: { person: Person; standing: Standing }) {
  return (
    <svg className="mark" viewBox="0 0 16 16" aria-hidden="true">
      {standing === "absent" ? (
        <circle cx="8" cy="8" r="7" className="none" />
      ) : (
        <>
          <circle cx="8" cy="8" r="8" fill={person.colour} />
          <path d={MARKS[standing]} />
        </>
      )}
    </svg>
  );
}

interface SeatProps {
  person: Person;
  repeated?: boolean;
  /** Where on the ring, in radians. */
  at: number;
  /** "plain" where signing isn't the subject, such as the list of signers. */
  standing: Standing | "plain";
  /** Under the name, where the name alone doesn't say enough. */
  words?: string | undefined;
}

export function Seat({ person, repeated = false, at, standing, words }: SeatProps) {
  const style = {
    "--c": person.colour,
    left: `${50 + 43 * Math.cos(at)}%`,
    top: `${50 + 43 * Math.sin(at)}%`,
  } as CSSProperties;
  return (
    <span
      className={`seat ${standing}`}
      style={style}
      title={words ? `${person.name}: ${words}` : person.name}
      aria-hidden={repeated || undefined}
    >
      <span className="disc">
        <Face of={person.wallet ?? person.name} colour={person.colour} />
        {standing !== "plain" && standing !== "absent" && (
          <Mark person={person} standing={standing} />
        )}
      </span>
      <span className="name">
        <span className="called">
          <b>{person.isMe ? "You" : person.name}</b>
          {person.hasKey && <KeyMark colour={person.colour} />}
        </span>
        {words && <span className="soft">{words}</span>}
      </span>
    </span>
  );
}

interface SeatsProps {
  people: readonly Person[];
  /** The page says the same beside the ring, so a screen reader shouldn't read it twice. */
  repeated?: boolean;
  standing: (person: Person) => Standing | "plain";
  words?: (person: Person) => string;
}

/** Everyone's seat, each in the middle of the part they hold. */
export function Seats({ people, repeated = false, standing, words }: SeatsProps) {
  return people.map((person) => (
    <Seat
      key={person.index}
      person={person}
      repeated={repeated}
      at={arcOf(person.index, people).at}
      standing={standing(person)}
      words={words?.(person)}
    />
  ));
}

/** What a mark beside a name means, for whoever can't see it. */
const MEANS: Record<Standing, string> = {
  signed: "signed",
  differs: "signed something else",
  unopened: "signed, but it wasn't opened",
  absent: "not signed",
};

/**
 * The signers of one request in a row under its ring. The styles only show it where the ring is too
 * small to name them, but a screen reader always finds the names here.
 */
export function SignerRow({
  people,
  standing,
}: {
  people: readonly Person[];
  standing: (person: Person) => Standing;
}) {
  return (
    <ul className={`sigs${roomFor(people.length)}`}>
      {people.map((person) => (
        <li key={person.index} className={standing(person)}>
          <Mark person={person} standing={standing(person)} />
          {person.isMe ? "You" : person.name}
          {person.hasKey && <KeyMark colour={person.colour} />}
          <span className="hidden">, {MEANS[standing(person)]}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Everyone's names and colours in a row, for where the ring only has room for faces. The styles show
 * it there and nowhere else. A screen reader already found the names at the ring.
 */
export function Names({ people }: { people: readonly Person[] }) {
  return (
    <p className={`names${roomFor(people.length)}`} aria-hidden="true">
      {people.map(({ index, name, wallet, colour, isMe, hasKey }) => (
        <span key={index}>
          <Face of={wallet ?? name} colour={colour} />
          {isMe ? "You" : name}
          {hasKey && <KeyMark colour={colour} />}
        </span>
      ))}
    </p>
  );
}
