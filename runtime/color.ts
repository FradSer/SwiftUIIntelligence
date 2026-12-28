import { plainName } from "./elements.ts";
import { numeric } from "./format.ts";

// A client draws the names below in its own system colors, which follow its appearance. Parts of an answer use only
// these, so any other color becomes the closest one. A drawing or a scene keeps exact colors as #rrggbb or #rrggbbaa.

/** The system colors with the place of their hue on the color circle. */
const hues: [name: string, hue: number][] = [
  ["red", 0],
  ["orange", 30],
  ["yellow", 50],
  ["green", 130],
  ["mint", 165],
  ["teal", 182],
  ["cyan", 195],
  ["blue", 215],
  ["indigo", 243],
  ["purple", 280],
  ["pink", 335],
  ["red", 360],
];
const names = new Set([
  ...hues.map(([name]) => name),
  ..."primary secondary tertiary accent brown gray white black clear surface".split(" "),
]);
const roles: Record<string, string> = {
  active: "accent",
  background: "clear",
  brand: "accent",
  card: "surface",
  caution: "orange",
  critical: "red",
  currentcolor: "primary",
  danger: "red",
  dark: "primary",
  default: "primary",
  destructive: "red",
  error: "red",
  foreground: "primary",
  grey: "gray",
  highlight: "yellow",
  info: "blue",
  inherit: "primary",
  label: "primary",
  light: "surface",
  link: "accent",
  muted: "secondary",
  negative: "red",
  neutral: "secondary",
  none: "clear",
  positive: "green",
  separator: "tertiary",
  subtle: "secondary",
  success: "green",
  text: "primary",
  transparent: "clear",
  warning: "orange",
  warn: "orange",
  // The scales of common style libraries.
  amber: "orange",
  emerald: "green",
  fuchsia: "pink",
  lime: "green",
  rose: "pink",
  sky: "cyan",
  slate: "gray",
  stone: "gray",
  violet: "purple",
  zinc: "gray",
};
/** The colors that drawings name most. */
const exact: Record<string, string> = {
  aqua: "00ffff",
  aquamarine: "7fffd4",
  beige: "f5f5dc",
  coral: "ff7f50",
  crimson: "dc143c",
  cornflowerblue: "6495ed",
  darkblue: "00008b",
  darkgray: "a9a9a9",
  darkgreen: "006400",
  darkorange: "ff8c00",
  darkred: "8b0000",
  deepskyblue: "00bfff",
  dimgray: "696969",
  dodgerblue: "1e90ff",
  firebrick: "b22222",
  forestgreen: "228b22",
  gold: "ffd700",
  goldenrod: "daa520",
  hotpink: "ff69b4",
  ivory: "fffff0",
  khaki: "f0e68c",
  lavender: "e6e6fa",
  lightblue: "add8e6",
  lightgray: "d3d3d3",
  lightgreen: "90ee90",
  lightyellow: "ffffe0",
  limegreen: "32cd32",
  magenta: "ff00ff",
  maroon: "800000",
  midnightblue: "191970",
  navy: "000080",
  olive: "808000",
  orangered: "ff4500",
  orchid: "da70d6",
  peru: "cd853f",
  plum: "dda0dd",
  royalblue: "4169e1",
  saddlebrown: "8b4513",
  salmon: "fa8072",
  seagreen: "2e8b57",
  sienna: "a0522d",
  silver: "c0c0c0",
  skyblue: "87ceeb",
  slategray: "708090",
  steelblue: "4682b4",
  tan: "d2b48c",
  tomato: "ff6347",
  turquoise: "40e0d0",
  wheat: "f5deb3",
  whitesmoke: "f5f5f5",
};

const byte = (value: number) =>
  Math.min(255, Math.max(0, Math.round(value)))
    .toString(16)
    .padStart(2, "0");

/** Red, green and blue from a color on the circle. */
function fromHue(hue: number, saturation: number, lightness: number) {
  const part = (offset: number) => {
    const place = (offset + hue / 30) % 12;
    return (
      lightness -
      saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(place - 3, 9 - place, 1))
    );
  };
  return [part(0) * 255, part(8) * 255, part(4) * 255];
}

/** A color that is written out, as eight hexadecimal digits. */
function digits(text: string): string | undefined {
  const written = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(text)?.[1]?.toLowerCase();
  if (written)
    return (written.length < 5 ? [...written].map((digit) => digit + digit).join("") : written).padEnd(
      8,
      "f",
    );
  const [, kind, list = ""] = /^(rgb|hsl)a?\(([^()]*)\)$/i.exec(text) ?? [];
  if (!kind) {
    const known = exact[plainName(text)];
    return known && `${known}ff`;
  }
  const parts = list.split(/[\s,/]+/).filter(Boolean);
  const [first = 0, second = 0, third = 0, alpha = 1] = parts.map((part, index) => {
    const value = numeric(part.replace(/(?:%|deg)$/, ""));
    const isShare = part.endsWith("%");
    if (index === 3 || (kind.toLowerCase() === "hsl" && index)) return isShare ? value / 100 : value;
    return isShare ? value * 2.55 : value;
  });
  const channels =
    kind.toLowerCase() === "hsl"
      ? fromHue(((first % 360) + 360) % 360, second, third)
      : [first, second, third];
  return [...channels, alpha * 255].some(Number.isNaN)
    ? undefined
    : [...channels, alpha * 255].map(byte).join("");
}

function named(text: string): string | undefined {
  const base = text.replace(/^(?:bg|text|border|fill|stroke)-/, "").replace(/[-_.]?\d+(?:\/\d+)?$/, "");
  const name = plainName(base).replace(/^(?:system|label|text)(?=\w)/, "");
  if (names.has(name)) return name;
  if (Object.hasOwn(roles, name)) return roles[name];
  return (
    ["surface", "secondary", "tertiary"].find((role) => name.startsWith(role)) ??
    (name.startsWith("muted") ? "secondary" : undefined)
  );
}

/** A system color for a part of an answer: its name, or the closest one to the color that is written. */
export function systemColor(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return;
  const text = value.trim();
  const name = named(text);
  if (name) return name;
  const written = digits(text);
  if (!written) return;
  const [red = 0, green = 0, blue = 0, alpha = 0] = [0, 2, 4, 6].map((at) =>
    Number.parseInt(written.slice(at, at + 2), 16),
  );
  if (alpha < 26) return "clear";
  const [low, high] = [Math.min(red, green, blue), Math.max(red, green, blue)];
  const spread = high - low;
  // Grays lean to a hue in most style libraries.
  if (high > 215 && spread < 14) return "surface";
  if (high < 110 && spread < 40) return red + green + blue < 230 ? "primary" : "secondary";
  if (spread / (high || 1) < 0.2 && high <= 215) return "secondary";
  const place =
    high === red
      ? ((green - blue) / spread) % 6
      : high === green
        ? (blue - red) / spread + 2
        : (red - green) / spread + 4;
  const hue = (place * 60 + 360) % 360;
  if (hue < 45 && hue > 10 && high < 170) return "brown";
  let closest = hues[0] ?? ["red", 0];
  for (const entry of hues) if (Math.abs(entry[1] - hue) < Math.abs(closest[1] - hue)) closest = entry;
  return closest[0];
}

/** The color of a part of a drawing, exactly as it is written. */
export function paint(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return;
  const text = value.trim();
  const written = digits(text);
  if (written) return `#${written.endsWith("ff") ? written.slice(0, 6) : written}`;
  return named(text);
}
