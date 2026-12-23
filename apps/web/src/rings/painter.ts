/** Draws rings with WebGL. It knows nothing about signers, screens or time. */
import { LAYERS, POINTS, type Shape, TURN } from "./shapes.ts";

export type Colour = readonly [red: number, green: number, blue: number];

export interface Stroke {
  x: number;
  y: number;
  /** The radius on screen, in pixels. */
  size: number;
  colour: Colour;
  alpha: number;
  /** How far the ring has turned. */
  spin: number;
  /** Turns the inside against the outside, like wringing a cloth. */
  twist: number;
  /** Leans the ring towards the viewer, around each axis. */
  tilt: readonly [number, number];
  /** How much light adds up where lines cross: 0 is ink, 1 is glow. */
  glow: number;
  /** Which part shows: the middle of it, half its width, and how soft its ends are. */
  part: { at: number; half: number; soft: number };
  /** Draw only some of the lines. */
  lines: "all" | "half" | "few";
}

const VERTEX = `#version 300 es
in vec2 direction;
in vec2 from;
in vec2 to;
uniform float mixing, spin, twist, size;
uniform vec2 at, view, tilt;
out vec2 place;
out float depth;
void main() {
  vec2 point = mix(from, to, mixing);
  float turn = spin + twist * (point.x - .62) * 2.4;
  mat2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = vec3(turned * direction * point.x, point.y);
  place = p.xy;
  float cx = cos(tilt.x), sx = sin(tilt.x), cy = cos(tilt.y), sy = sin(tilt.y);
  p = vec3(p.x, cx * p.y - sx * p.z, sx * p.y + cx * p.z);
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  depth = p.z;
  vec2 screen = at + p.xy / (1. - p.z * .28) * size;
  gl_Position = vec4(screen.x / view.x * 2. - 1., 1. - screen.y / view.y * 2., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 place;
in float depth;
uniform vec3 colour, part;
uniform float alpha, glow;
out vec4 result;
void main() {
  float away = abs(mod(atan(place.y, place.x) - part.x + 3.14159265, 6.2831853) - 3.14159265);
  float inside = 1. - smoothstep(part.y - part.z, part.y + part.z, away);
  float a = alpha * mix(.34, 1., smoothstep(-.26, .24, depth)) * inside;
  result = vec4(colour * a, a * (1. - glow * .85));
}`;

const UNIFORMS = [
  "mixing",
  "spin",
  "twist",
  "size",
  "at",
  "view",
  "tilt",
  "colour",
  "part",
  "alpha",
  "glow",
] as const;
type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

/** A ring in the graphics card's memory, which can change from one shape into another. */
export class RingModel {
  /** 0 shows the shape it is leaving, 1 the one it is turning into. */
  mixing = 1;
  readonly buffers: readonly [WebGLBuffer, WebGLBuffer];
  readonly #gl: WebGL2RenderingContext;
  #from: Shape;
  #to: Shape;

  constructor(gl: WebGL2RenderingContext, shape: Shape) {
    this.#gl = gl;
    this.#from = shape;
    this.#to = shape;
    this.buffers = [gl.createBuffer(), gl.createBuffer()];
    this.#upload();
  }

  /** Starts from whatever is drawn right now, so a change can be interrupted by another. */
  turnInto(next: Shape): void {
    const { mixing } = this;
    this.#from =
      mixing < 1 ? this.#from.map((value, i) => value + (this.#to[i]! - value) * mixing) : this.#to;
    this.#to = next;
    this.mixing = 0;
    this.#upload();
  }

  free(): void {
    for (const buffer of this.buffers) this.#gl.deleteBuffer(buffer);
  }

  #upload(): void {
    [this.#from, this.#to].forEach((shape, i) => {
      this.#gl.bindBuffer(this.#gl.ARRAY_BUFFER, this.buffers[i]!);
      this.#gl.bufferData(this.#gl.ARRAY_BUFFER, shape, this.#gl.DYNAMIC_DRAW);
    });
  }
}

