import { keep, placesGiven } from "./format.ts";
import { charge, isExhausted } from "./limits.ts";
import { inside, isShared } from "./values.ts";

// The values that a person changed, written down so that a reply opens again as they left it. Each one is a text of
// its own, because a host may put the names of its JSON into another order. JSON has no words for some values. Those
// are an object with one name that starts with `~`. `{"~":["cart",3]}` is a value that stands elsewhere too: part 3 of
// the kept value `cart`. `~plans` in its place is a constant of the program. Whatever was one object before is one
// object again.

/** The name of a kept value or of a constant, then which part of it, which part of that one, and so on. */
type Place = [name: string, ...way: number[]];

export interface Entry {
  name: string;
  value: unknown;
  /** Whether it differs from what the program starts with. */
  isTouched?: boolean;
}

const mark = "~";
const deepest = 50;
const kinds = { Set, Map, Date };
const { entries, fromEntries, getOwnPropertyDescriptor, getPrototypeOf, hasOwn, keys } = Object;
const { parse, stringify } = JSON;

// A memo keeps the same object even after a handler changes it. Reopening the reply makes the original
// object again. Keep its parts in their original order so a moved item still has the right place.
const originals = new WeakMap<object, readonly unknown[]>();
const { getTime } = Date.prototype;
const { forEach: eachKey } = Map.prototype;
const { forEach: eachValue } = Set.prototype;

/** The same order as `inside`, without running any getter while the script is making a memo. */
function memoParts(value: object): unknown[] | undefined {
  const parts: unknown[] = [];
  const kind = getPrototypeOf(value);
  if (kind === Date.prototype) return [getTime.call(value)];
  if (kind === Map.prototype) eachKey.call(value, (item, key) => parts.push(key, item));
  else if (kind === Set.prototype) eachValue.call(value, (item) => parts.push(item));
  else {
    if (kind && kind !== Object.prototype && !Array.isArray(value)) return;
    for (const key of keys(value)) {
      const field = getOwnPropertyDescriptor(value, key);
      if (!field || !hasOwn(field, "value")) return;
      if (Array.isArray(value)) {
        if (String(parts.length) !== key) return;
      } else parts.push(key);
      parts.push(field.value);
    }
    if (Array.isArray(value) && parts.length !== value.length) return;
  }
  return parts;
}

export function rememberMemo(value: unknown, depth = 0) {
  if (typeof value !== "object" || !value || depth > deepest || originals.has(value)) return;
  charge(1);
  let parts: unknown[] | undefined;
  try {
    parts = memoParts(value);
  } catch (error) {
    // A value can have the prototype of a map without being a map.
    if (isExhausted()) throw error;
    return;
  }
  if (!parts) return;
  charge(parts.length);
  originals.set(value, parts);
  for (const part of parts) rememberMemo(part, depth + 1);
}

function differs(value: object) {
  const before = originals.get(value);
  const now = before && memoParts(value);
  return !before || before.length !== now?.length || before.some((part, i) => !Object.is(part, now[i]));
}

/** Whether some object inside a value meets a condition. */
function holds(value: unknown, condition: (part: object) => boolean, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || !value || seen.has(value)) return false;
  charge(1);
  seen.add(value);
  return condition(value) || !!inside(value)?.some((part) => holds(part, condition, seen));
}

