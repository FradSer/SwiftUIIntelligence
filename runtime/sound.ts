import { numeric } from "./format.ts";
import { charge } from "./limits.ts";

// Sounds of a program as plain tones. The client makes them itself, so a program plays no recording.

export interface Tone {
  /** Hertz, or 0 for a beat without a pitch. */
  pitch: number;
  /** Seconds from now, and how long. */
  from: number;
  length: number;
  volume: number;
  wave: "sine" | "square" | "saw" | "triangle" | "noise";
}

const waves: Record<string, Tone["wave"]> = {
  noise: "noise",
  saw: "saw",
  sawtooth: "saw",
  sine: "sine",
  square: "square",
  triangle: "triangle",
};
const steps: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 };
/** Beats of a rhythm: their pitch, length and wave. */
const beats: Record<string, [number, number, Tone["wave"]]> = {
  beep: [880, 0.12, "sine"],
  clap: [0, 0.09, "noise"],
  click: [1_600, 0.03, "square"],
  hat: [0, 0.04, "noise"],
  kick: [70, 0.16, "sine"],
  snare: [0, 0.14, "noise"],
  tick: [1_200, 0.03, "square"],
};
const mostTones = 500;
const mostSeconds = 60;

/** The frequency of a note such as A4, C#5 or Bb3. */
function pitchOf(name: string) {
  const [, letter = "", sign = "", octave = "4"] = /^([a-h])([#♯b♭]?)(-?\d)?$/i.exec(name.trim()) ?? [];
  const step = steps[letter.toLowerCase()];
  if (step === undefined) return;
  const shift = /[#♯]/.test(sign) ? 1 : sign ? -1 : 0;
  return 440 * 2 ** ((step + shift - 9) / 12 + (Number(octave) - 4));
}

/** Notes one after another. A list inside the list sounds together, and `C4:2` lasts two beats. */
export function tones(notes: unknown, options?: unknown): Tone[] {
  const given = (typeof options === "object" && options ? options : {}) as Record<string, unknown>;
  const pick = (name: string, fallback: number, low: number, high: number) => {
    const value = numeric(given[name]);
    return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
  };
  const beat = 60 / pick("tempo", 120, 20, 400);
  const volume = pick("volume", 0.5, 0, 1);
  const wave = waves[String(given.wave ?? given.type ?? "triangle").toLowerCase()] ?? "triangle";
  const result: Tone[] = [];
  let from = pick("delay", 0, 0, mostSeconds);
  /** Adds one note at the current moment, and returns how long it lasts. */
  const note = (value: unknown): number => {
    charge(1);
    if (Array.isArray(value)) return Math.max(0, ...value.map(note));
    const fields = (typeof value === "object" && value ? value : { note: value }) as Record<string, unknown>;
    const [name = "", count] = String(fields.note ?? fields.pitch ?? fields.frequency ?? "").split(":");
    const seconds = numeric(fields.seconds ?? fields.duration ?? given.seconds ?? given.duration);
    const share = numeric(fields.beats ?? count ?? 1) || 1;
    const usual = Number.isFinite(seconds) ? seconds : share * beat;
    const known = beats[name.toLowerCase()];
    const pitch = known?.[0] ?? pitchOf(name) ?? numeric(name);
    if (result.length < mostTones && from < mostSeconds && Number.isFinite(pitch) && pitch >= 0)
      result.push({
        pitch: Math.min(12_000, pitch),
        from,
        length: Math.min(10, Math.max(0.01, known ? known[1] : usual)),
        volume,
        wave: known?.[2] ?? wave,
      });
    return usual;
  };
  const list = typeof notes === "string" ? notes.trim().split(/\s+/) : Array.isArray(notes) ? notes : [notes];
  for (const entry of list) from += Math.max(0.01, note(entry));
  return result;
}
