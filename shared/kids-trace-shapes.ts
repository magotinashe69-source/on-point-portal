/**
 * On Point Kids, Trace the letter: the shape of every letter and number a
 * child can trace, and the arithmetic that says whether they followed it.
 *
 * A shape is a few strokes, and a stroke is a list of points: short straight
 * lines, and curves made of many short lines. Each is drawn once on a simple
 * grid below and then stretched to fill the 100 x 100 drawing box, so a
 * small "o" is as big on the screen as a tall "l".
 *
 * The faint guide on the screen is drawn FROM THESE SAME POINTS, and the
 * check measures the child's line against them, so what the child sees and
 * what they are marked against can never disagree.
 *
 * No library: it is a few dozen lines of geometry. Pure: no browser.
 */

export type TracePoint = [number, number];
export type TraceStroke = TracePoint[];
export type TraceShape = TraceStroke[];

/** Lower-case letters (as children first meet them) and the numbers. */
export const TRACE_CHARACTERS = [
  "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m",
  "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
] as const;
export type TraceCharacter = (typeof TRACE_CHARACTERS)[number];

export function isTraceCharacter(value: unknown): value is TraceCharacter {
  return typeof value === "string" && (TRACE_CHARACTERS as readonly string[]).includes(value);
}

export function isNumberCharacter(character: TraceCharacter): boolean {
  return /^[0-9]$/.test(character);
}

// --- Drawing on the grid ---
//
// Letters sit on a school writing grid: tall letters start at 0, small
// letters at 30, the line they sit on is 60, and tails hang down to 85.
// Numbers are full height, 0 to 60. Angles are in degrees, measured the way
// a screen draws: 0 is right, 90 is DOWN, 270 (or -90) is up.

function line(...points: TracePoint[]): TraceStroke {
  return points;
}

/** Part of a circle (or oval), from one angle to another, a point every 6 degrees. */
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): TraceStroke {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 6));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)] as TracePoint;
  });
}

/** Several pieces drawn one after another without lifting the pencil. */
function joined(...pieces: TraceStroke[]): TraceStroke {
  return pieces.flat();
}

const circle = (cx: number, cy: number, r: number, from = -90) => arc(cx, cy, r, r, from, from - 360);
// A short stroke for the dot on i and j, long enough to be traced.
const dot = (x: number, y: number) => line([x, y - 3], [x, y + 3]);

const ON_THE_GRID: Record<TraceCharacter, TraceShape> = {
  a: [arc(15, 45, 15, 15, -30, -390), line([30, 30], [30, 60])],
  b: [line([0, 0], [0, 60]), circle(15, 45, 15, 180)],
  c: [arc(15, 45, 15, 15, -40, -320)],
  d: [circle(15, 45, 15, 0), line([30, 0], [30, 60])],
  e: [joined(line([0, 45], [30, 45]), arc(15, 45, 15, 15, 0, -320))],
  f: [joined(arc(20, 10, 10, 10, -20, -180), line([10, 10], [10, 60])), line([0, 30], [22, 30])],
  g: [circle(15, 45, 15, 0), joined(line([30, 30], [30, 75]), arc(17, 75, 13, 13, 0, 160))],
  h: [line([0, 0], [0, 60]), joined(arc(15, 45, 15, 15, 180, 360), line([30, 45], [30, 60]))],
  i: [line([0, 30], [0, 60]), dot(0, 16)],
  j: [joined(line([15, 30], [15, 75]), arc(5, 75, 10, 10, 0, 160)), dot(15, 16)],
  k: [line([0, 0], [0, 60]), line([25, 30], [0, 47]), line([8, 42], [27, 60])],
  l: [line([0, 0], [0, 60])],
  m: [
    line([0, 30], [0, 60]),
    joined(arc(10, 40, 10, 10, 180, 360), line([20, 40], [20, 60])),
    joined(arc(30, 40, 10, 10, 180, 360), line([40, 40], [40, 60])),
  ],
  n: [line([0, 30], [0, 60]), joined(arc(15, 45, 15, 15, 180, 360), line([30, 45], [30, 60]))],
  o: [circle(15, 45, 15)],
  p: [line([0, 30], [0, 85]), circle(15, 45, 15, 180)],
  q: [circle(15, 45, 15, 0), line([30, 30], [30, 85])],
  r: [line([0, 30], [0, 60]), arc(15, 45, 15, 15, 180, 300)],
  s: [joined(arc(11, 37.5, 11, 7.5, -30, -270), arc(11, 52.5, 11, 7.5, -90, 150))],
  t: [line([10, 10], [10, 60]), line([0, 30], [22, 30])],
  u: [joined(line([0, 30], [0, 45]), arc(15, 45, 15, 15, 180, 0)), line([30, 30], [30, 60])],
  v: [line([0, 30], [15, 60], [30, 30])],
  w: [line([0, 30], [10, 60], [20, 38], [30, 60], [40, 30])],
  x: [line([0, 30], [30, 60]), line([30, 30], [0, 60])],
  y: [line([0, 30], [15, 60]), line([30, 30], [10, 85])],
  z: [line([0, 30], [30, 30], [0, 60], [30, 60])],

  "0": [arc(17, 30, 17, 30, -90, -450)],
  "1": [line([5, 12], [17, 0], [17, 60])],
  "2": [joined(arc(17, 17, 17, 17, 200, 400), line([0, 60], [35, 60]))],
  "3": [joined(arc(15, 15, 15, 15, 200, 450), arc(15, 45, 15, 15, 270, 520))],
  "4": [line([25, 0], [0, 40], [35, 40]), line([25, 15], [25, 60])],
  "5": [joined(line([30, 0], [5, 0], [3, 25]), arc(15, 42, 17, 17, 225, 520))],
  "6": [joined(arc(35, 43, 35, 35, -105, -180), arc(17, 43, 17, 17, 180, -180))],
  "7": [line([0, 0], [35, 0], [10, 60])],
  "8": [circle(17, 15, 15), circle(17, 45, 15)],
  "9": [circle(17, 17, 17, 0), line([34, 17], [34, 60])],
};

