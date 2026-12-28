import { charge, longest, reach, tick, weigh } from "./limits.ts";
import { language, type provided } from "./names.ts";

// What a program finds around it. The engine has no network, storage or screen of its own, and the host adds none:
// whatever leaves a program is data that the host reads. Here the engine also loses its ways to compile more code
// and to work for ever in one step, and no program can change what the runtime itself relies on.

const { apply, construct, ownKeys } = Reflect;

/** Everything of the language itself that replies may use. Any other name of the engine goes. */
const kept = new Set<string>(language);

type Methods = Record<string | symbol, unknown>;
type Method = (...given: unknown[]) => unknown;
type Price = (self: { length?: unknown }, given: unknown[]) => number;

function define(owner: object, name: string | symbol, value: unknown) {
  Object.defineProperty(owner, name, { value, writable: true, enumerable: false, configurable: true });
}

/** Let a method of the language cost what it does. */
function priced(owner: object, name: string | symbol, price: Price) {
  const original = (owner as Methods)[name];
  if (typeof original !== "function") return;
  define(owner, name, function (this: { length?: unknown }, ...given: unknown[]) {
    charge(price(this, given));
    return apply(original, this, given);
  });
}

const size = (value: unknown) => {
  if (typeof value === "string") return value.length;
  const count = (value as { length?: unknown } | null | undefined)?.length;
  return typeof count === "number" ? count : 1;
};
const sizeOfSet = (value: unknown) => (value as Set<unknown>).size;
/** What a new text costs. Looking at one is far cheaper, and looking at a list lies in between. */
const long = (length: number) => (length > longest ? Number.POSITIVE_INFINITY : length / 4);

/** Methods that look at a whole list or text pay for its length, and those in `prices` for what they can make. */
function guard(owner: object, free: string, usual: Price, prices: Record<string, Price>) {
  const names = new Set(["constructor", ...free.split(" ")]);
  for (const name of Object.getOwnPropertyNames(owner))
    if (!names.has(name)) priced(owner, name, (Object.hasOwn(prices, name) && prices[name]) || usual);
}

function guardLists() {
  const sorted: Price = (self) => size(self) * Math.ceil(Math.log2(size(self) + 2));
  guard(Array.prototype, "push pop at flat flatMap", (self) => size(self) / 4, {
    concat: (self, given) => given.reduce<number>((total, entry) => total + size(entry), size(self)),
    // A short list can hold one long text many times.
    join(self, [between]) {
      const list = self as unknown[];
      charge(size(list));
      let total = size(list) * (typeof between === "string" ? between.length : 1);
      for (const entry of list) if (typeof entry === "string") total += entry.length;
      return total / 4;
    },
    sort: sorted,
    toSorted: sorted,
  });
  const flat = (list: unknown[], depth: number, into: unknown[]) => {
    for (const entry of list)
      if (Array.isArray(entry) && depth > 0) flat(entry, depth - 1, into);
      else into.push(entry);
    return into;
  };
  define(Array.prototype, "flat", function (this: unknown[], depth = 1) {
    return flat(this, Math.min(100, depth), []);
  });
  const { map } = Array.prototype;
  define(Array.prototype, "flatMap", function (this: unknown[], ...given: unknown[]) {
    return flat(apply(map, this, given), 1, []);
  });
  priced(Array, "from", (_, [source]) => size(source));
  for (const kind of [Set.prototype, Map.prototype])
    for (const name of [
      "forEach",
      "keys",
      "values",
      "entries",
      Symbol.iterator,
      "union",
      "difference",
      "intersection",
      "symmetricDifference",
      "isSubsetOf",
      "isSupersetOf",
      "isDisjointFrom",
    ])
      priced(kind, name, sizeOfSet);
  // Whatever takes a list apart asks for this: a spread, a pattern, a set, a promise for all of them.
  priced(Array.prototype, Symbol.iterator, size);
  priced(String.prototype, Symbol.iterator, size);
}

function guardObjects() {
  for (const name of ["keys", "values", "entries", "getOwnPropertyNames", "getOwnPropertyDescriptors"]) {
    const original = (Object as unknown as Methods)[name] as Method;
    define(Object, name, (value: unknown) => {
      const result = original(value);
      charge(size(result));
      return result;
    });
  }
  const { keys } = Object;
  priced(Object, "assign", (_, given) => {
    for (const entry of given) if (entry) keys(entry);
    return 0;
  });
  const { stringify } = JSON;
  define(JSON, "stringify", (...values: Parameters<typeof stringify>) => {
    weigh(values[0]);
    return stringify(...values);
  });
  priced(JSON, "parse", (_, [text]) => size(text));
}

