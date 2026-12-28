import { charge, isExhausted } from "./limits.ts";
import { read, rememberMemo, write } from "./saved.ts";
import { alike, areOpaque, Pairs, settle } from "./values.ts";

// The hooks of React, for one answer. A value is found by the place of its component and the name of its variable
// instead of by the order of calls, so it survives while more of the answer arrives and when a conversation reopens.

interface Cell {
  kind: string;
  value: unknown;
  /** What changes the value, or cleans up after an effect. */
  act?: (next?: unknown) => void;
  needs?: readonly unknown[];
  /** Whether the value differs from the one that the program starts with. */
  isTouched?: boolean;
  version?: number;
}

interface Instance {
  id: string;
  cells: Map<string, Cell>;
  /** How often this drawing used each name, because a custom hook can run more than once. */
  uses: Map<string, number>;
  drawing: number;
}

type Reducer = (state: unknown, action: unknown) => unknown;
type Effect = () => unknown;
type Needs = readonly unknown[] | null | undefined;

export const instances = new Map<string, Instance>();
const setters = new WeakMap<object, Cell>();
/** The constants and memos of the last drawing, and those of the one that is under way. */
let constants = new Map<string, unknown>();
let made = new Map<string, unknown>();
/** Those of this drawing that are still what they were. */
const steady = new Set<string>();
let pairs = new Pairs();
/** The numbers of the statements whose functions the present statement of the script can run. */
let expected: readonly number[] = [];
/** Whether another one ran. Nobody knows then who holds which object, so all further constants are new. */
let isLost = false;
/** Whether the present statement of the script started with something that can give away an object of its own. */
let isHiding = false;
let current: Instance | undefined;
let drawing = 0;
let version = 0;
/** The values that a person left, until the program has taken them, and what finds them after its start. */
let left: Record<string, string> | undefined;
let restored: ReturnType<typeof read> | undefined;
let waiting: { cell: Cell; run: Effect }[] = [];
let isChanged = false;

/** Another program for the same answer, usually with more of it. What a person changed stays. */
export function renew(saved?: Record<string, string>) {
  version++;
  if (!saved) return;
  if (instances.size) restoreFrom(saved);
  else left = saved;
}

function register(name: string, value: unknown) {
  made.set(name, value);
  if (constants.has(name) && Object.is(constants.get(name), value)) steady.add(name);
  else steady.delete(name);
}

/** Compare this picture with the last one, unless there was none. A value can stop everyone who looks into it. */
function compare(work: () => void) {
  if (!constants.size || isLost) return;
  try {
    work();
  } catch (error) {
    if (isExhausted()) throw error;
    isLost = true;
  }
}

/**
 * Constants of the script that are complete, before anything else takes hold of them. While they come out the same,
 * they stay the same objects, as if they stood outside of the component. The program can then find one of their parts
 * in a value again, and an effect that follows them rests. Constants that may hold the same objects come together.
 */
export function constant(names: string, value: unknown) {
  const all = names.split(",");
  const now = all.length > 1 ? (value as unknown[]) : [value];
  const before = all.map((name) => constants.get(name));
  let isSame = false;
  compare(() => {
    const isSteady = (name: string) => steady.has(name) || all.includes(name);
    isSame = all.every((name) => constants.has(name)) && alike(before, now, isSteady, pairs);
    if (!isSame) settle(now, pairs);
  });
  const result = isSame ? before : now;
  for (const [index, name] of all.entries()) register(name, result[index]);
  return all.length > 1 ? result : result[0];
}

/** What ran since may have put other objects into the constants so far, and into these variables of the script. */
export const loosen = (...variables: unknown[]) =>
  compare(() => settle([...made.values(), ...variables], pairs, true));

/** Whether a value or a constant can have an object where nobody looks. */
const hides = (value: unknown, names: string[]) =>
  areOpaque([value, ...names.map((name) => made.get(name))], made);

/** What the next statement of the script works with. Some of it can be gone after that. */
export const watch = (value: unknown, ...names: string[]) =>
  compare(() => {
    isHiding = hides(value, names);
  });

/** What the script made just now with these constants. One of them can have a part of it where nobody looks. */
export const share = (value: unknown, ...names: string[]) =>
  compare(() => {
    if (isHiding || hides(value, names)) settle([value], pairs, true);
    isHiding = false;
  });

/** The next statement of the script can run the functions of the statements with these numbers. */
export function expect(...numbers: number[]) {
  expected = numbers;
}

/** A function runs that can leave something behind. It belongs to the statement with this number. */
export function ran(from: number) {
  if (!expected.includes(from)) isLost = true;
}

/** Whether a value changed since the last question. */
export function changed() {
  const result = isChanged;
  isChanged = false;
  return result;
}

/** Whether it did, without taking note of it. */
export const isBehind = () => isChanged;

export function beginDrawing() {
  drawing++;
  waiting = [];
  made = new Map();
  steady.clear();
  pairs = new Pairs();
  expected = [];
  isLost = false;
  isHiding = false;
}

/** Run a component with its own values. */
export function within<Result>(id: string, run: () => Result): Result {
  if (instances.size > 1_000) charge(Number.POSITIVE_INFINITY);
  let instance = instances.get(id);
  if (!instance) {
    instance = { id, cells: new Map(), uses: new Map(), drawing };
    instances.set(id, instance);
  }
  instance.drawing = drawing;
  instance.uses.clear();
  const outer = current;
  current = instance;
  try {
    return run();
  } finally {
    current = outer;
  }
}

