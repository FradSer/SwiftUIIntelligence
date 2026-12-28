import { type Acts, body, type Page } from "./components.ts";
import { Element } from "./elements.ts";
import { event } from "./events.ts";
import { keep, missing, outdented, shown, wellFormed } from "./format.ts";
import { library } from "./library.ts";
import { add, allow, charge, isExhausted, longest, spread, tick, unlimited } from "./limits.ts";
import { borrow } from "./locale.ts";
import type { Body, Node } from "./nodes.ts";
import { close, pattern } from "./sandbox.ts";
import { type Tone, tones } from "./sound.ts";
import * as state from "./state.ts";
import { lines, queries, readable } from "./text.ts";
import { dropTimers, restTimers, runDue, timers, timing, untilNext } from "./timers.ts";
import { record } from "./values.ts";

// Runs the program of one answer, on a server as well as beside the screen. The host starts it, passes on what a
// person does, and asks for the changes. Those are plain data, and nothing else leaves.

/** What an answer can take for one event, on a phone and on a server. */
const shares = {
  start: { steps: 2_000_000, room: 8_000_000, milliseconds: 1_500 },
  event: { steps: 2_000_000, room: 8_000_000, milliseconds: 1_000 },
  timer: { steps: 500_000, room: 2_000_000, milliseconds: 250 },
};
const mostParts = 3_000;
/** Parts inside one another. A client lays all of them out again and again. */
const mostLevels = 24;
const mostState = 32_000;
const mostRounds = 25;

type Program = (helpers: object) => unknown;

let program: Program | undefined;
let nodes = new Map<string, Node>();
/** The same parts as JSON, which is how they leave. */
let texts = new Map<string, string>();
let acts = new Map<string, Acts>();
let root: Body = [];
let drawn = new Map<string, string>();
let drawnRoot = "";
let isWaiting = false;
/** Whether a person did something since the values were kept. */
let isChanged = false;
let hasFailed = false;
/** Puts everything back as it was before the last event, until the program has shown what came of it. */
let undo: (() => void) | undefined;
let draft: string | undefined;
let sounds: Tone[] = [];
/** Whether the program answers something that a person just did, and whether anyone ever did something. */
let isActing = false;
let isUsed = false;
let isDrawing = false;
const failures: string[] = [];

const { stringify, parse } = JSON;
const { random } = Math;

function note(error: unknown) {
  if (failures.length >= 20) return;
  try {
    failures.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  } catch {
    // A program can throw something that has no words, or that takes for ever to find them.
    failures.push("Error");
  }
}

/** Let the program go on without the part that failed, unless it took more than its share. */
function report(error: unknown) {
  note(error);
  if (isExhausted()) throw error;
}

// The same picture of an answer everywhere needs the same chance. Only what a person starts is left to it.
let seed = 0;
function chance() {
  if (!isDrawing) return random();
  seed = (seed + 0x6d2b79f5) | 0;
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
}

/** A copy of `source` with another value at a place inside it. */
function placed(source: unknown, [key, ...rest]: PropertyKey[], value: unknown): unknown {
  if (key === undefined) return value;
  const from = (typeof source === "object" && source ? source : {}) as Record<PropertyKey, unknown>;
  const copy = Array.isArray(from) ? [...from] : { ...spread(from) };
  (copy as Record<PropertyKey, unknown>)[key] = placed(from[key], rest, value);
  return copy;
}

/** The way to an object inside a value. */
function wayTo(target: object, value: unknown, depth = 0): PropertyKey[] | undefined {
  if (value === target) return [];
  if (typeof value !== "object" || !value || depth > 8) return;
  charge(1);
  for (const [key, entry] of Object.entries(value)) {
    const way = wayTo(target, entry, depth + 1);
    if (way) return [Array.isArray(value) ? Number(key) : key, ...way];
  }
  return undefined;
}

