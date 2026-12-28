import { paint } from "./color.ts";
import { Element, flatten, meaning, plainName } from "./elements.ts";
import { numeric } from "./format.ts";
import { charge } from "./limits.ts";
import { contentText, type Handler, plainText } from "./props.ts";

// A drawing in the SVG that models know, reduced to four shapes with plain numbers. A client only strokes and fills
// them, so it needs no SVG reader, and it can move every number from one drawing to the next.

export type Paint =
  | string
  | {
      /** A line from one point to another, or a circle by its center and radius. */
      gradient: "linear" | "radial";
      at: number[];
      /** Whether the numbers are shares of the shape's own bounds. */
      isRelative: boolean;
      stops: [share: number, color: string][];
    };

export interface Motion {
  /** The shape's numbers, its opacity, or a transform around a center. */
  of: "points" | "opacity" | "rotate" | "translate" | "scale";
  frames: number[][];
  seconds: number;
  delay: number;
  /** 0 goes on for ever. */
  times: number;
}

export interface Clip {
  shape: "path" | "rect" | "oval";
  points: number[];
  matrix?: number[];
}

export interface Shadow {
  dx: number;
  dy: number;
  blur: number;
  color: string;
}

export interface Shape {
  id: string;
  shape: "path" | "rect" | "oval" | "text";
  /**
   * path: codes with their coordinates, 0 for a move, 1 a line, 2 a quadratic curve, 3 a cubic curve and 4 the end;
   * rect: x, y, width, height, radius; oval: center and two radii; text: x, y of its baseline and its size.
   */
  points: number[];
  text?: string;
  anchor?: "middle" | "end";
  isBold?: boolean;
  fill?: Paint;
  line?: Paint;
  width?: number;
  dash?: number[];
  isRound?: boolean;
  opacity?: number;
  /** An affine transform: a, b, c, d, x, y. */
  matrix?: number[];
  clip?: Clip;
  shadow?: Shadow;
  motion?: Motion[];
  canTap?: boolean;
}

const mostShapes = 1_500;
const drawn = new Set("path line polyline polygon rect circle ellipse text g svg use".split(" "));
/** What a group hands down to its shapes. */
const inherited = new Set(
  (
    "fill stroke strokewidth strokedasharray strokelinecap strokelinejoin fontsize fontweight textanchor " +
    "dominantbaseline fillopacity strokeopacity markerend markerstart"
  ).split(" "),
);
type Attributes = Record<string, unknown>;

const number = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const numbers = (value: unknown): number[] =>
  Array.isArray(value) ? value.flat(2).map(numeric) : (plainText(value).match(number) ?? []).map(Number);

const two = (value: number) => Math.round(value * 1_000) / 1_000;

/** The attributes of a tag, with those of its style and in one spelling. */
function attributes({ props }: Element): Attributes {
  const all: Attributes = {};
  const { style } = props;
  for (const source of [typeof style === "object" ? style : undefined, props])
    for (const [name, value] of Object.entries(source ?? {}))
      if (value !== undefined && value !== null) all[plainName(name)] = value;
  return all;
}

