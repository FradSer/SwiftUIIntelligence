import { decimal, figure, gap, keep, numeric } from "./format.ts";
import { charge } from "./limits.ts";

// Short functions for what replies calculate most. Everything else is plain JavaScript.

type Key = string | number | ((item: unknown, index: number) => unknown);

const dayLength = 86_400_000;

/** The start of a date such as 2027-01-05, which no time zone moves. Any other value is not a date. */
function dated(value: unknown) {
  const text = value instanceof Date && !Number.isNaN(value.getTime()) ? localDate(value) : value;
  const time =
    typeof text === "string" && /^[1-9]\d{3}-\d\d-\d\d$/.test(text) ? Date.parse(text) : Number.NaN;
  // Some days exist in no month, such as 2027-02-30.
  return Number.isFinite(time) && written(time) === text ? time : Number.NaN;
}

/** The date at a time. One that is not known, or without four digits for its year, reads as a gap. */
function written(time: number): string {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  return year >= 1000 && year <= 9999 ? date.toISOString().slice(0, 10) : gap;
}

const two = (value: number) => String(value).padStart(2, "0");
/** A day on the calendar where the reader is, as 2027-01-05. */
export const localDate = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

const items = (list: unknown): unknown[] =>
  Array.isArray(list) ? list : list instanceof Set || list instanceof Map ? [...list.values()] : [];

/** The entries that a key picks from a list: a field, or the result of a function. */
function picked(list: unknown[], key?: Key): unknown[] {
  if (key === undefined) return list;
  if (typeof key === "function") return list.map((item, index) => key(item, index));
  return list.map((item) => (item as Record<string, unknown> | null | undefined)?.[key]);
}

/** The numbers of a call such as sum(rows, "price"), sum(rows, r => r.price) or sum(1, 2, 3). */
function numbers([first, ...rest]: unknown[]) {
  const [key] = rest;
  if (Array.isArray(first) && (typeof key === "function" || typeof key === "string"))
    return picked(first, key as Key).map(numeric);
  return [first, ...rest].flatMap((entry) => (Array.isArray(entry) ? entry : [entry])).map(numeric);
}

const order = (left: unknown, right: unknown) => {
  if (typeof left === "string" && typeof right === "string") return left < right ? -1 : left > right ? 1 : 0;
  const [first, second] = [numeric(left), numeric(right)];
  if (Number.isNaN(first) || Number.isNaN(second))
    return Number(Number.isNaN(first)) - Number(Number.isNaN(second));
  return first - second;
};

export const library = {
  /** A number for reading, such as 1,234.5. */
  num: (value: unknown, digits?: number) => figure(numeric(value), digits),
  /** A ratio as a percentage. */
  percent(value: unknown, digits = 0) {
    const count = Math.min(12, Math.max(0, Math.trunc(digits) || 0));
    const text = decimal(numeric(value), count, count, true, 2);
    return text === gap ? text : `${text}%`;
  },
  round(value: unknown, digits = 0) {
    return keep(
      Number(decimal(numeric(value), 0, Math.min(12, Math.max(0, Math.trunc(digits) || 0)), false)),
    );
  },
  clamp: (value: number, low: number, high: number) => Math.min(high, Math.max(low, value)),
  sum: (...values: unknown[]) => numbers(values).reduce((total, value) => total + value, 0),
  avg(...values: unknown[]) {
    const list = numbers(values);
    return list.reduce((total, value) => total + value, 0) / list.length;
  },
  min: (...values: unknown[]) =>
    numbers(values).reduce((low, value) => Math.min(low, value), Number.POSITIVE_INFINITY),
  max: (...values: unknown[]) =>
    numbers(values).reduce((high, value) => Math.max(high, value), Number.NEGATIVE_INFINITY),
  /** Whole steps from the start to before the end. */
  range(start: number, end?: number, step = 1) {
    const [from, to] = end === undefined ? [0, start] : [start, end];
    const count = Math.ceil((to - from) / step);
    if (!(count > 0)) return [];
    charge(count);
    return Array.from({ length: count }, (_, index) => from + index * step);
  },
  /** A sorted copy. Equal entries keep their order. */
  sortBy(list: unknown, key: Key, isDescending = false) {
    const source = items(list);
    const keys = picked(source, key);
    const direction = isDescending ? -1 : 1;
    return source
      .map((item, index) => ({ item, key: keys[index] }))
      .sort((left, right) => direction * order(left.key, right.key))
      .map(({ item }) => item);
  },
  addDays: (date: unknown, days: number) => written(dated(date) + Math.trunc(days) * dayLength),
  addMonths(date: unknown, months: number) {
    const start = new Date(dated(date));
    const month = start.getUTCMonth() + Math.trunc(months);
    // The last day of a month stays the last day of a shorter one.
    const last = new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate();
    return written(Date.UTC(start.getUTCFullYear(), month, Math.min(start.getUTCDate(), last)));
  },
  daysBetween: (from: unknown, to: unknown) => (dated(to) - dated(from)) / dayLength,
  /** 0 is Sunday. */
  weekday: (date: unknown) => new Date(dated(date)).getUTCDay(),
  /** Today where the reader is, as 2027-01-05. */
  today: () => localDate(new Date()),
};