/** What the compiler puts into a program. The names are short because every answer carries them. */
const helpers = {
  /** An element. */
  h: (type: unknown, props?: Record<string, unknown> | 0, ...children: unknown[]) =>
    new Element(
      typeof type === "function" ? (type as Element["type"]) : String(type ?? ""),
      props || {},
      children,
    ),
  /** A turn of a loop or a call of a function. */
  t: tick,
  /** `left + right` */
  a: add,
  /** `target[key] += value` */
  u(target: Record<PropertyKey, unknown>, key: PropertyKey, value: unknown) {
    target[key] = add(target[key], value);
    return target[key];
  },
  /** An object to spread into another one. */
  e: spread,
  /** Pay for a list or object with many parts. */
  c: charge,
  /** A value or a statement that may fail alone. What it was meant to set is missing then. */
  s<Value>(read: () => Value, miss?: (value: unknown) => void): Value {
    try {
      return read();
    } catch (error) {
      report(error);
      miss?.(missing);
      return missing as Value;
    }
  },
  /** What a script declares in words that nobody can read. */
  m: missing,
  /** A value that may be missing, where the program would take anything for a yes or a no. */
  k(value: unknown) {
    if (value === missing) throw new TypeError("A value is missing.");
    return value;
  },
  /** A value among words, or the function that works it out. */
  x(given: unknown) {
    const value = typeof given === "function" ? helpers.s(given as () => unknown) : given;
    if (typeof value === "string") return outdented(wellFormed(value));
    const isPlain =
      typeof value === "number" ||
      (Array.isArray(value) && !value.some((entry) => typeof entry === "object"));
    return isPlain ? shown(value) : value;
  },
  /** A text from parts. */
  j(...parts: unknown[]) {
    let text = "";
    for (const part of parts)
      text += typeof part === "number" ? String(Number(part.toPrecision(15))) : String(part);
    if (text.length > longest) charge(Number.POSITIVE_INFINITY);
    charge(text.length / 16);
    return text;
  },
  /** `Array(n)` */
  n(...given: unknown[]) {
    const [count] = given;
    if (given.length !== 1 || typeof count !== "number") return given;
    charge(count);
    return new Array(count);
  },
  /** A parameter that a handler reads like the event of a browser. */
  v: event,
  /** A pattern that the program wrote. */
  g: pattern,
  /** The result of a handler that was written as a call, as in `onClick={add(1)}`. */
  r: (value: unknown, ...given: unknown[]) => (typeof value === "function" ? value(...given) : value),
  /** What sets one part of an object, when that object stands somewhere in a state of the program. */
  p(sets: unknown[], target: unknown, key: PropertyKey) {
    if (typeof target !== "object" || !target) return undefined;
    for (const set of sets) {
      if (typeof set !== "function") continue;
      const way = wayTo(target, state.held(set));
      if (way)
        return (value: unknown) =>
          set((before: unknown) => placed(before, [...(wayTo(target, before) ?? way), key], value));
    }
    return undefined;
  },
  /** A number that the reply gives with many decimals. */
  d: keep,
  /** Constants of a script. */
  o: state.constant,
  /** What ran before this may have changed constants. */
  w: state.loosen,
  /** What a statement works with and what it made, where a constant can keep something to itself. */
  q: state.watch,
  y: state.share,
  /** What the next statement of a script can run. */
  i: state.expect,
  /** A function of a script that can leave something behind. */
  f: state.ran,
};

/** JSON holds no endless number, and a client could not draw one. */
function finite(_: string, value: unknown) {
  if (typeof value === "number" && !Number.isFinite(value)) throw new RangeError("A number has no end.");
  return value;
}

const page: Page = {
  add(id, node, own) {
    if (nodes.size >= mostParts || nodes.has(id)) charge(nodes.has(id) ? 1 : Number.POSITIVE_INFINITY);
    let name = id;
    while (nodes.has(name)) name += "'";
    const text = stringify(node);
    if (text.includes("null")) stringify(node, finite);
    charge(text.length);
    nodes.set(name, node);
    texts.set(name, text);
    if (own) acts.set(name, own);
    return [name];
  },
  open({ type, props, children }, path) {
    if (typeof type !== "function") return undefined;
    if (path.split("/").length > 40) charge(Number.POSITIVE_INFINITY);
    const given = children.length
      ? { ...props, children: children.length > 1 ? children : children[0] }
      : props;
    return state.within(`${path}/`, () => helpers.s(() => type(given)));
  },
  fail: report,
};

function checkLevels(ids: Body, level = 1) {
  if (level > mostLevels) charge(Number.POSITIVE_INFINITY);
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node) continue;
    if ("body" in node) checkLevels(node.body, level + 1);
    if ("opener" in node) checkLevels(node.opener, level + 1);
    if ("pages" in node) for (const inner of node.pages) checkLevels(inner, level + 1);
  }
}

/** Run the program until its state rests. */
function draw() {
  const before = { nodes, texts, acts, root };
  isDrawing = true;
  try {
    for (let round = 0; round < mostRounds; round++) {
      nodes = new Map();
      texts = new Map();
      acts = new Map();
      seed = 0;
      state.changed();
      state.beginDrawing();
      const content = state.within("", () => program?.(helpers));
      root = body(content, "", page);
      checkLevels(root);
      // A drawing without the values that a person left does not count, because nobody ever sees it.
      if (state.endDrawing(report)) allow(shares.start);
      if (!state.changed()) return;
    }
  } catch (error) {
    ({ nodes, texts, acts, root } = before);
    throw error;
  } finally {
    isDrawing = false;
  }
}

/** Take back whatever the last event changed, because it took more than its share. */
function takeBack() {
  // Nothing is left of that share, not even for this.
  allow(unlimited);
  undo?.();
  undo = undefined;
  dropTimers();
  draft = undefined;
  sounds = [];
}

/** Do something for the program within one share. As in a browser, a failure keeps what was done before it. */
function attempt(share: (typeof shares)[keyof typeof shares], work: () => void) {
  undo ??= record(state.instances, timers);
  allow(share);
  try {
    work();
  } catch (error) {
    note(error);
  }
  if (!isExhausted()) return;
  takeBack();
  // The program may also have changed a constant in place.
  isWaiting = true;
}

