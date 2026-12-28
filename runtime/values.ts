import { Element } from "./elements.ts";
import { missing } from "./format.ts";
import { charge } from "./limits.ts";
import { builtIn } from "./sandbox.ts";

// A program can change a list or an object in place. The runtime therefore looks inside its values to compare them, to
// put them back and to keep them.

const { defineProperties, getOwnPropertyDescriptors, getOwnPropertyNames, getPrototypeOf, hasOwn } = Object;
const { isExtensible, isFrozen, isSealed, keys } = Object;
const { stringify } = JSON;
// The program finds no `Function`, and neither does this once the engine is closed.
const { prototype: someFunction } = Function;

type Fields = Record<string, unknown>;

/** Whether a value can stand at two places and still be one. */
export const isShared = (value: unknown): value is object =>
  (typeof value === "object" && value !== null) || typeof value === "function";

/** The parts of a list, a set, a map, a date or a plain object in their order, or nothing for any other value. */
export function inside(value: unknown): readonly unknown[] | undefined {
  if (typeof value !== "object" || !value || value === missing) return;
  if (Array.isArray(value)) return value;
  if (value instanceof Set) return [...value];
  if (value instanceof Date) return [value.getTime()];
  const parts: unknown[] = [];
  if (value instanceof Map) {
    for (const [key, entry] of value) parts.push(key, entry);
    return parts;
  }
  const kind = getPrototypeOf(value);
  if (kind && kind !== Object.prototype) return;
  for (const key of keys(value)) parts.push(key, (value as Fields)[key]);
  return parts;
}

const textOf = (code: object): string => someFunction.toString.call(code);

/**
 * What a function uses, as names of the script. The compiler writes them at the end of each function that holds nothing
 * else. Any other one can keep values where nobody finds them.
 */
function usesOf(text: string): string[] | undefined {
  const at = text.lastIndexOf("/*");
  if (at < 0 || !text.endsWith("*/", text.length - 1)) return;
  return text
    .slice(at + 2, -3)
    .split(",")
    .filter(Boolean);
}

/** What an object holds beside its fields, or nothing for a kind that can hide more than anybody can tell. */
function beside(value: object): readonly unknown[] | undefined {
  const kind = getPrototypeOf(value);
  // A class also has what the one before it holds.
  if (typeof value === "function") return typeof kind === "function" && kind !== someFunction ? [kind] : [];
  switch (kind) {
    case null:
    case Object.prototype:
    case Element.prototype:
      return [];
    case Array.prototype:
      return [(value as unknown[]).length];
    case Set.prototype:
    case Map.prototype:
    case Date.prototype:
      return inside(value);
    case RegExp.prototype: {
      const { source, flags, lastIndex } = value as RegExp;
      return [source, flags, lastIndex];
    }
  }
  const { resolvedOptions } = value as Partial<Intl.NumberFormat>;
  return typeof resolvedOptions === "function" ? [stringify(resolvedOptions.call(value))] : undefined;
}

/**
 * The objects of this picture, each with the one of the last picture that takes its place, and the other way round. An
 * object that stands in this picture itself goes with itself.
 */
export class Pairs {
  readonly now = new Map<object, object>();
  readonly before = new Map<object, object>();
}

/** Go through all objects in some values, until one of them meets a condition. That can come to further ones. */
function some(
  values: unknown[],
  condition: (part: object, add: (other: unknown) => void) => boolean,
): boolean {
  const all = new Set<object>();
  const add = (part: unknown) => {
    if (isShared(part) && !builtIn.has(part)) all.add(part);
  };
  values.forEach(add);
  // This also comes to the parts that it adds on its way.
  for (const value of all) {
    charge(1);
    if (condition(value, add)) return true;
    const more = beside(value);
    if (more) {
      for (const key of keys(value)) add((value as Fields)[key]);
      more.forEach(add);
      continue;
    }
    // A program can also read what no list of its fields names, such as the cause of an error.
    add(getPrototypeOf(value));
    const fields = getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
    for (const key of getOwnPropertyNames(fields)) add(fields[key]?.value);
  }
  return false;
}

/** Functions that got here out of sight. One of an earlier picture uses the constants of that one. */
const foreign = new WeakSet<object>();

/** Note that these values and all of their parts stand in this picture themselves. */
export const settle = (values: unknown[], { now }: Pairs, isForeign = false) =>
  void some(values, (part) => {
    if (now.has(part)) return false;
    now.set(part, part);
    if (isForeign && typeof part === "function") foreign.add(part);
    return false;
  });

/**
 * Whether some values can keep an object out of sight, as some functions and an object of a class do. A function also
 * leads to the constants that it uses. Nobody knows what one of those will be that is not complete yet.
 */