function restoreFrom(saved: Record<string, string>) {
  restored = read(saved, (name) => made.get(name) ?? constants.get(name));
}

/**
 * Give the program the values that a person left. It has started without them, so that all others start as they did
 * then, and so that the constants are there that these can hold parts of. Some of those can follow a state, so they
 * may differ after that. Then the values are taken once more. The result tells whether the program has to run again.
 */
function restore(): boolean {
  const saved = left;
  if (!saved) return false;
  if (restored) left = undefined;
  if (restored && [...restored.uses].every((name) => !made.has(name) || steady.has(name))) return false;
  restoreFrom(saved);
  for (const { id, cells } of instances.values())
    for (const [key, cell] of cells) {
      const found = cell.kind === "state" && restored?.find(id + key);
      if (found) Object.assign(cell, found, { isTouched: true });
    }
  // Its effects wait for the values too.
  for (const { cell } of waiting.splice(0)) cell.needs = undefined;
  isChanged = true;
  return true;
}

/**
 * Forget what this drawing left out, then run the effects that it asked for. The result tells whether the program runs
 * again instead, with the values that a person left.
 */
export function endDrawing(report: (error: unknown) => void): boolean {
  constants = made;
  if (restore()) return true;
  const attempt = (run: () => void) => {
    try {
      run();
    } catch (error) {
      report(error);
    }
  };
  for (const [id, instance] of instances) {
    if (instance.drawing === drawing) continue;
    instances.delete(id);
    for (const cell of instance.cells.values()) if (cell.kind === "effect") attempt(() => cell.act?.());
  }
  for (const { cell, run } of waiting.splice(0))
    attempt(() => {
      cell.act?.();
      cell.act = undefined;
      const clean = run();
      if (typeof clean === "function") cell.act = () => void clean();
    });
  return false;
}

function find(kind: string, name: string | undefined, value?: unknown): [Cell, string] {
  if (!current) throw new Error("A hook belongs in a component.");
  const { id, cells, uses } = current;
  const label = name ?? kind;
  const use = uses.get(label) ?? 0;
  uses.set(label, use + 1);
  const key = use ? `${label}~${use}` : label;
  let cell = cells.get(key);
  if (cell?.kind !== kind) {
    cell = { kind, value };
    cells.set(key, cell);
  }
  return [cell, id + key];
}

const same = (left: Needs, right: Needs) =>
  !!left &&
  !!right &&
  left.length === right.length &&
  left.every((entry, index) => Object.is(entry, right[index]));

const started = (initial: unknown) => (typeof initial === "function" ? initial() : initial);

export function useState(initial?: unknown, name?: string): [unknown, (next: unknown) => void] {
  const [cell, id] = find("state", name);
  // An earlier part of the answer may have started with less data.
  if (cell.version !== version && !cell.isTouched) {
    const saved = restored?.find(id);
    cell.value = saved ? saved.value : started(initial);
    cell.isTouched = !!saved;
  }
  cell.version = version;
  if (!cell.act) {
    cell.act = (next) => {
      const value = typeof next === "function" ? next(cell.value) : next;
      // A program can change a list in place and set it again.
      if (Object.is(value, cell.value) && (typeof value !== "object" || !value)) return;
      cell.value = value;
      cell.isTouched = true;
      isChanged = true;
    };
    setters.set(cell.act, cell);
  }
  return [cell.value, cell.act];
}

/** The value that a function of this kind sets. */
export const held = (set: object) => setters.get(set)?.value;

export function useReducer(
  reducer: Reducer,
  first: unknown,
  start?: (first: unknown) => unknown,
  name?: string,
) {
  const [state, set] = useState(() => (start ? start(first) : first), name);
  const latest = useRef(reducer, `${name}*`);
  latest.current = reducer;
  const dispatch = useMemo(
    () => (action: unknown) => set((before: unknown) => (latest.current as Reducer)(before, action)),
    [],
    `${name}*`,
  );
  return [state, dispatch];
}

export function useRef(initial?: unknown, name?: string): { current: unknown } {
  return find("ref", name, { current: initial })[0].value as { current: unknown };
}

export function useMemo<Value>(make: () => Value, needs?: Needs, name?: string): Value {
  const [cell, id] = find("memo", name);
  if (!same(cell.needs, needs) || cell.version !== version) {
    cell.value = make();
    rememberMemo(cell.value);
    cell.needs = needs ?? undefined;
    cell.version = version;
  }
  // No constant has such a name.
  register(`${id}()`, cell.value);
  return cell.value as Value;
}

export const useCallback = <Value>(callback: Value, needs?: Needs, name?: string) =>
  useMemo(() => callback, needs, name);

export function useEffect(run: Effect, needs?: Needs, name?: string) {
  const [cell] = find("effect", name);
  if (same(cell.needs, needs)) return;
  cell.needs = needs ?? undefined;
  waiting.push({ cell, run });
}

export const useId = (name?: string) => `${current?.id}${name}`;

/** The values that a person or the program changed, as JSON for the next time. */
export const saved = () =>
  write(
    [...instances.values()].flatMap(({ id, cells }) =>
      [...cells]
        .filter(([, { kind }]) => kind === "state")
        .map(([key, { value, isTouched }]) => ({ name: id + key, value, isTouched })),
    ),
    constants,
  );
