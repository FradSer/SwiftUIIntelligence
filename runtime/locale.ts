// A small engine knows no languages or calendars. It borrows the `Intl` of its host through one function, which takes
// and gives JSON, so a value reads on a server as it does beside a screen.

/** What a program may ask for: a formatter, its methods, and how many values each of them takes. */
export const formatters = {
  NumberFormat: { format: 1, formatToParts: 1, formatRange: 2, resolvedOptions: 0 },
  DateTimeFormat: { format: 1, formatToParts: 1, formatRange: 2, resolvedOptions: 0 },
  RelativeTimeFormat: { format: 2, formatToParts: 2, resolvedOptions: 0 },
  PluralRules: { select: 1, resolvedOptions: 0 },
  ListFormat: { format: 1, resolvedOptions: 0 },
  Collator: { compare: 2, resolvedOptions: 0 },
  DisplayNames: { of: 1, resolvedOptions: 0 },
  /** The methods of a date itself. */
  Date: { toLocaleString: 1, toLocaleDateString: 1, toLocaleTimeString: 1 },
} as const;

export type Formatter = keyof typeof formatters;
/** The formatter, its method, the languages, the options, and the values. */
export type Request = [
  kind: Formatter,
  method: string,
  locales: unknown,
  options: unknown,
  ...values: unknown[],
];
export type Reply = { value: unknown } | { error: string };

const { parse, stringify } = JSON;

/** A date as its time, and a number that JSON cannot hold as its name. */
const plain = (value: unknown) => {
  if (value instanceof Date) return value.getTime();
  const isPlain = typeof value !== "bigint" && (typeof value !== "number" || Number.isFinite(value));
  return isPlain ? value : String(value);
};

/** Give the engine what it lacks. */
export function borrow(ask: (request: string) => string) {
  const answer = (...[kind, method, locales = null, options = null, ...values]: Request) => {
    const reply = parse(ask(stringify([kind, method, locales, options, ...values.map(plain)]))) as Reply;
    if ("error" in reply) throw new RangeError(reply.error);
    return reply.value;
  };
  const kinds: Record<string, unknown> = {};
  for (const [name, methods] of Object.entries(formatters)) {
    const kind = name as Formatter;
    if (kind === "Date") continue;
    function Made(locales?: unknown, options?: unknown) {
      const made = Object.create(Made.prototype);
      // Options that mean nothing fail here, as they do in other engines.
      if (options) answer(kind, "resolvedOptions", locales, options);
      for (const [method, count] of Object.entries(methods))
        made[method] = (...values: unknown[]) =>
          answer(kind, method, locales, options, ...values.slice(0, count));
      return made;
    }
    kinds[kind] = Made;
  }
  const own = (owner: object, name: string, run: (self: never, given: unknown[]) => unknown) =>
    Object.defineProperty(owner, name, {
      configurable: true,
      writable: true,
      value(this: never, ...given: unknown[]) {
        return run(this, given);
      },
    });
  own(Number.prototype, "toLocaleString", (value, [locales, options]) =>
    answer("NumberFormat", "format", locales, options, Number(value)),
  );
  own(String.prototype, "localeCompare", (value, [other, locales, options]) =>
    answer("Collator", "compare", locales, options, String(value), String(other)),
  );
  for (const method of Object.keys(formatters.Date))
    own(Date.prototype, method, (value: Date, [locales, options]) =>
      Number.isNaN(value.getTime()) ? "Invalid Date" : answer("Date", method, locales, options, value),
    );
  Object.defineProperty(globalThis, "Intl", { configurable: true, writable: true, value: kinds });
}
