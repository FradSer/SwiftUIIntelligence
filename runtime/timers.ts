import { charge, isExhausted } from "./limits.ts";

// Timers of a program. The engine has none, so the host asks how long to wait and wakes the program then.

interface Timer {
  at: number;
  every?: number;
  run: (...given: unknown[]) => unknown;
  given: unknown[];
  isFrame?: boolean;
}

const most = 200;
/** One picture of a screen. Nothing shows faster. */
const frame = 16;
const { now } = Date;
const start = now();
export const timers = new Map<number, Timer>();
let last = 0;
/** The timers that ran since the program last showed what it does. */
let ran: number[] = [];

function add(run: unknown, delay: unknown, given: unknown[], isRepeating: boolean, isFrame = false) {
  if (typeof run !== "function") throw new TypeError("A timer needs a function.");
  if (timers.size >= most) charge(Number.POSITIVE_INFINITY);
  const wait = Math.min(2 ** 31, Math.max(isRepeating ? frame : 0, Number(delay) || 0));
  timers.set(++last, {
    at: now() + wait,
    run: run as Timer["run"],
    given,
    ...(isRepeating && { every: wait }),
    ...(isFrame && { isFrame }),
  });
  return last;
}

const clear = (id: unknown) => void timers.delete(id as number);

export const timing = {
  setTimeout: (run: unknown, delay?: unknown, ...given: unknown[]) => add(run, delay, given, false),
  setInterval: (run: unknown, delay?: unknown, ...given: unknown[]) => add(run, delay, given, true),
  clearTimeout: clear,
  clearInterval: clear,
  requestAnimationFrame: (run: unknown) => add(run, frame, [], false, true),
  cancelAnimationFrame: clear,
  performance: { now: () => now() - start },
};

/** Milliseconds until the next timer, or nothing without one. */
export function untilNext() {
  if (!timers.size) return;
  let next = Number.POSITIVE_INFINITY;
  for (const { at } of timers.values()) next = Math.min(next, at);
  return Math.max(0, next - now());
}

/** Run what is due, in the order of time. */
export function runDue(report: (error: unknown) => void) {
  const due = [...timers]
    .filter(([, { at }]) => at <= now())
    .sort(([, left], [, right]) => left.at - right.at);
  for (const [id, timer] of due) {
    if (!timers.has(id)) continue;
    // A repeating timer skips the turns that a sleeping app missed.
    if (timer.every === undefined) timers.delete(id);
    else timer.at = Math.max(timer.at + timer.every, now());
    ran.push(id);
    try {
      timer.run(...(timer.isFrame ? [now() - start] : timer.given));
    } catch (error) {
      report(error);
    }
    if (!isExhausted()) continue;
    // The others did nothing wrong.
    ran = [id];
    return;
  }
}

/** The program showed what its timers did. */
export const restTimers = () => {
  ran = [];
};

/** What they did took too much, and would again. */
export function dropTimers() {
  for (const id of ran) timers.delete(id);
  restTimers();
}