export const areOpaque = (values: unknown[], constants: ReadonlyMap<string, unknown>) =>
  some(values, (part, add) => {
    if (typeof part !== "function") return !beside(part);
    const uses = foreign.has(part) ? undefined : usesOf(textOf(part));
    for (const name of uses ?? []) add(constants.get(name));
    return !uses?.every((name) => constants.has(name));
  });

/** How far a value is closed to changes. */
const levelOf = (value: object) => (isExtensible(value) ? 0 : isFrozen(value) ? 3 : isSealed(value) ? 2 : 1);

/** Objects inside one another. A longer chain is not worth the time. */
const deepest = 50;

/**
 * Whether a value of the last picture can take the place of one that the same code made for this picture, without
 * anyone being able to tell. Both hold the same, and what is one object here is one object there, also among all values
 * before these. A function is the same if its code is and if `isSteady` says so of everything that it uses.
 */
export function alike(
  left: unknown,
  right: unknown,
  isSteady: (name: string) => boolean,
  { now, before }: Pairs,
): boolean {
  const met: [ours: object, theirs: object][] = [];
  const does = (ours: object, theirs: object) => {
    if (typeof theirs !== "function" || foreign.has(ours) || foreign.has(theirs)) return false;
    const text = textOf(ours);
    charge(text.length / 16);
    return text === textOf(theirs) && !!usesOf(text)?.every(isSteady);
  };
  const compare = (ours: unknown, theirs: unknown, depth: number): boolean => {
    charge(1);
    if (Object.is(ours, theirs)) return true;
    if (!isShared(ours) || !isShared(theirs) || depth > deepest) return false;
    if (ours === missing || theirs === missing) return false;
    if (before.has(ours) || now.has(theirs)) return before.get(ours) === theirs && now.get(theirs) === ours;
    before.set(ours, theirs);
    now.set(theirs, ours);
    met.push([ours, theirs]);
    if (typeof ours === "function" && !does(ours, theirs)) return false;
    const [names, others] = [keys(ours), keys(theirs)];
    if (getPrototypeOf(ours) !== getPrototypeOf(theirs) || names.length !== others.length) return false;
    if (levelOf(ours) !== levelOf(theirs)) return false;
    for (const [index, name] of names.entries()) {
      if (name !== others[index]) return false;
      if (!compare((ours as Fields)[name], (theirs as Fields)[name], depth + 1)) return false;
    }
    const [mine, yours] = [beside(ours), beside(theirs)];
    return (
      !!mine &&
      mine.length === yours?.length &&
      mine.every((part, index) => compare(part, yours[index], depth + 1))
    );
  };
  let isAlike = false;
  try {
    isAlike = compare(left, right, 0);
    // From now on it stands in this picture itself.
    if (isAlike) for (const [ours] of met) now.set(ours, ours);
  } finally {
    // A comparison that ends early has not seen whether these are alike.
    if (!isAlike)
      for (const [ours, theirs] of met) {
        before.delete(ours);
        now.delete(theirs);
      }
  }
  return isAlike;
}

/** What puts a value back as it is now. `follow` hears of its parts. */
function noted(value: object, follow: (part: unknown) => void): () => void {
  if (Array.isArray(value)) {
    const parts = value.slice();
    parts.forEach(follow);
    return () => {
      if (value.length !== parts.length) value.length = parts.length;
      for (const [index, part] of parts.entries()) if (value[index] !== part) value[index] = part;
    };
  }
  if (value instanceof Map) {
    const parts = [...value];
    for (const part of parts) part.forEach(follow);
    return () => {
      value.clear();
      for (const [key, part] of parts) value.set(key, part);
    };
  }
  if (value instanceof Set) {
    const parts = [...value];
    parts.forEach(follow);
    return () => {
      value.clear();
      for (const part of parts) value.add(part);
    };
  }
  if (value instanceof Date) {
    const time = value.getTime();
    return () => void value.setTime(time);
  }
  // Reading a field could run code of the program.
  const parts = getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
  for (const key of keys(parts)) follow(parts[key]?.value);
  return () => {
    for (const key of keys(value)) if (!hasOwn(parts, key)) delete (value as Record<string, unknown>)[key];
    defineProperties(value, parts);
  };
}

/** Values with more parts than this are not worth the time of every event. */
const mostParts = 100_000;

/** Note everything that these hold. The result puts all of it back, also what was changed in place. */
export function record(...roots: object[]): () => void {
  const seen = new Set<object>(roots);
  const notes: (() => void)[] = [];
  let count = 0;
  const follow = (part: unknown) => {
    count++;
    if (typeof part === "object" && part) seen.add(part);
  };
  const attempt = (work: () => void) => {
    try {
      work();
    } catch {
      // A program can freeze a value, or make one that only looks like a list. Those stay as they are.
    }
  };
  // This also comes to the parts that it adds on its way.
  for (const value of seen) if (count <= mostParts) attempt(() => notes.push(noted(value, follow)));
  return () => notes.forEach(attempt);
}
