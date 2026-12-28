// A program runs beside the app that shows it, and an engine alone would let it run or grow for ever. The compiler
// puts `tick` into every loop and function, and whatever can make much from little pays with `charge`.

/** The program took more than its share. It cannot go on by catching this, because each later step throws again. */
export class Exhausted extends Error {}

export interface Allowance {
  /** Turns of loops and calls of functions. */
  steps: number;
  /** Entries and characters. */
  room: number;
  milliseconds: number;
}

/** The most characters of one text. */
export const longest = 200_000;
const perLook = 256;
const { now } = Date;
const { keys } = Object;

let turn = 0;
let steps = Number.POSITIVE_INFINITY;
let room = Number.POSITIVE_INFINITY;
let deadline = Number.POSITIVE_INFINITY;

/** Give the program its share for one event. */
export function allow(allowance: Allowance) {
  turn = 0;
  steps = allowance.steps;
  room = allowance.room;
  deadline = now() + allowance.milliseconds;
}

/** The runtime's own work after the program ran. */
export const unlimited: Allowance = {
  steps: Number.POSITIVE_INFINITY,
  room: Number.POSITIVE_INFINITY,
  milliseconds: Number.POSITIVE_INFINITY,
};

export const isExhausted = () => steps < 0 || room < 0;

function look() {
  turn = perLook;
  steps -= perLook;
  if (steps < 0 || now() > deadline) {
    turn = 0;
    steps = -1;
    throw new Exhausted("This takes too long.");
  }
}

export function tick() {
  if (--turn < 0) look();
}

export function charge(amount: number) {
  room -= amount;
  // An amount that is not a number must not pass.
  if (room >= 0) return;
  room = -1;
  throw new Exhausted("This takes too much memory.");
}

/** `left + right`, which could otherwise double a text until it fills the memory. */
export function add(left: unknown, right: unknown): unknown {
  // biome-ignore lint/suspicious/noExplicitAny: the program's own values keep the meaning of its operator.
  const result = (left as any) + (right as any);
  if (typeof result === "string" && result.length > 1_000) {
    if (result.length > longest) charge(Number.POSITIVE_INFINITY);
    charge(result.length / 64);
  }
  return result;
}

/** An object about to be spread into another one. */
export function spread<Value>(value: Value): Value {
  if (value) charge(keys(value).length);
  return value;
}

/** Pay for writing a value down, however often it holds the same part. */
export function weigh(value: unknown, depth = 0) {
  if (depth > 100) throw new TypeError("This value is nested too deeply.");
  if (typeof value === "string") charge(value.length + 1);
  else {
    charge(1);
    if (typeof value === "object" && value)
      for (const entry of Array.isArray(value) ? value : Object.entries(value)) weigh(entry, depth + 1);
  }
}

const mostWork = 200_000_000;

/**
 * The longest text that a pattern may read. An engine tries every way to share a text among the repeated parts of a
 * pattern, so the work grows with a power of the length, and doubles with each character where repeats are nested.
 */
export function reach(source: string): number {
  /** What one part can match: how many of its repeats have no end, and in how many ways the rest can go. */
  interface Part {
    repeats: number;
    ways: number;
  }
  const groups: (Part & { choices: number })[] = [{ repeats: 0, ways: 1, choices: 1 }];
  let last: Part = { repeats: 0, ways: 1 };
  let isNested = false;
  for (let at = 0; at < source.length; at++) {
    const next = source[at] ?? "";
    const group = groups.at(-1);
    if (!group) break;
    const quantifier = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(source.slice(at, at + 24))?.[0];
    if (quantifier) {
      const [, low = "0", isRange, high = ""] = /^\{(\d+)(,?)(\d*)/.exec(quantifier) ?? [];
      const most =
        quantifier[0] === "?" ? 1 : isRange || low === "0" ? Number(high || Infinity) : Number(low);
      const least = quantifier[0] === "+" ? 1 : quantifier[0] === "{" && !isRange ? most : Number(low);
      const isVaried = last.repeats > 0 || last.ways > 1;
      // A repeated choice can be ambiguous, like a repeat inside a repeat.
      if (most > 16 && isVaried) isNested = true;
      else if (most > 16 && most !== least) group.repeats++;
      else if (most > 1 || most !== least) {
        group.repeats += last.repeats * (most - 1);
        group.ways *= last.ways ** (most - 1) * (most - least + 1);
      }
      at += quantifier.length - 1;
    } else if (next === "\\") {
      if (/[1-9k]/.test(source[++at] ?? "")) isNested = true;
      last = { repeats: 0, ways: 1 };
    } else if (next === "[") {
      while (++at < source.length && source[at] !== "]") if (source[at] === "\\") at++;
      last = { repeats: 0, ways: 1 };
    } else if (next === "(") groups.push({ repeats: 0, ways: 1, choices: 1 });
    else if (next === ")" && groups.length > 1) {
      groups.pop();
      last = { repeats: group.repeats, ways: group.ways * group.choices };
      const outer = groups.at(-1);
      if (outer) {
        outer.repeats += last.repeats;
        outer.ways *= last.ways;
      }
    } else if (next === "|") group.choices++;
    else last = { repeats: 0, ways: 1 };
  }
  const { repeats = 0, ways = 1, choices = 1 } = groups[0] ?? {};
  const work = mostWork / (ways * choices);
  if (work < 1) return 0;
  if (isNested) return Math.floor(Math.log2(work));
  let orders = 1;
  for (let order = 2; order <= repeats + 1; order++) orders *= order;
  return Math.min(longest, Math.floor((work * orders) ** (1 / (repeats + 1))));
}