/** What a person changed, as JSON, unless it is too much to keep. */
function saved(): string | undefined {
  allow(shares.event);
  try {
    const text = state.saved();
    return text.length > mostState ? undefined : text;
  } catch (error) {
    note(error);
    return undefined;
  } finally {
    allow(unlimited);
  }
}

/** Run something for the host. What a program left for later, such as the rest of an async function, follows it. */
const hosted =
  <Given extends unknown[], Result>(run: (...given: Given) => Result) =>
  (...given: Given): Result => {
    allow(unlimited);
    try {
      return run(...given);
    } finally {
      allow(shares.timer);
    }
  };

/**
 * The engine around a program. A host calls it, and a program never sees it. After each event the host looks for
 * changes, and looks again while the runtime is behind.
 */
export const runtime = {
  /** Start the program of an answer, or a longer version of it. `saved` holds the values that a person left before. */
  open: hosted((next: Program, saved?: string) => {
    program = next;
    state.renew(saved ? (parse(saved) as Record<string, string>) : undefined);
    isWaiting = true;
  }),
  /** Something that a person did with a part. */
  act: hosted((id: string, name: string, value?: string) => {
    const act = acts.get(id)?.[name];
    if (!act) return;
    isActing = true;
    isUsed = true;
    attempt(shares.event, () => act(value === undefined ? undefined : parse(value)));
    isChanged = true;
  }),
  /** Timers whose moment has come. */
  wake: hosted(() =>
    attempt(shares.timer, () => {
      runDue(note);
      if (state.isBehind()) isChanged = true;
    }),
  ),
  /** Whether something changed since the last look. */
  isBehind: () => isWaiting || state.isBehind(),
  /** Everything that is different since the last look, as JSON. */
  look: hosted((): string => {
    let isDrawn = false;
    if (isWaiting || state.changed()) {
      isWaiting = false;
      allow(nodes.size ? shares.event : shares.start);
      try {
        draw();
        isDrawn = true;
      } catch (error) {
        note(error);
        hasFailed = true;
        takeBack();
      }
    }
    undo = undefined;
    restTimers();
    allow(unlimited);
    const parts: string[] = [];
    for (const [id, text] of texts) if (drawn.get(id) !== text) parts.push(`${stringify(id)}:${text}`);
    const gone = [...drawn.keys()].filter((id) => !texts.has(id));
    drawn = texts;
    const order = stringify(root);
    const result = [`"nodes":{${parts.join(",")}}`];
    if (gone.length) result.push(`"gone":${stringify(gone)}`);
    if (order !== drawnRoot) result.push(`"root":${order}`);
    drawnRoot = order;
    // Without a new picture the values are what they were, but an event may have moved the parts of a constant.
    const kept = isDrawn && isChanged ? saved() : undefined;
    // A text of its own, because nobody but this runtime reads it.
    if (kept !== undefined) result.push(`"state":${stringify(kept)}`);
    if (draft !== undefined) result.push(`"draft":${stringify(wellFormed(draft).slice(0, 4_000))}`);
    if (sounds.length) result.push(`"sounds":${stringify(sounds)}`);
    const wait = untilNext();
    if (wait !== undefined) result.push(`"wait":${Math.ceil(wait)}`);
    if (hasFailed) result.push(`"failed":true`);
    isChanged &&= !isDrawn;
    hasFailed = false;
    isActing = false;
    draft = undefined;
    sounds = [];
    return `{${result.join(",")}}`;
  }),
  /** The answer as Markdown. */
  text: hosted(() => wellFormed(readable(root, nodes))),
  /** The answer as lines of a small display, as JSON. */
  lines: hosted(() => stringify(lines(root, nodes))),
  /** Whether the answer is nothing but words. */
  isPlain: () => [...nodes.values()].every(({ kind }) => kind === "text"),
  /** The pictures that the answer wants, as JSON. */
  queries: hosted(() => stringify(queries(nodes))),
  /** What went wrong inside the program, for whoever builds the host. */
  failures: hosted(() => stringify(failures)),
  stop: hosted(() => {
    timers.clear();
    program = undefined;
  }),
};

const hooks = {
  useState: state.useState,
  useReducer: state.useReducer,
  useRef: state.useRef,
  useMemo: state.useMemo,
  useCallback: state.useCallback,
  useEffect: state.useEffect,
  useLayoutEffect: state.useEffect,
  useId: state.useId,
};
const same = <Value>(value: Value) => value;

/** Close the engine and hand over what a host needs. */
export function start() {
  const { write } = globalThis as { write?: (request: string) => string };
  if (typeof Intl === "undefined" && write) borrow(write);
  Math.random = chance;
  // A program can reach these as the argument of its function.
  Object.freeze(helpers);
  close({
    ...hooks,
    ...library,
    ...timing,
    React: { ...hooks, Fragment: "fragment", memo: same, forwardRef: same, createElement: helpers.h },
    Fragment: "fragment",
    memo: same,
    /** Puts a text where the person can edit and send it. */
    send(text: unknown) {
      if (isActing) draft = shown(text);
    },
    /** Plays notes, once a person asked for it. */
    play(notes: unknown, options?: unknown) {
      if (isUsed) sounds.push(...tones(notes, options));
    },
  });
  return runtime;
}
