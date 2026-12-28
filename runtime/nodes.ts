import type { Chart, Table } from "./data.ts";
import type { Shape } from "./drawing.ts";

// What a client draws: one flat set of parts, each a native component with plain values. A part names the parts
// inside it, so a change reaches only the views that show it. swift/IntelligentUI reads the same shapes.

/** The identifiers of the parts inside another one, in reading order. */
export type Body = string[];

/** A stretch of a sentence with one style. */
export interface Span {
  text: string;
  isBold?: boolean;
  isItalic?: boolean;
  isStruck?: boolean;
  isUnderlined?: boolean;
  isCode?: boolean;
  isSmall?: boolean;
  color?: string;
  fill?: string;
  link?: string;
  icon?: string;
}

export type Side = "start" | "center" | "end";

/** How a container arranges its parts, where the program asks for something other than the default. */
export interface Look {
  gap?: "none" | "small" | "large";
  align?: Side | "stretch";
  justify?: Side | "between";
  fill?: string;
  isBordered?: boolean;
  isPadded?: boolean;
  /** Points, or a share of the space when it is at most 1. */
  width?: number;
  height?: number;
  /** Whether it takes the room that is left in its row. */
  isFilling?: boolean;
  /** Whether a part of the row begins a new line before it gets narrower than its words. */
  wraps?: boolean;
  canTap?: boolean;
  label?: string;
}

export interface Option {
  label: string;
  icon?: string;
}

export interface Control {
  label: string;
  isDisabled?: boolean;
}

export interface Place {
  /** Degrees of latitude and longitude. */
  at: [number, number];
  title: string;
  note?: string;
  color?: string;
  icon?: string;
  canTap?: boolean;
}

export interface Solid {
  id: string;
  solid: "box" | "sphere" | "cylinder" | "cone" | "plane" | "ring" | "text" | "group";
  /** Its sides, or its radius with its height or thickness. */
  size: number[];
  at: number[];
  /** Turns around the three axes, in radians. */
  turn: number[];
  scale: number[];
  color?: string;
  text?: string;
  isShiny?: boolean;
  isGlowing?: boolean;
  opacity?: number;
  /** Full turns around the three axes in one second. */
  spin?: number[];
  canTap?: boolean;
  /** What moves along with it. */
  inside?: Solid[];
}

export type Node =
  /** Markdown, which the host draws like any other answer. */
  | { kind: "text"; text: string }
  | { kind: "words"; spans: Span[]; size?: "small" | "large" | "huge"; align?: Side }
  | ({ kind: "box"; body: Body } & Look)
  | ({ kind: "row"; body: Body } & Look)
  | ({ kind: "grid"; body: Body; columns?: number } & Look)
  | ({ kind: "card"; body: Body; title: string; note?: string } & Look)
  | { kind: "list"; body: Body; isNumbered?: boolean }
  | { kind: "gallery"; body: Body }
  | { kind: "divider" }
  | { kind: "spacer" }
  | { kind: "badge"; text: string; color?: string; icon?: string }
  | { kind: "icon"; name: string; color?: string; label?: string; size?: "small" | "large" | "huge" }
  | { kind: "link"; text: string; url: string }
  | {
      kind: "stat";
      label: string;
      value: string;
      note?: string;
      trend?: "up" | "down";
      color?: string;
      icon?: string;
    }
  | { kind: "progress"; label: string; value: string; share: number; isRing?: boolean; color?: string }
  | ({ kind: "chart"; canSelect?: boolean } & Chart)
  | ({ kind: "table"; canSelect?: boolean } & Table)
  | {
      kind: "drawing";
      label: string;
      view: number[];
      shapes: Shape[];
      canTap?: boolean;
      canDrag?: boolean;
      height?: number;
    }
  | {
      kind: "image";
      query: string;
      label: string;
      caption?: string;
      ratio?: number;
      width?: number;
      isRound?: boolean;
    }
  | {
      kind: "map";
      label: string;
      places: Place[];
      path?: [number, number][];
      center?: [number, number];
      /** Kilometers from the top to the bottom. */
      reach?: number;
    }
  | { kind: "scene"; label: string; solids: Solid[]; camera?: number[]; background?: string; height?: number }
  | ({
      kind: "button";
      icon?: string;
      look?: "prominent" | "plain";
      isDestructive?: boolean;
      width?: number;
      height?: number;
      /** What an empty button is for. */
      about?: string;
    } & Control)
  | ({
      kind: "slider" | "stepper";
      text: string;
      value: number;
      low: number;
      high: number;
      step: number;
    } & Control)
  | ({ kind: "toggle"; isOn: boolean; isCheckbox?: boolean } & Control)
  | ({
      kind: "picker";
      text: string;
      options: Option[];
      selected: number[];
      isMultiple?: boolean;
      look?: "menu" | "segments" | "list";
    } & Control)
  | ({
      kind: "input";
      text: string;
      placeholder: string;
      isLong?: boolean;
      isNumber?: boolean;
      canSubmit?: boolean;
    } & Control)
  | ({
      kind: "date";
      text: string;
      value: string;
      has: "date" | "time" | "both";
      low?: string;
      high?: string;
    } & Control)
  | { kind: "tabs"; label: string; options: Option[]; selected: number; pages: Body[] }
  | { kind: "details"; title: string; isOpen: boolean; body: Body }
  | { kind: "sheet"; title: string; isOpen: boolean; opener: Body; body: Body; isPopover?: boolean }
  | {
      kind: "menu";
      label: string;
      icon?: string;
      items: (Option & { isDisabled?: boolean; isDestructive?: boolean })[];
    };