// --- The drawing box ---

/** The shapes are drawn in a 100 x 100 box, filling the middle 80. */
export const TRACE_BOX = 100;
const MARGIN = 10;

/** Stretch a shape evenly (never squashed) to fill the middle of the box. */
function fitToBox(shape: TraceShape): TraceShape {
  const points = shape.flat();
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const room = TRACE_BOX - 2 * MARGIN;
  const scale = room / Math.max(maxX - minX, maxY - minY);
  const offsetX = (TRACE_BOX - (maxX - minX) * scale) / 2;
  const offsetY = (TRACE_BOX - (maxY - minY) * scale) / 2;
  const round = (n: number) => Math.round(n * 10) / 10;
  return shape.map((stroke) => stroke.map(([x, y]) => [round(offsetX + (x - minX) * scale), round(offsetY + (y - minY) * scale)]));
}

const SHAPES = Object.fromEntries(
  TRACE_CHARACTERS.map((c) => [c, fitToBox(ON_THE_GRID[c])]),
) as Record<TraceCharacter, TraceShape>;

/** A character's shape in the 100 x 100 box. The first point of the first stroke is the start dot. */
export function traceShape(character: TraceCharacter): TraceShape {
  return SHAPES[character];
}

// --- Measuring ---

function distance(a: TracePoint, b: TracePoint): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** How far a point is from the nearest part of a straight piece of line. */
function distanceToPiece(p: TracePoint, a: TracePoint, b: TracePoint): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared));
  return distance(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** How far a point is from the nearest part of any stroke. A stroke of one point is a dot. */
export function distanceToStrokes(p: TracePoint, strokes: TraceStroke[]): number {
  let nearest = Infinity;
  for (const stroke of strokes) {
    if (stroke.length === 1) nearest = Math.min(nearest, distance(p, stroke[0]));
    for (let i = 1; i < stroke.length; i++) nearest = Math.min(nearest, distanceToPiece(p, stroke[i - 1], stroke[i]));
  }
  return nearest;
}

export function strokesLength(strokes: TraceStroke[]): number {
  let total = 0;
  for (const stroke of strokes) for (let i = 1; i < stroke.length; i++) total += distance(stroke[i - 1], stroke[i]);
  return total;
}

/** Points every `spacing` units along the strokes, ends included. */
export function pointsAlong(strokes: TraceStroke[], spacing: number): TracePoint[] {
  const out: TracePoint[] = [];
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    out.push(stroke[0]);
    let carried = 0;
    for (let i = 1; i < stroke.length; i++) {
      const [a, b] = [stroke[i - 1], stroke[i]];
      const length = distance(a, b);
      let along = spacing - carried;
      while (along <= length) {
        const t = along / length;
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        along += spacing;
      }
      carried = length - (along - spacing);
    }
    out.push(stroke[stroke.length - 1]);
  }
  return out;
}