/** Write down what changed. A value that no text brings back, such as a function, starts anew. */
export function write(all: Entry[], constants: ReadonlyMap<string, unknown>): string {
  const places = new Map<unknown, Place>();
  const changedMemos = new Set<object>();
  const place = (value: unknown, at: Place, memo: boolean) => {
    if (!isShared(value) || places.has(value) || changedMemos.has(value) || at.length > deepest) return;
    charge(1);
    const changed = memo && holds(value, differs);
    if (changed) changedMemos.add(value);
    else places.set(value, at);
    // An unchanged part can still be picked by its original place in a changed list.
    const parts = changed ? originals.get(value) : inside(value);
    for (const [index, part] of (parts ?? []).entries()) place(part, [...at, index], changed);
  };
  const written = (value: unknown, at: Place, own: unknown[]): unknown => {
    charge(typeof value === "string" ? value.length + 1 : 1);
    if (typeof value === "string" || typeof value === "boolean" || value === null) return value;
    // A number that the reply or a person gave shows all of its decimals, and a result does not.
    if (typeof value === "number" && placesGiven(value)) return { "~Given": value };
    if (typeof value === "number") return Number.isFinite(value) ? value : { "~Number": String(value) };
    if (value === undefined) return { "~undefined": 0 };
    const known = places.get(value);
    if (known) return { [mark]: known };
    const parts = inside(value);
    if (!parts || at.length > deepest) throw new TypeError("No text brings this value back.");
    places.set(value, at);
    own.push(value);
    const texts = parts.map((part, index) => written(part, [...at, index], own));
    if (Array.isArray(value)) return texts;
    for (const [name, kind] of entries(kinds)) if (value instanceof kind) return { [mark + name]: texts };
    const names = keys(value).map((name) => (name.startsWith(mark) ? mark + name : name));
    return fromEntries(names.map((name, index) => [name, texts[index * 2 + 1]]));
  };

  const kept: Record<string, string> = {};
  const add = ({ name, value }: Entry) => {
    const own: unknown[] = [];
    try {
      kept[name] = stringify(written(value, [name], own));
    } catch (error) {
      if (isExhausted()) throw error;
      for (const part of own) places.delete(part);
    }
  };
  const changed = all.filter(({ isTouched }) => isTouched);
  const hasObjects = changed.some(({ value }) => isShared(value));
  if (hasObjects) for (const [name, value] of constants) place(value, [mark + name], name.endsWith("()"));
  changed.forEach(add);
  // A value that shares an object with one of these would otherwise start with another one.
  const isKept = (part: object) => hasOwn(kept, places.get(part)?.[0] ?? "");
  if (hasObjects) for (const entry of all) if (!entry.isTouched && holds(entry.value, isKept)) add(entry);
  return stringify(kept);
}

/**
 * Read what `write` wrote. `find` gives a value by its name, unless the program no longer has what it needs. `uses`
 * holds the constants that the values lead to so far.
 */
export function read(kept: Record<string, string>, constant: (name: string) => unknown) {
  const values = new Map<string, { value: unknown }>();
  const uses = new Set<string>();

  const follow = ([name, ...way]: Place): unknown => {
    const constantName = name.startsWith(mark) && name.slice(mark.length);
    if (constantName) uses.add(constantName);
    let part = constantName ? constant(constantName) : find(name)?.value;
    for (const step of way) part = inside(part)?.[step];
    if (part === undefined) throw new TypeError("The program no longer has this value.");
    return part;
  };

  type Put = (value: unknown) => void;
  /** Hand a value over before its parts are in it, because they may lead back to it. */
  const revive = (text: unknown, put: Put) => {
    if (typeof text !== "object" || !text) {
      put(text);
      return;
    }
    if (Array.isArray(text)) {
      const list: unknown[] = [];
      put(list);
      for (const part of text) revive(part, (value) => list.push(value));
      return;
    }
    const all = entries(text);
    const [[name, given] = ["", undefined]] = all;
    if (name.startsWith(mark) && !name.startsWith(mark + mark)) {
      reviveKind(name.slice(1), given, put);
      return;
    }
    const object: Record<string, unknown> = {};
    put(object);
    for (const [key, part] of all)
      revive(part, (value) => {
        object[key.startsWith(mark) ? key.slice(1) : key] = value;
      });
  };
  const reviveKind = (kind: string, given: unknown, put: Put) => {
    const parts = given as unknown[];
    switch (kind) {
      case "":
        put(follow(given as Place));
        break;
      case "Number":
        put(Number(given));
        break;
      case "Given":
        put(keep(Number(given)));
        break;
      case "Date":
        revive(parts[0], (time) => put(new Date(time as number)));
        break;
      case "Set": {
        const set = new Set();
        put(set);
        for (const part of parts) revive(part, (value) => set.add(value));
        break;
      }
      case "Map": {
        const map = new Map();
        put(map);
        for (let at = 0; at < parts.length; at += 2)
          revive(parts[at], (key) => revive(parts[at + 1], (value) => map.set(key, value)));
        break;
      }
      default:
        put(undefined);
    }
  };

  const find = (name: string): { value: unknown } | undefined => {
    const known = values.get(name);
    if (known || !hasOwn(kept, name)) return known;
    const found = { value: undefined as unknown };
    values.set(name, found);
    try {
      revive(parse(String(kept[name])), (value) => {
        found.value = value;
      });
      return found;
    } catch {
      values.delete(name);
      return undefined;
    }
  };
  return { find, uses };
}