/** What a template such as `$1, $2` stands for in one match. */
function expanded(template: string, given: unknown[]) {
  const groups = typeof given.at(-1) === "object" ? (given.at(-1) as Record<string, unknown>) : undefined;
  const parts = groups ? given.slice(0, -1) : given;
  const [whole, at] = [String(parts.at(-1)), Number(parts.at(-2))];
  const captures = parts.slice(0, -2) as (string | undefined)[];
  const [match = ""] = captures;
  let result = "";
  let from = 0;
  for (let next = template.indexOf("$"); next >= 0; next = template.indexOf("$", from)) {
    result += template.slice(from, next);
    const sign = template[next + 1] ?? "";
    const name = groups && sign === "<" ? template.slice(next + 2, template.indexOf(">", next)) : undefined;
    const digits = [template.slice(next + 1, next + 3), sign].find(
      (text) => /^\d+$/.test(text) && Number(text) > 0 && Number(text) < captures.length,
    );
    from = next + 2;
    if (sign === "$") result += "$";
    else if (sign === "&") result += match;
    else if (sign === "`") result += whole.slice(0, at);
    else if (sign === "'") result += whole.slice(at + match.length);
    else if (digits) {
      result += captures[Number(digits)] ?? "";
      from = next + 1 + digits.length;
    } else if (name !== undefined) {
      result += groups?.[name] ?? "";
      from = next + 3 + name.length;
    } else {
      result += "$";
      from = next + 1;
    }
  }
  return result + template.slice(from);
}

/** The pattern that is at work, which looks at its text again and again by itself. */
let working: { source: string; length: number } | undefined;

function guardTexts() {
  const padded: Price = (_, [length]) => long(Number(length ?? 0));
  guard(
    String.prototype,
    "toString valueOf charAt charCodeAt codePointAt at startsWith endsWith replace replaceAll",
    (self) => size(self) / 32,
    {
      repeat: (self, [count]) => long(size(self) * Number(count ?? 0)),
      padStart: padded,
      padEnd: padded,
      concat: (self, given) => long(given.reduce<number>((total, entry) => total + size(entry), size(self))),
      split: size,
    },
  );
  priced(String, "raw", (_, [strings]) => size((strings as { raw?: unknown } | undefined)?.raw));
  for (const name of ["replace", "replaceAll"]) {
    const original = (String.prototype as unknown as Methods)[name] as Method;
    define(String.prototype, name, function (this: string, pattern: unknown, by: unknown) {
      charge(size(this) / 32);
      const text = typeof by === "function" ? undefined : String(by);
      const put = (...given: unknown[]) => {
        const outer = working;
        working = undefined;
        tick();
        const made =
          text === undefined
            ? String((by as Method)(...given))
            : text.includes("$")
              ? expanded(text, given)
              : text;
        working = outer;
        if (made.length > longest) charge(Number.POSITIVE_INFINITY);
        charge(made.length / 4);
        return made;
      };
      return apply(original, this, [pattern, put]);
    });
  }
}

/** How much text each pattern of a program may read. A pattern of the runtime itself is not in here. */
const reaches = new WeakMap<RegExp, number>();
const known = new Map<string, number>();

/** A pattern that belongs to the program. */
export function pattern(made: RegExp): RegExp {
  let most = known.get(made.source);
  if (most === undefined) {
    if (known.size > 1_000) known.clear();
    most = reach(made.source);
    known.set(made.source, most);
  }
  reaches.set(made, most);
  return made;
}

function guardPatterns() {
  const { prototype } = RegExp;
  for (const name of [
    "exec",
    "test",
    Symbol.match,
    Symbol.matchAll,
    Symbol.replace,
    Symbol.search,
    Symbol.split,
  ]) {
    const original = (prototype as unknown as Methods)[name] as Method;
    define(prototype, name, function (this: RegExp, ...given: unknown[]) {
      const { length } = String(given[0]);
      const { source } = this;
      if (working?.source === source && length <= working.length) return apply(original, this, given);
      if (length > (reaches.get(this) ?? longest))
        throw new RangeError("This text is too long for the pattern.");
      charge(length / 64);
      const outer = working;
      working = { source, length };
      try {
        return apply(original, this, given);
      } finally {
        working = outer;
      }
    });
  }
  // It would give a pattern another source.
  delete (prototype as unknown as Methods).compile;
  const Original = RegExp;
  // Only a function of this kind can also be called with `new`.
  function Guarded(source: string | RegExp, flags?: string) {
    return pattern(new Original(source, flags));
  }
  Guarded.prototype = prototype;
  define(prototype, "constructor", Guarded);
  define(globalThis, "RegExp", Guarded);
  // These make a pattern of any other text.
  for (const name of ["match", "matchAll", "search"]) {
    const original = (String.prototype as unknown as Methods)[name] as Method;
    define(String.prototype, name, function (this: string, given: unknown) {
      const isPattern = given instanceof Original;
      return apply(original, this, [
        isPattern ? given : Guarded(String(given ?? ""), name === "matchAll" ? "g" : ""),
      ]);
    });
  }
}

