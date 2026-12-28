// How values read. Every engine works these out alike, because none of them may ask for a locale here.

/** A missing or impossible value. It reads as a gap and never as zero. */
export const gap = "—";

const refuse = () => {
  throw new TypeError("A value is missing.");
};
/**
 * Stands for a value that could not be worked out. Whatever a program makes of it fails as well, so that nothing
 * passes for a zero or a no.
 */
export const missing: unknown = new Proxy(Object.freeze({}), { get: refuse, has: refuse, set: refuse });

const grouped = (digits: string) => digits.replace(/\B(?=(?:\d{3})+$)/g, ",");

/**
 * A number with `least` to `most` decimals, moved by `shift` places first. Halves round away from zero in decimal,
 * as people do: binary arithmetic would turn 1.005 into 1.00 and 14.5% into 14%.
 */
export function decimal(value: number, least: number, most: number, group: boolean, shift = 0): string {
  if (!Number.isFinite(value)) return gap;
  const [mantissa = "0", exponent = "0"] = String(Math.abs(value)).split("e");
  const [whole = "0", part = ""] = mantissa.split(".");
  let digits = whole + part;
  let point = whole.length + Number(exponent) + shift;
  if (point < 1) {
    digits = "0".repeat(1 - point) + digits;
    point = 1;
  }
  digits = digits.padEnd(point, "0");
  const keep = point + most;
  const isUp = (digits[keep] ?? "0") >= "5";
  digits = digits.slice(0, keep);
  if (isUp) {
    const nines = /9*$/.exec(digits)?.[0].length ?? 0;
    const at = digits.length - nines - 1;
    digits =
      at < 0 ? `1${"0".repeat(nines)}` : digits.slice(0, at) + (Number(digits[at]) + 1) + "0".repeat(nines);
    if (at < 0) point++;
  }
  let fraction = digits.slice(point);
  while (fraction.length > least && fraction.endsWith("0")) fraction = fraction.slice(0, -1);
  fraction = fraction.padEnd(least, "0");
  const integer = digits.slice(0, point).replace(/^0+(?=\d)/, "");
  const minus = value < 0 && /[1-9]/.test(integer + fraction) ? "-" : "";
  return minus + (group ? grouped(integer) : integer) + (fraction && `.${fraction}`);
}

/** The most decimals of a figure: two, or more for a small number, because a zero would say something else. */
function enough(value: number) {
  let count = 2;
  while (count < 6 && Math.abs(value) * 10 ** (count - 1) < 1) count++;
  return count;
}

/** A figure for reading: grouped, with exactly the requested decimals or a few at most. */
export function figure(value: number, digits?: number) {
  const count = digits === undefined ? enough(value) : Math.min(12, Math.max(0, Math.trunc(digits) || 0));
  return decimal(value, digits === undefined ? 0 : count, count, true);
}

/** How many decimals a number has. One such as 10 / 3, which takes more than 12 digits, has at least 12. */
export function places(value: number) {
  if (Number.isInteger(value) || !Number.isFinite(value)) return 0;
  const near = Number(value.toPrecision(12));
  const [mantissa = "", exponent = "0"] = String(near).split("e");
  const count = Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent));
  // Binary fractions leave a smaller difference, as in 0.1 + 0.2.
  return Math.abs(near - value) > 1e-14 * Math.abs(value) ? Math.max(12, count) : count;
}

/** A number as it was written, up to `most` decimals. A longer one is a result, which reads as a figure. */
export function exact(value: number, most: number, group: boolean) {
  const count = places(value);
  return decimal(value, 0, count > most ? enough(value) : Math.max(4, count), group);
}

/** The most decimals that a number shows before it counts as a result. */
export const usualPlaces = 4;
/** The decimals that numbers have at most in a list with a longer result. */
export const fewPlaces = 2;
/** Numbers with more decimals that the reply gives itself, such as a coordinate, or that it rounded on purpose. */
const given = new Set<number>();
const mostGiven = 10_000;

export function keep(value: number) {
  if (places(value) > fewPlaces) {
    if (given.size >= mostGiven) given.clear();
    given.add(Math.abs(value));
  }
  return value;
}

/** The decimals of a number that the reply gives itself. */
export const placesGiven = (value: unknown) =>
  typeof value === "number" && given.has(Math.abs(value)) ? places(value) : 0;

/** One value inside text. Numbers stay ungrouped, so a year or an identifier keeps its form. */
export function shown(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === missing) return gap;
  if (typeof value === "number") {
    const size = Math.abs(value);
    return size && (size < 1e-6 || size >= 1e21) && Number.isFinite(value)
      ? String(Number(value.toPrecision(12)))
      : exact(value, Math.max(usualPlaces, placesGiven(value)), false);
  }
  if (typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (Array.isArray(value)) return value.map(shown).join(", ");
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? gap : value.toLocaleDateString();
  return "";
}

/** The number that a value stands for. A missing value or other text gives NaN, which reads as a gap. */
export function numeric(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value !== "string") return Number.NaN;
  const text = value
    .trim()
    .replace(/^\u2212/, "-")
    .replace(/(?<=\d)[,\u00a0\u202f](?=\d{3}(?!\d))/g, "");
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : Number.NaN;
}

/** A number or text with its unit. A currency sign leads, as in $5/mo, and a unit in Latin letters takes a space. */
export function quantity(text: string, unit: string) {
  if (!unit || !text || text === gap) return text || gap;
  const sign = /^\p{Sc}/u.exec(unit)?.[0];
  if (sign) return text.replace(/^[-\u2212]?/, (minus) => minus + sign) + unit.slice(sign.length);
  return `${text}${/^(?:[a-z]|\/ )/i.test(unit) ? " " : ""}${unit}`;
}

/** Half a character makes a JSON reader refuse the whole message. */
export const wellFormed = (text: string) => text.replace(/\p{Surrogate}/gu, "�").replaceAll("\0", "");

/** A text of several lines without the indentation of the code around it. Such a text starts with a line break. */
export function outdented(text: string) {
  if (!/^[ \t]*\n/.test(text)) return text;
  let least = Number.POSITIVE_INFINITY;
  for (const [, space = ""] of text.matchAll(/\n([ \t]*)(?=[^ \t\n])/g))
    least = Math.min(least, space.length);
  return least && least < Number.POSITIVE_INFINITY
    ? text.replace(new RegExp(`\\n[ \\t]{1,${least}}`, "g"), "\n")
    : text;
}