/** Curves for an elliptical arc, each a quarter of the ellipse at most. */
function arc(from: number[], given: number[]): number[] {
  let [rx = 0, ry = 0, turn = 0, isLarge = 0, isClockwise = 0, x = 0, y = 0] = given;
  const [x0 = 0, y0 = 0] = from;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry || (x === x0 && y === y0)) return [1, x, y];
  const [sine, cosine] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)];
  const [dx, dy] = [(x0 - x) / 2, (y0 - y) / 2];
  const [px, py] = [cosine * dx + sine * dy, cosine * dy - sine * dx];
  // Radii that cannot span the distance grow until they do.
  const grow = Math.sqrt(Math.max(1, (px / rx) ** 2 + (py / ry) ** 2));
  rx *= grow;
  ry *= grow;
  const share = (rx * py) ** 2 + (ry * px) ** 2;
  const sign = !!isLarge === !!isClockwise ? -1 : 1;
  const scale = sign * Math.sqrt(Math.max(0, (rx * ry) ** 2 - share) / share);
  const [cx, cy] = [(scale * rx * py) / ry, (-scale * ry * px) / rx];
  const [centerX, centerY] = [cosine * cx - sine * cy + (x0 + x) / 2, sine * cx + cosine * cy + (y0 + y) / 2];
  const start = Math.atan2((py - cy) / ry, (px - cx) / rx);
  let sweep = Math.atan2((-py - cy) / ry, (-px - cx) / rx) - start;
  if (isClockwise && sweep < 0) sweep += 2 * Math.PI;
  if (!isClockwise && sweep > 0) sweep -= 2 * Math.PI;
  const parts = Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9) || 1;
  const step = sweep / parts;
  const reach = (4 / 3) * Math.tan(step / 4);
  const at = (a: number, b: number) => [
    centerX + cosine * rx * a - sine * ry * b,
    centerY + sine * rx * a + cosine * ry * b,
  ];
  const result: number[] = [];
  for (let part = 0; part < parts; part++) {
    const [first, last] = [start + part * step, start + (part + 1) * step];
    const [c1, s1, c2, s2] = [Math.cos(first), Math.sin(first), Math.cos(last), Math.sin(last)];
    result.push(
      3,
      ...at(c1 - reach * s1, s1 + reach * c1),
      ...at(c2 + reach * s2, s2 - reach * c2),
      ...at(c2, s2),
    );
  }
  return result;
}

const takes: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 };