/** A value for people takes an engine far longer than other work. */
const dear = () => 500;

function guardLocales() {
  for (const kind of [Number.prototype, Date.prototype])
    for (const name of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"])
      priced(kind, name, dear);
  priced(String.prototype, "localeCompare", () => 20);
  const all = (globalThis as unknown as { Intl?: Methods }).Intl ?? {};
  for (const name of Object.getOwnPropertyNames(all)) {
    const Original = all[name] as (new () => object) | undefined;
    if (typeof Original !== "function" || !Original.prototype) continue;
    const made: new () => object = Original;
    function Dear(...given: unknown[]) {
      charge(dear());
      return construct(made, given);
    }
    Dear.prototype = Original.prototype;
    define(Original.prototype, "constructor", Dear);
    define(all, name, Dear);
  }
}

/** A copy of plain data. The engine of an app has none of its own. */
function copied(value: unknown, depth = 0): unknown {
  charge(1);
  if (depth > 100) throw new TypeError("This value is nested too deeply.");
  if (typeof value === "function") throw new TypeError("A function cannot be copied.");
  if (typeof value !== "object" || !value) return value;
  const inner = (entry: unknown) => copied(entry, depth + 1);
  if (Array.isArray(value)) return value.map(inner);
  if (value instanceof Date) return new Date(value);
  if (value instanceof Set) return new Set([...value].map(inner));
  if (value instanceof Map) return new Map([...value].map(([key, entry]) => [inner(key), inner(entry)]));
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, inner(entry)]));
}

/** Everything that stood here before the program. Nothing of a program can hide in it. */
export const builtIn = new Set<unknown>();

function freeze(value: unknown) {
  if ((typeof value !== "object" && typeof value !== "function") || !value || builtIn.has(value)) return;
  builtIn.add(value);
  freeze(Object.getPrototypeOf(value));
  for (const key of ownKeys(value)) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    freeze(property?.value);
    freeze(property?.get);
    freeze(property?.set);
  }
  Object.freeze(value);
}

const quiet = () => {};
/** What an engine lacks although programs expect it everywhere. */
const usual = {
  structuredClone: (value: unknown) => copied(value),
  queueMicrotask: (work: () => void) => void Promise.resolve().then(work),
  console: Object.fromEntries(
    ["log", "info", "warn", "error", "debug", "table"].map((name) => [name, quiet]),
  ),
};

/** Close the engine around the runtime, which gives programs some names of its own. */
export function close(given: Record<Exclude<(typeof provided)[number], keyof typeof usual>, unknown>) {
  const world = globalThis as unknown as Methods;
  const kinds = [() => {}, async () => {}, function* () {}, async function* () {}].map((kind) =>
    Object.getPrototypeOf(kind),
  );
  const iterators = [
    [][Symbol.iterator](),
    ""[Symbol.iterator](),
    new Map()[Symbol.iterator](),
    new Set()[Symbol.iterator](),
    "".matchAll(/a/g),
  ];
  // Each kind of function could compile a text.
  for (const kind of kinds) Object.defineProperty(kind, "constructor", { value: undefined });
  // It would read a list of any length behind the back of the runtime.
  delete (Array as unknown as Methods).fromAsync;
  guardLists();
  guardObjects();
  guardTexts();
  guardPatterns();
  guardLocales();
  for (const name of Object.getOwnPropertyNames(world))
    if (!kept.has(name) && !delete world[name]) define(world, name, undefined);
  const all: Record<string, unknown> = { ...usual, ...given };
  for (const [name, value] of Object.entries(all)) define(world, name, value);
  builtIn.add(world);
  for (const value of [
    ...kinds,
    ...iterators,
    ...[...kept].map((name) => world[name]),
    ...Object.values(all),
  ])
    freeze(value);
  // The runtime finds these by name as well.
  const { defineProperty } = Object;
  for (const name of [...kept, ...Object.keys(all)])
    defineProperty(world, name, {
      value: world[name],
      writable: false,
      enumerable: false,
      configurable: false,
    });
}
