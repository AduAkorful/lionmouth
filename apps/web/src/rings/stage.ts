/**
 * One canvas behind the whole app, and every ring on it.
 *
 * Screens leave round gaps and say what belongs in them. The stage follows those gaps as the page
 * moves, and turns each ring from what it was into what it is now. A ring keeps its identity when a
 * screen changes, so a signer's part visibly travels from the list into the request they open.
 */
import { type Colour, Painter, type RingModel, type Stroke } from "./painter.ts";
import { nameKey, type ShapeName, shapeOf, TURN } from "./shapes.ts";

export interface Part {
  /** Stays the same for as long as this is the same thing, such as "question 17, Ama". */
  id: string;
  shape: ShapeName;
  colour: Colour;
  alpha: number;
  /** The middle of the part and half its width, in radians. Without it the ring is whole. */
  arc?: { at: number; half: number };
  /** An empty part is drawn with a few lines, and the rest fade in as it fills. */
  sparse?: boolean;
  /** Closes the gaps between parts and lets their colours run into each other. */
  joined?: boolean;
  /** Soft ends, for shapes that don't end neatly. */
  soft?: number;
  /** Keeps turning, this many radians a second. */
  turn?: number;
  /** How it is turned when it rests. */
  spin?: number;
  /** How long it takes to become this shape, in milliseconds, and how hard it is wrung meanwhile. */
  change?: { ms: number; wring: number };
}

interface Ring {
  model: RingModel;
  part: Part;
  shape: string;
  /** The gap it belongs in, or null once it is fading out. */
  gap: Element | null;
  x: number;
  y: number;
  size: number;
  /** How far it still has to travel after moving to another gap. */
  dx: number;
  dy: number;
  dsize: number;
  alpha: number;
  colour: [number, number, number];
  spin: number;
  tilt: [number, number];
  changedAt: number;
  half: number | null;
  soft: number;
  density: number;
  /** In a crowd, each ring is drawn with fewer lines. */
  crowded: boolean;
}

/** Room above and below the window, so scrolling never shows a ring that is cut off. */
const MARGIN = 200;
const WHOLE = 3.6;
/** With more parts than this in one ring, each is drawn with half its lines. */
const CROWD = 6;
const CHANGE = { ms: 900, wring: 0 };
/** After this many frames in a row that each took this long, in milliseconds, movement stops. */
const SLOW = { frames: 4, ms: 150 };