export class Painter {
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #uniforms: Uniforms;
  readonly #inputs: Record<"direction" | "from" | "to", number>;
  readonly #directions: WebGLBuffer;
  readonly #lines: Record<Stroke["lines"], { buffer: WebGLBuffer; count: number }>;
  #width = 0;
  #height = 0;

  /** Throws if this browser can't draw with WebGL 2. The screens work without rings. */
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
    if (!gl) throw new Error("WebGL 2 isn't available.");
    this.#canvas = canvas;
    this.#gl = gl;
    const program = build(gl);
    gl.useProgram(program);
    this.#uniforms = Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
    ) as Uniforms;
    this.#inputs = {
      direction: gl.getAttribLocation(program, "direction"),
      from: gl.getAttribLocation(program, "from"),
      to: gl.getAttribLocation(program, "to"),
    };
    const { directions, all, half, few } = layOut();
    this.#directions = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#directions);
    gl.bufferData(gl.ARRAY_BUFFER, directions, gl.STATIC_DRAW);
    const store = (index: number[]) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
      return { buffer, count: index.length };
    };
    this.#lines = { all: store(all), half: store(half), few: store(few) };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  model(shape: Shape): RingModel {
    return new RingModel(this.#gl, shape);
  }

  /** Clears the canvas, and matches it to its size on screen. */
  begin(): void {
    const sharpness = Math.min(devicePixelRatio || 1, 2);
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    const width = Math.round(this.#width * sharpness);
    const height = Math.round(this.#height * sharpness);
    if (this.#canvas.width !== width) this.#canvas.width = width;
    if (this.#canvas.height !== height) this.#canvas.height = height;
    this.#gl.viewport(0, 0, width, height);
    this.#gl.clearColor(0, 0, 0, 0);
    this.#gl.clear(this.#gl.COLOR_BUFFER_BIT);
  }

  draw(ring: RingModel, stroke: Stroke): void {
    const { x, y, size, alpha, tilt, colour, part } = stroke;
    if (alpha < 0.004 || y + size < -20 || y - size > this.#height + 20) return;
    const gl = this.#gl;
    const u = this.#uniforms;
    this.#input(this.#inputs.direction, this.#directions);
    this.#input(this.#inputs.from, ring.buffers[0]);
    this.#input(this.#inputs.to, ring.buffers[1]);
    gl.uniform1f(u.mixing, ring.mixing);
    gl.uniform1f(u.spin, stroke.spin);
    gl.uniform1f(u.twist, stroke.twist);
    gl.uniform1f(u.size, size);
    gl.uniform2f(u.at, x, y);
    gl.uniform2f(u.view, this.#width, this.#height);
    gl.uniform2f(u.tilt, ...tilt);
    gl.uniform3f(u.colour, ...colour);
    gl.uniform3f(u.part, part.at, part.half, part.soft);
    gl.uniform1f(u.alpha, alpha);
    gl.uniform1f(u.glow, stroke.glow);
    const lines = this.#lines[stroke.lines];
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, lines.buffer);
    gl.drawElements(gl.LINES, lines.count, gl.UNSIGNED_INT, 0);
  }

  #input(location: number, buffer: WebGLBuffer): void {
    const gl = this.#gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  }
}

/** Which way each point lies, and which points are joined. The same for every ring. */
function layOut() {
  const directions = new Float32Array(POINTS * 2);
  const all: number[] = [];
  const half: number[] = [];
  const few: number[] = [];
  let at = 0;
  LAYERS.forEach((layer, index) => {
    for (let line = 0; line < layer.lines; line += 1) {
      const first = at;
      for (let point = 0; point < layer.points; point += 1, at += 1) {
        const angle = (point / layer.points) * TURN;
        directions[at * 2] = Math.cos(angle);
        directions[at * 2 + 1] = Math.sin(angle);
        const next = point === layer.points - 1 ? first : at + 1;
        all.push(at, next);
        if (line % 2 === 0) half.push(at, next);
        if (line % 4 === 0 && index < 2) few.push(at, next);
      }
    }
  });
  return { directions, all, half, few };
}

function build(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("WebGL gave no shader.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "A shader didn't compile.");
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "The shaders didn't link.");
  }
  return program;
}
