/**
 * The shapes of the woven rings. A ring is a bundle of closed lines in three layers, and each point
 * on a line is a distance from the centre and a height above the page.
 */

export interface Layer {
  /** How many lines. */
  lines: number;
  /** How many points each line has. */
  points: number;
  radius: number;
  spread: number;
}

export const LAYERS: readonly Layer[] = [
  { lines: 26, points: 420, radius: 0.76, spread: 0.2 },
  { lines: 20, points: 480, radius: 0.595, spread: 0.13 },
  { lines: 14, points: 480, radius: 0.465, spread: 0.075 },
];
export const POINTS = LAYERS.reduce((sum, layer) => sum + layer.lines * layer.points, 0);
export const TURN = Math.PI * 2;

/** Two numbers per point: distance and height. */
export type Shape = Float32Array<ArrayBuffer>;

/** What a ring says. The same shape always comes back for the same description. */
export type ShapeName =
  | { kind: "blank" }
  /** A sealed answer: a tangle drawn from its hash, which says nothing about what is inside. */
  | { kind: "sealed"; seed: string }
  /** An answer in the open. `strength` is less than 1 while someone is still typing it. */
  | { kind: "woven"; seed: string; strength: number };

export const BLANK: ShapeName = { kind: "blank" };
export const woven = (seed: string, strength = 1): ShapeName => ({ kind: "woven", seed, strength });
export const sealed = (seed: string): ShapeName => ({ kind: "sealed", seed });

export function nameKey(name: ShapeName): string {
  return name.kind === "blank"
    ? "blank"
    : `${name.kind}~${name.kind === "woven" ? name.strength : 1}~${name.seed}`;
}

/** Enough for every ring on a busy screen, and small enough to forget the ones typed along the way. */
const REMEMBERED = 60;
const made = new Map<string, Shape>();

export function shapeOf(name: ShapeName): Shape {
  const key = nameKey(name);
  const known = made.get(key);
  if (known) return known;
  const oldest = made.keys().next();
  if (made.size >= REMEMBERED && !oldest.done) made.delete(oldest.value);
  const shape =
    name.kind === "blank"
      ? blank()
      : name.kind === "sealed"
        ? tangle(name.seed)
        : weave(name.seed, name.strength);
  made.set(key, shape);
  return shape;
}

/** A stream of numbers between 0 and 1 that depends only on the text. It isn't for secrets. */
export function numbersFrom(text: string): () => number {
  let h = 1_779_033_703 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 3_432_918_353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2_246_822_507);
    h = Math.imul(h ^ (h >>> 13), 3_266_489_909);
    h ^= h >>> 16;
    return (h >>> 0) / 4_294_967_296;
  };
}

/**
 * One of the waves that a line is made of. It goes round `times` times on its way round the ring, which
 * is always less often than the line has points.
 */
interface Wave {
  times: number;
  size: number;
  start: number;
}

interface Line {
  waves: readonly Wave[];
  /** How far from the centre a point is, given what the waves add up to there. */
  distance: (out: number) => number;
  /** How much of the waves' height is used. */
  lift: number;
}

/** The sine and cosine of each step round the circle. A line of 480 points takes 480 steps. */
const circles = new Map<number, { sine: Float64Array; cosine: Float64Array }>();
function circleOf(points: number) {
  const known = circles.get(points);
  if (known) return known;
  const angles = Float64Array.from({ length: points }, (_, i) => (i / points) * TURN);
  const circle = { sine: angles.map(Math.sin), cosine: angles.map(Math.cos) };
  circles.set(points, circle);
  return circle;
}

/**
 * A shape is 27,000 points of up to six waves each, and some screens need many shapes at once. Every
 * wave closes after a whole number of turns, so all of its points are on the circle's own steps, and
 * only the start of each wave needs a sine of its own. That is about four times as fast.
 */
function draw(each: (layer: Layer, index: number, line: number) => Line): Shape {
  const shape = new Float32Array(POINTS * 2);
  let at = 0;
  LAYERS.forEach((layer, index) => {
    const { points } = layer;
    const { sine, cosine } = circleOf(points);
    const out = new Float64Array(points);
    const up = new Float64Array(points);
    for (let number = 0; number < layer.lines; number += 1) {
      const line = each(layer, index, number);
      out.fill(0);
      up.fill(0);
      for (const { times, size, start } of line.waves) {
        const along = size * Math.cos(start);
        const across = size * Math.sin(start);
        let step = 0;
        for (let point = 0; point < points; point += 1) {
          const s = sine[step]!;
          const c = cosine[step]!;
          out[point]! += s * along + c * across;
          up[point]! += c * along - s * across;
          step += times;
          if (step >= points) step -= points;
        }
      }
      for (let point = 0; point < points; point += 1) {
        shape[at++] = line.distance(out[point]!);
        shape[at++] = up[point]! * line.lift;
      }
    }
  });
  return shape;
}

const flat = (layer: Layer, line: number) => (line / (layer.lines - 1) - 0.5) * layer.spread * 1.5;

function blank(): Shape {
  return draw((layer, _, line) => {
    const distance = layer.radius + flat(layer, line);
    return { waves: [], distance: () => distance, lift: 0 };
  });
}

function weave(seed: string, strength: number): Shape {
  const next = numbersFrom(seed);
  const petals = 5 + Math.floor(next() * 8);
  const waves = LAYERS.map((layer, index) => ({
    big: petals * (index === 2 ? 2 : 1) * (index === 0 && petals < 7 && next() > 0.5 ? 2 : 1),
    small: petals * (2 + Math.floor(next() * 3)),
    height: layer.spread * (0.62 + next() * 0.38),
    ripple: layer.spread * (0.12 + next() * 0.34),
    skip: 1 + Math.floor(next() * 3),
    start: next() * TURN,
    rippleStart: next() * TURN,
  }));
  return draw((layer, index, line) => {
    const { big, small, height, ripple, skip, start, rippleStart } = waves[index]!;
    const turn = (line / layer.lines) * TURN;
    const middle = layer.radius + (1 - strength) * flat(layer, line);
    return {
      waves: [
        { times: big, size: height, start: turn + start },
        { times: small, size: ripple, start: rippleStart - skip * turn },
      ],
      distance: (out) => middle + strength * out,
      lift: strength,
    };
  });
}

function tangle(seed: string): Shape {
  const next = numbersFrom(seed);
  const waves = [1, 2, 3, 5, 7, 9].map((times) => ({
    times,
    size: (0.35 + next()) / (1.4 + times * 0.32),
    start: next() * TURN,
    drift: (next() - 0.5) * 2.4,
  }));
  const lines = LAYERS.map((layer) =>
    Array.from({ length: layer.lines }, () => [next() * 1.5, 0.6 + next() * 0.75] as const),
  );
  return draw((layer, index, line) => {
    const [offset, size] = lines[index]![line]!;
    const reach = 1.25 * layer.spread * 0.62 * size;
    return {
      waves: waves.map(({ times, size, start, drift }) => ({
        times,
        size,
        start: start + drift * (line / layer.lines) * 3.1 + offset * (times % 3),
      })),
      // Held inside the ring's own band, so a sealed part never spills over its neighbours.
      distance: (out) => Math.max(0.36, layer.radius + Math.tanh(out / 1.25) * reach),
      lift: 0.17 * size,
    };
  });
}