/** The path in absolute moves, lines and curves. An unreadable end leaves out the rest, as browsers do. */
export function pathPoints(source: string): number[] {
  charge(source.length);
  const result: number[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** The last control point, which a smooth curve mirrors. */
  let control: [kind: number, x: number, y: number] | undefined;
  for (const [, letter = "", body = ""] of source.matchAll(/([a-z])([^a-df-z]*)/gi)) {
    const command = letter.toLowerCase();
    const isRelative = letter === command;
    if (command === "z") {
      result.push(4);
      [x, y] = [startX, startY];
      control = undefined;
      continue;
    }
    const count = takes[command];
    if (!count) return result;
    // The two flags of an arc need no space around them.
    const values =
      command === "a"
        ? [
            ...body.matchAll(
              /\s*,?\s*([-+.\d][^\s,]*)[\s,]+([-+.\d][^\s,]*)[\s,]+([-+.\d][^\s,]*)[\s,]+([01])[\s,]*([01])[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/gi,
            ),
          ].flatMap((found) => found.slice(1).map(Number))
        : numbers(body);
    for (let at = 0; at + count <= values.length; at += count) {
      const part = values.slice(at, at + count);
      const [ox, oy] = isRelative ? [x, y] : [0, 0];
      if (command === "a") {
        const [endX, endY] = [ox + (part[5] ?? 0), oy + (part[6] ?? 0)];
        result.push(...arc([x, y], [...part.slice(0, 5), endX, endY]));
        [x, y] = [endX, endY];
        control = undefined;
        continue;
      }
      if (command === "h") part.push(isRelative ? 0 : y);
      if (command === "v") part.unshift(isRelative ? 0 : x);
      const points = part.map((value, index) => value + (index % 2 ? oy : ox));
      const kind =
        command === "c" || command === "s"
          ? 3
          : command === "q" || command === "t"
            ? 2
            : command === "m" && !at
              ? 0
              : 1;
      if (command === "s" || command === "t")
        points.unshift(...(control?.[0] === kind ? [2 * x - control[1], 2 * y - control[2]] : [x, y]));
      result.push(kind, ...points);
      [x = 0, y = 0] = points.slice(-2);
      control = kind > 1 ? [kind, points.at(-4) ?? 0, points.at(-3) ?? 0] : undefined;
      if (kind === 0) [startX, startY] = [x, y];
    }
  }
  return result;
}

type Matrix = [a: number, b: number, c: number, d: number, x: number, y: number];
const still: Matrix = [1, 0, 0, 1, 0, 0];
const times = ([a, b, c, d, x, y]: Matrix, [e, f, g, h, u, v]: Matrix): Matrix => [
  a * e + c * f,
  b * e + d * f,
  a * g + c * h,
  b * g + d * h,
  a * u + c * v + x,
  b * u + d * v + y,
];

function matrixOf(value: unknown): Matrix {
  let result = still;
  for (const [, name = "", list = ""] of plainText(value).matchAll(/(\w+)\s*\(([^()]*)\)/g)) {
    const [first = 0, second, third] = numbers(list);
    const angle = (first * Math.PI) / 180;
    const [sine, cosine] = [Math.sin(angle), Math.cos(angle)];
    const [x, y] = [second ?? 0, third ?? 0];
    const step: Record<string, Matrix> = {
      translate: [1, 0, 0, 1, first, second ?? 0],
      translatex: [1, 0, 0, 1, first, 0],
      translatey: [1, 0, 0, 1, 0, first],
      scale: [first, 0, 0, second ?? first, 0, 0],
      scalex: [first, 0, 0, 1, 0, 0],
      scaley: [1, 0, 0, first, 0, 0],
      rotate: [cosine, sine, -sine, cosine, x - cosine * x + sine * y, y - sine * x - cosine * y],
      skewx: [1, 0, Math.tan(angle), 1, 0, 0],
      skewy: [1, Math.tan(angle), 0, 1, 0, 0],
    };
    if (name === "matrix") {
      const all = numbers(list);
      if (all.length === 6) result = times(result, all as Matrix);
    } else result = times(result, step[name.toLowerCase()] ?? still);
  }
  return result;
}

/** The numbers of one tag. */
function pointsOf(tag: string, at: Attributes): number[] {
  const value = (name: string, fallback = 0) => {
    const read = numeric(plainText(at[name]).replace(/(?:px|%)$/, ""));
    return Number.isFinite(read) ? read : fallback;
  };
  switch (tag) {
    case "line":
      return [0, value("x1"), value("y1"), 1, value("x2"), value("y2")];
    case "polyline":
    case "polygon": {
      const list = numbers(at.points);
      const points: number[] = [];
      for (let index = 0; index + 1 < list.length; index += 2)
        points.push(index ? 1 : 0, list[index] ?? 0, list[index + 1] ?? 0);
      return tag === "polygon" ? [...points, 4] : points;
    }
    case "path":
      return pathPoints(plainText(at.d));
    case "rect":
      return [value("x"), value("y"), value("width"), value("height"), value("rx", value("ry", value("r")))];
    case "circle":
      return [value("cx"), value("cy"), value("r"), value("r")];
    case "ellipse":
      return [value("cx"), value("cy"), value("rx"), value("ry")];
    default: {
      const size = value("fontsize", 16);
      const base = plainText(at.dominantbaseline ?? at.alignmentbaseline);
      const shift = /middle|central/.test(base) ? 0.35 : /hanging|top|before/.test(base) ? 0.8 : 0;
      const [, move = "0", unit = ""] = /^(-?[\d.]+)(em)?/.exec(plainText(at.dy)) ?? [];
      return [
        value("x") + value("dx"),
        value("y") + (shift + (unit ? Number(move) : 0)) * size + (unit ? 0 : Number(move)),
        size,
      ];
    }
  }
}

const seconds = (value: unknown, fallback: number) => {
  const [, amount = "", unit = ""] = /^\s*(-?[\d.]+)\s*(ms|s|min)?/.exec(plainText(value)) ?? [];
  const scale = unit === "ms" ? 0.001 : unit === "min" ? 60 : 1;
  return amount ? Number(amount) * scale : fallback;
};

function motionOf(element: Element, tag: string, base: Attributes): Motion | undefined {
  const at = attributes(element);
  const name = plainName(plainText(at.attributename));
  const list =
    at.values === undefined ? [at.from ?? base[name], at.to ?? at.by] : plainText(at.values).split(";");
  const count = plainText(at.repeatcount ?? at.repeat);
  const timing = {
    seconds: Math.min(3_600, Math.max(0.05, seconds(at.dur ?? at.duration, 1))),
    delay: Math.min(3_600, Math.max(0, seconds(at.begin ?? at.delay, 0))),
    times:
      /indefinite|infinite/i.test(count) || count === "Infinity"
        ? 0
        : Math.min(1_000, Math.max(1, Number(count) || 1)),
  };
  const frames = list.filter((entry) => entry !== undefined && plainText(entry) !== "");
  if (frames.length < 2 || frames.length > 60) return;
  if (plainName(String(element.type)) === "animatetransform") {
    const of = plainText(at.type) || "rotate";
    if (of !== "rotate" && of !== "translate" && of !== "scale") return;
    return { of, frames: frames.map(numbers), ...timing };
  }
  if (name === "opacity")
    return { of: "opacity", frames: frames.map((entry) => [numeric(plainText(entry))]), ...timing };
  const points = frames.map((entry) => pointsOf(tag, { ...base, [name]: entry }).map(two));
  // Numbers can only move between shapes of one structure.
  const isAlike = points.every((entry) => entry.length === points[0]?.length);
  return isAlike && points.some((entry) => String(entry) !== String(points[0]))
    ? { of: "points", frames: points, ...timing }
    : undefined;
}

export interface Drawing {
  view: number[];
  shapes: Shape[];
  /** What a tap on a shape does, by the shape's identifier. */
  taps: Map<string, Handler>;
  /** The words of the drawing's own title. */
  title: string;
}

/** Read everything inside an `<svg>`. Whatever is not a shape is left out, so nothing in it can load or run. */
export function drawing(svg: Element, open: (element: Element, path: string) => unknown): Drawing {
  const shapes: Shape[] = [];
  const taps = new Map<string, Handler>();
  const gradients = new Map<string, Paint>();
  const clips = new Map<string, Clip>();
  const filters = new Map<string, Shadow>();
  const defs = new Map<string, Element>();
  let title = "";
  const urlRef = (value: unknown) => /url\(\s*["']?#([^)"']+)/.exec(plainText(value))?.[1];
  const paintOf = (value: unknown): Paint | undefined => {
    const reference = urlRef(value);
    return reference ? gradients.get(reference) : paint(value);
  };
  const clipShapeOf = (element: Element): Clip | undefined => {
    for (const { value } of flatten(element.children, "", open)) {
      if (!(value instanceof Element) || typeof value.type !== "string") continue;
      const tag = plainName(value.type);
      if (!drawn.has(tag) || tag === "text" || tag === "line" || tag === "use") continue;
      if (tag === "g" || tag === "svg") {
        const inner = clipShapeOf(value);
        if (inner) return inner;
        continue;
      }
      const own = attributes(value);
      const points = pointsOf(tag, own).map(two);
      if (!points.length || points.some((point) => !Number.isFinite(point))) continue;
      const matrix = own.transform !== undefined ? matrixOf(own.transform) : still;
      return {
        shape: tag === "rect" ? "rect" : tag === "circle" || tag === "ellipse" ? "oval" : "path",
        points,
        ...(matrix !== still && String(matrix) !== String(still) && { matrix: matrix.map(two) }),
      };
    }
    return undefined;
  };
  const shadowOf = (element: Element): Shadow | undefined => {
    for (const { value } of flatten(element.children, "", open)) {
      if (!(value instanceof Element) || plainName(String(value.type)) !== "fedropshadow") continue;
      const at = attributes(value);
      const dx = numeric(at.dx ?? 0) || 0;
      const dy = numeric(at.dy ?? 2) || 0;
      const blur = Math.min(40, Math.max(0, numeric(at.stddeviation ?? 3) || 0));
      const base = paint(at.floodcolor) ?? "#000000";
      const opacity = Math.min(1, Math.max(0, numeric(at.floodopacity ?? 0.35)));
      const color =
        base.startsWith("#") && base.length === 7 && opacity < 1
          ? base +
            Math.round(opacity * 255)
              .toString(16)
              .padStart(2, "0")
          : base;
      return { dx: two(dx), dy: two(dy), blur: two(blur), color };
    }
    return undefined;
  };
  const gradient = (element: Element, kind: "linear" | "radial") => {
    const at = attributes(element);
    const isRelative = plainText(at.gradientunits) !== "userSpaceOnUse";
    const share = (name: string, fallback: number) => {
      const text = plainText(at[name]);
      const value = numeric(text.replace("%", ""));
      return Number.isFinite(value) ? (text.endsWith("%") ? value / 100 : value) : fallback;
    };
    const stops = flatten(element.children, "", open).flatMap(({ value }): [number, string][] => {
      if (!(value instanceof Element) || plainName(String(value.type)) !== "stop") return [];
      const stop = attributes(value);
      const offset = plainText(stop.offset);
      const place = numeric(offset.replace("%", "")) / (offset.endsWith("%") ? 100 : 1);
      const color = paint(stop.stopcolor) ?? "primary";
      const opacity = numeric(stop.stopopacity ?? 1);
      const faded =
        color.startsWith("#") && opacity < 1
          ? color.slice(0, 7) +
            Math.round(opacity * 255)
              .toString(16)
              .padStart(2, "0")
          : color;
      return [[Math.min(1, Math.max(0, place || 0)), opacity ? faded : "clear"]];
    });
    const id = plainText(at.id);
    if (!id || !stops.length) return;
    const places =
      kind === "linear"
        ? [share("x1", 0), share("y1", 0), share("x2", 1), share("y2", 0)]
        : [share("cx", 0.5), share("cy", 0.5), share("r", 0.5)];
    gradients.set(id, { gradient: kind, at: places, isRelative, stops: stops.slice(0, 20) });
  };
  // A shape can use a gradient, clipPath, filter or `<use>` target defined after it.
  const collect = (content: unknown) => {
    for (const { value } of flatten(content, "", open)) {
      if (!(value instanceof Element) || typeof value.type !== "string") continue;
      const tag = plainName(value.type);
      const id = plainText(attributes(value).id);
      if (id && !defs.has(id) && (drawn.has(tag) || tag === "symbol") && tag !== "use") defs.set(id, value);
      if (tag === "lineargradient" || tag === "radialgradient")
        gradient(value, tag === "lineargradient" ? "linear" : "radial");
      else if (tag === "clippath") {
        const clip = id ? clipShapeOf(value) : undefined;
        if (id && clip) clips.set(id, clip);
      } else if (tag === "filter") {
        const shadow = id ? shadowOf(value) : undefined;
        if (id && shadow) filters.set(id, shadow);
      } else if (tag === "defs" || tag === "g" || tag === "symbol") collect(value.children);
    }
  };
  const visit = (
    content: unknown,
    path: string,
    from: Attributes,
    matrix: Matrix,
    opacity: number,
    tap?: Handler,
    motions: Motion[] = [],
    clip?: Clip,
    shadow?: Shadow,
    useDepth = 0,
    activeUses: ReadonlySet<string> = new Set(),
  ) => {
    for (const { value: element, path: id } of flatten(content, path, open)) {
      if (!(element instanceof Element) || typeof element.type !== "string") continue;
      const tag = plainName(element.type);
      if (tag === "title" || tag === "desc") title ||= contentText(element.children).trim();
      if (!drawn.has(tag)) continue;
      const own = attributes(element);
      const at: Attributes = { ...from, ...own };
      const placed = own.transform === undefined ? matrix : times(matrix, matrixOf(own.transform));
      const seen =
        opacity * (own.opacity === undefined ? 1 : Math.min(1, Math.max(0, numeric(own.opacity) || 0)));
      const handler = own.onclick ?? own.onpress ?? own.ontap;
      const act = typeof handler === "function" ? (handler as Handler) : tap;
      const localClip = urlRef(own.clippath) ? clips.get(urlRef(own.clippath) ?? "") : undefined;
      const activeClip = localClip
        ? {
            shape: localClip.shape,
            points: localClip.points,
            matrix: times(placed, (localClip.matrix as Matrix | undefined) ?? still).map(two),
          }
        : clip;
      const activeShadow = (urlRef(own.filter) && filters.get(urlRef(own.filter) ?? "")) || shadow;
      const moving = [
        ...motions,
        ...element.children.flatMap((child) => {
          const isMotion = child instanceof Element && /^animate(?:transform)?$/i.test(String(child.type));
          return isMotion ? (motionOf(child, tag, at) ?? []) : [];
        }),
      ];
      if (tag === "use") {
        if (useDepth >= 8) continue;
        const ref = plainText(own.href ?? own.xlinkhref).replace(/^#/, "");
        if (!ref || activeUses.has(ref)) continue;
        const target = defs.get(ref);
        if (!target) continue;
        const nextUses = new Set(activeUses);
        nextUses.add(ref);
        const shifted = times(placed, [1, 0, 0, 1, numeric(own.x ?? 0) || 0, numeric(own.y ?? 0) || 0]);
        const handed = Object.fromEntries(
          Object.entries(at).filter(([name]) => inherited.has(name) && own[name] !== undefined),
        );
        const targetTag = plainName(String(target.type));
        if (targetTag === "symbol") {
          visit(
            target.children,
            id,
            { ...from, ...handed },
            shifted,
            seen,
            act,
            moving,
            activeClip,
            activeShadow,
            useDepth + 1,
            nextUses,
          );
        } else {
          const clone = new Element(target.type, { ...target.props, ...handed }, target.children);
          visit([clone], id, from, shifted, seen, act, moving, activeClip, activeShadow, useDepth + 1, nextUses);
        }
        continue;
      }
      if (tag === "g" || tag === "svg") {
        const handed = Object.fromEntries(Object.entries(at).filter(([name]) => inherited.has(name)));
        const shifted =
          tag === "svg"
            ? times(placed, [1, 0, 0, 1, numeric(own.x ?? 0) || 0, numeric(own.y ?? 0) || 0])
            : placed;
        visit(
          element.children,
          id,
          handed,
          shifted,
          seen,
          act,
          moving,
          activeClip,
          activeShadow,
          useDepth,
          activeUses,
        );
        continue;
      }
      if (tag === "text") {
        const spans = element.children.filter(
          (child) => child instanceof Element && meaning(String(child.type)) === "tspan",
        );
        if (
          spans.some(
            (span) => span instanceof Element && (span.props.x !== undefined || span.props.dy !== undefined),
          )
        ) {
          // Lines of one text, each with its own place.
          let line = 0;
          for (const [index, span] of spans.entries()) {
            const place = attributes(span as Element);
            const size = numeric(place.fontsize ?? at.fontsize ?? 16) || 16;
            const [, move = "0", unit = ""] = /^(-?[\d.]+)(em)?/.exec(plainText(place.dy)) ?? [];
            line += Number(move) * (unit ? size : 1);
            const y = place.y === undefined ? numeric(at.y ?? 0) + line : numeric(place.y);
            const part = new Element(
              "text",
              { ...at, ...place, dy: undefined, transform: undefined, y },
              (span as Element).children,
            );
            visit(
              [part],
              `${id}.${index}`,
              from,
              placed,
              seen,
              act,
              moving,
              activeClip,
              activeShadow,
              useDepth,
              activeUses,
            );
          }
          continue;
        }
      }
      if (shapes.length >= mostShapes) charge(Number.POSITIVE_INFINITY);
      const points = pointsOf(tag, at).map(two);
      charge(points.length + 8);
      const isText = tag === "text";
      const shape: Shape = {
        id,
        shape: isText
          ? "text"
          : tag === "rect"
            ? "rect"
            : tag === "circle" || tag === "ellipse"
              ? "oval"
              : "path",
        points,
      };
      if (points.some((point) => !Number.isFinite(point)) || !points.length) continue;
      if (isText) {
        shape.text = contentText(element.children).trim();
        if (!shape.text) continue;
        const anchor = plainText(at.textanchor);
        if (anchor === "middle" || anchor === "end") shape.anchor = anchor;
        if (/bold|[6-9]00/.test(plainText(at.fontweight))) shape.isBold = true;
      }
      const fade = (color: Paint | undefined, name: string): Paint | undefined => {
        const share = at[name] === undefined ? 1 : numeric(at[name]);
        if (share <= 0) return "clear";
        return typeof color === "string" && color.startsWith("#") && color.length === 7 && share < 1
          ? color +
              Math.round(share * 255)
                .toString(16)
                .padStart(2, "0")
          : color;
      };
      const fill =
        tag === "line"
          ? undefined
          : at.fill === undefined
            ? "primary"
            : fade(paintOf(at.fill), "fillopacity");
      const line = at.stroke === undefined ? undefined : fade(paintOf(at.stroke), "strokeopacity");
      if (fill && fill !== "clear") shape.fill = fill;
      if (line && line !== "clear") {
        shape.line = line;
        const width = numeric(plainText(at.strokewidth ?? 1).replace("px", ""));
        shape.width = Number.isFinite(width) ? Math.min(500, Math.max(0, width)) : 1;
        const dash = numbers(at.strokedasharray)
          .filter((part) => part >= 0)
          .slice(0, 12);
        if (dash.some(Boolean)) shape.dash = dash;
        if (plainText(at.strokelinecap) === "round" || plainText(at.strokelinejoin) === "round")
          shape.isRound = true;
      }
      if (!shape.fill && !shape.line && !act) continue;
      // Paint that a system color lends keeps following the appearance, so its opacity goes to the whole shape.
      const share = ["fillopacity", "strokeopacity"]
        .map((name) => numeric(at[name] ?? 1))
        .find((part) => part < 1 && part > 0);
      const isNamed = [shape.fill, shape.line].some(
        (color) => typeof color === "string" && !color.startsWith("#"),
      );
      const total = seen * (isNamed && share ? share : 1);
      if (total < 1) shape.opacity = two(total);
      if (placed !== still && String(placed) !== String(still)) shape.matrix = placed.map(two);
      if (activeClip) shape.clip = activeClip;
      if (activeShadow) shape.shadow = activeShadow;
      if (moving.length) shape.motion = moving.slice(0, 4);
      if (act) {
        shape.canTap = true;
        taps.set(id, act);
      }
      shapes.push(shape);
      for (const [name, isEnd] of [
        ["markerend", true],
        ["markerstart", false],
      ] as const)
        if (at[name] !== undefined && plainText(at[name]) !== "none" && shape.shape === "path") {
          const head = arrow(points, isEnd, (shape.width ?? 1) * 2 + 4);
          if (head)
            shapes.push({
              ...shape,
              id: `${id}.${name}`,
              points: head,
              fill: shape.line,
              line: undefined,
              dash: undefined,
              motion: undefined,
            });
        }
    }
  };
  const own = attributes(svg);
  const handed = Object.fromEntries(Object.entries(own).filter(([name]) => inherited.has(name)));
  collect(svg.children);
  visit(svg.children, "", handed, still, 1);
  const box = numbers(own.viewbox);
  const [width, height] = [numeric(own.width), numeric(own.height)];
  const isSized = Number.isFinite(width) && Number.isFinite(height);
  const view =
    box.length === 4 && (box[2] ?? 0) > 0 && (box[3] ?? 0) > 0
      ? box
      : [0, 0, isSized ? width : 300, isSized ? height : 150];
  return { view, shapes, taps, title };
}

/** The head of an arrow at one end of a path, along its last direction. */
function arrow(points: number[], isEnd: boolean, size: number): number[] | undefined {
  const places: [number, number][] = [];
  const lengths = [2, 2, 4, 6, 0];
  for (let at = 0; at < points.length; ) {
    const count = lengths[points[at] ?? 4] ?? 0;
    for (let step = 1; step < count; step += 2)
      places.push([points[at + step] ?? 0, points[at + step + 1] ?? 0]);
    at += count + 1;
  }
  if (!isEnd) places.reverse();
  const tip = places.at(-1);
  const before = tip && places.findLast(([x, y]) => x !== tip[0] || y !== tip[1]);
  if (!tip || !before) return;
  const angle = Math.atan2(tip[1] - before[1], tip[0] - before[0]);
  const corner = (turn: number) =>
    [tip[0] - size * Math.cos(angle + turn), tip[1] - size * Math.sin(angle + turn)].map(two);
  return [0, ...tip, 1, ...corner(0.45), 1, ...corner(-0.45), 4];
}