export class Stage {
  readonly #canvas: HTMLCanvasElement;
  readonly #painter: Painter;
  readonly #rings = new Map<string, Ring>();
  readonly #stillness = matchMedia("(prefers-reduced-motion: reduce)");
  readonly #stop = new AbortController();
  #pointer: [number, number] = [innerWidth / 2, innerHeight / 2];
  #night = 0;
  #wantsNight = 0;
  #last = 0;
  #drawn = "";
  #frame = 0;
  /** How many slow frames in a row were painted. */
  #slow = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#painter = new Painter(canvas);
    const options = { passive: true, signal: this.#stop.signal };
    addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType === "mouse") this.#pointer = [event.clientX, event.clientY];
      },
      options,
    );
    this.#frame = requestAnimationFrame(this.#tick);
  }

  /**
   * Whether rings go straight to where they belong. Some people ask for that, and a computer that
   * draws without a graphics card needs it: it would take many seconds to show every step.
   */
  get #calm(): boolean {
    return this.#stillness.matches || this.#slow >= SLOW.frames;
  }

  close(): void {
    cancelAnimationFrame(this.#frame);
    this.#stop.abort();
    for (const ring of this.#rings.values()) ring.model.free();
    this.#rings.clear();
  }

  /** Puts these parts in a gap, moving or changing the ones that already exist. */
  place(gap: Element, parts: readonly Part[]): void {
    const kept = new Set(parts.map((part) => part.id));
    for (const [id, ring] of this.#rings) {
      if (ring.gap === gap && !kept.has(id)) ring.gap = null;
    }
    for (const part of parts) {
      const ring = this.#rings.get(part.id) ?? this.#create(gap, part);
      this.#move(ring, gap);
      const shape = nameKey(part.shape);
      if (ring.shape !== shape) {
        ring.model.turnInto(shapeOf(part.shape));
        ring.shape = shape;
        ring.changedAt = performance.now();
      }
      ring.part = part;
      ring.crowded = parts.length > CROWD;
    }
  }

  /** The gap is gone. Its rings fade, unless another gap asks for them before the next frame. */
  clear(gap: Element): void {
    for (const ring of this.#rings.values()) if (ring.gap === gap) ring.gap = null;
  }

  /** Rings glow a little more against the darker background of sealed answers. */
  night(on: boolean): void {
    this.#wantsNight = on ? 1 : 0;
  }

  #create(gap: Element, part: Part): Ring {
    const to = placeOf(gap);
    const ring: Ring = {
      model: this.#painter.model(shapeOf(part.shape)),
      part,
      shape: nameKey(part.shape),
      gap,
      ...to,
      dx: 0,
      dy: 0,
      dsize: -to.size * 0.08,
      alpha: 0,
      colour: [...part.colour],
      spin: part.spin ?? 0,
      tilt: [0, 0],
      changedAt: Number.NEGATIVE_INFINITY,
      half: null,
      soft: 0.012,
      density: part.sparse ? 0 : 1,
      crowded: false,
    };
    this.#rings.set(part.id, ring);
    return ring;
  }

  #move(ring: Ring, gap: Element): void {
    if (ring.gap === gap) return;
    const to = placeOf(gap);
    if (!this.#calm) {
      ring.dx = ring.x - to.x;
      ring.dy = ring.y - to.y;
      ring.dsize = ring.size - to.size;
    }
    ring.gap = gap;
  }

  readonly #tick = (now: number): void => {
    this.#frame = requestAnimationFrame(this.#tick);
    const passed = now - this.#last;
    const seconds = Math.min(0.05, passed / 1000);
    this.#last = now;
    const still = this.#calm;
    /** How much of the remaining way to go in this frame. */
    const near = (speed: number) => (still ? 1 : 1 - Math.exp(-seconds * speed));

    this.#night += (this.#wantsNight - this.#night) * near(5);
    if (Math.abs(this.#night - this.#wantsNight) < 0.002) this.#night = this.#wantsNight;

    const strokes: { model: RingModel; stroke: Stroke; mixing: number }[] = [];
    for (const [id, ring] of this.#rings) {
      this.#advance(ring, now, seconds, near);
      if (!ring.gap && ring.alpha < 0.01) {
        ring.model.free();
        this.#rings.delete(id);
        continue;
      }
      const stroke = this.#strokeOf(ring, now);
      const { density, crowded } = ring;
      const { mixing } = ring.model;
      const lines = crowded ? "half" : "all";
      if (density > 0.01) {
        const alpha = stroke.alpha * density;
        strokes.push({ model: ring.model, mixing, stroke: { ...stroke, lines, alpha } });
      }
      if (density < 0.99) {
        const alpha = stroke.alpha * (1 - density);
        strokes.push({ model: ring.model, mixing, stroke: { ...stroke, lines: "few", alpha } });
      }
    }
    const painted = this.#paint(strokes);
    if (!this.#calm) this.#slow = painted && passed > SLOW.ms ? this.#slow + 1 : 0;
  };

  #advance(ring: Ring, now: number, seconds: number, near: (speed: number) => number): void {
    const { part } = ring;
    if (ring.gap) {
      const to = placeOf(ring.gap);
      const step = near(4.6);
      ring.dx -= ring.dx * step;
      ring.dy -= ring.dy * step;
      ring.dsize -= ring.dsize * step;
      ring.x = to.x + ring.dx;
      ring.y = to.y + ring.dy;
      ring.size = to.size + ring.dsize;
    }
    ring.alpha += ((ring.gap ? part.alpha : 0) - ring.alpha) * near(ring.gap ? 4 : 9);
    ring.colour.forEach((value, i) => {
      ring.colour[i] = value + (part.colour[i]! - value) * near(6);
    });

    const { ms, wring } = part.change ?? CHANGE;
    const done = this.#calm ? 1 : Math.min(1, (now - ring.changedAt) / ms);
    ring.model.mixing = done < 0.5 ? 4 * done ** 3 : 1 - (2 - 2 * done) ** 3 / 2;
    const bend = Math.sin(Math.PI * done) * wring;

    if (part.turn && !this.#calm) {
      ring.spin += part.turn * seconds;
    } else {
      const rest = part.spin ?? 0;
      const home = rest + Math.round((ring.spin - rest) / TURN) * TURN;
      ring.spin += (home - ring.spin) * near(2.6);
    }
    const leans = ring.size > 70 && !this.#calm;
    const lean = leans
      ? [
          ((this.#pointer[1] - ring.y) / innerHeight) * -0.3,
          ((this.#pointer[0] - ring.x) / innerWidth) * 0.3,
        ]
      : [0, 0];
    ring.tilt[0] += (lean[0]! + Math.abs(bend) * 0.55 - ring.tilt[0]) * near(5);
    ring.tilt[1] += (lean[1]! + bend * 0.3 - ring.tilt[1]) * near(5);

    // The gap between two parts is a few pixels wide at any size, and closes when they are joined.
    const seam = Math.min(0.2, Math.max(0.05, 4.2 / Math.max(1, ring.size)));
    const half = part.arc ? part.arc.half - (part.joined ? 0 : seam / 2) : WHOLE;
    const soft = !part.arc ? 0.012 : part.joined ? part.arc.half * 0.19 : (part.soft ?? 0.012);
    ring.half = ring.half === null ? half : ring.half + (half - ring.half) * near(4.2);
    ring.soft += (soft - ring.soft) * near(3);
    ring.density += ((part.sparse ? 0 : 1) - ring.density) * near(7);
  }

  #strokeOf(ring: Ring, now: number): Stroke {
    const { part } = ring;
    const { ms, wring } = part.change ?? CHANGE;
    const done = this.#calm ? 1 : Math.min(1, (now - ring.changedAt) / ms);
    return {
      x: ring.x,
      y: ring.y + MARGIN,
      size: Math.max(1, ring.size),
      colour: ring.colour,
      alpha: ring.alpha * (1 - this.#night * 0.1) * (ring.crowded ? 1.7 : 1),
      spin: ring.spin,
      twist: Math.sin(Math.PI * done) * wring,
      tilt: ring.tilt,
      glow: 0.8 + 0.2 * this.#night,
      part: { at: part.arc?.at ?? 0, half: ring.half ?? WHOLE, soft: ring.soft },
      lines: "all",
    };
  }

  /** Paints only when something moved, so a resting page costs next to nothing. Says if it did. */
  #paint(strokes: readonly { model: RingModel; stroke: Stroke; mixing: number }[]): boolean {
    const round = (value: number) => value.toFixed(3);
    const picture = `${scrollY}|${innerWidth}|${innerHeight}|${strokes
      .map(({ stroke: s, mixing }) =>
        [
          s.x,
          s.y,
          s.size,
          s.alpha,
          s.spin,
          mixing,
          s.part.half,
          s.part.soft,
          ...s.tilt,
          ...s.colour,
        ]
          .map(round)
          .join(),
      )
      .join("|")}`;
    if (picture === this.#drawn) return false;
    this.#drawn = picture;
    this.#canvas.style.transform = `translateY(${scrollY}px)`;
    this.#painter.begin();
    for (const { model, stroke } of strokes) this.#painter.draw(model, stroke);
    return true;
  }
}

/** The centre of a gap and the radius that fills it. */
function placeOf(gap: Element): { x: number; y: number; size: number } {
  const box = gap.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, size: box.width / 2.16 };
}
