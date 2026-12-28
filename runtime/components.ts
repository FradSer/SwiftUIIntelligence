import { paint, systemColor } from "./color.ts";
import { chart, type TableLine, table, tableLines, wordsOf } from "./data.ts";
import { drawing } from "./drawing.ts";
import { Element, flatten, isInline, isKnown, meaning, type Placed, plainName } from "./elements.ts";
import { handle, refer } from "./events.ts";
import { arranged, isAct, isControl, isParagraph, Line, type Way } from "./flow.ts";
import { exact, figure, gap, keep, missing, numeric, places, quantity, usualPlaces } from "./format.ts";
import { localDate } from "./library.ts";
import { charge } from "./limits.ts";
import { changes, type components as names } from "./names.ts";
import type { Body, Look, Node, Option, Side, Span } from "./nodes.ts";
import { contentText, type Handler, Props, plainText } from "./props.ts";
import { map, placed, scene } from "./space.ts";
import { useState, within } from "./state.ts";

/** What a person can do with a part, by the name of the event. The client's value is checked before a program gets it. */
export type Acts = Record<string, (value: unknown) => void>;

/** Where the parts of an answer go while it is drawn. */
export interface Page {
  add(id: string, node: Node, acts?: Acts): Body;
  /** Run a component of the program itself. */
  open(element: Element, path: string): unknown;
  /** Take note of a part that cannot be drawn. */
  fail(error: unknown): void;
}

const mostText = 20_000;
const leastDate = /^\d{4}-\d\d-\d\d$/;

/** A value of the part itself, for a control that the program gives none. It follows a value that changes later. */
function own(path: string, given: unknown): [unknown, (next: unknown) => void] {
  return within("@", () => {
    const [state, set] = useState({ given, value: given }, path);
    const held = state as { given: unknown; value: unknown };
    const value =
      Object.is(held.given, given) || JSON.stringify(held.given) === JSON.stringify(given)
        ? held.value
        : given;
    return [value, (next) => set({ given, value: next })];
  });
}

/**
 * The value of a control with what sets it: the program's own, or one that the part keeps itself. `told` is what the
 * program hears of a new value.
 */
function controlled(
  props: Props,
  path: string,
  names: string[],
  fallback: unknown,
  told = (next: unknown) => next,
): [unknown, (next: unknown) => void] {
  const change = props.handler(...changes);
  const given = props.held(...names);
  const [value, hold] =
    given !== undefined && change
      ? [given, undefined]
      : own(path, given ?? props.get("defaultvalue", "defaultchecked", "defaultopen", "initial") ?? fallback);
  const set = (next: unknown) => {
    hold?.(next);
    if (change) handle(props.element.props, () => change(told(next)));
  };
  if (
    props.flag("required") &&
    (value === undefined ||
      value === null ||
      value === "" ||
      value === false ||
      (typeof value === "number" && Number.isNaN(value)) ||
      (Array.isArray(value) && !value.length))
  )
    around.missing++;
  refer(props.get("ref"), {
    checked: value,
    get value() {
      return value;
    },
    set value(next) {
      set(next);
    },
  });
  return [value, set];
}

const sideOf = (word: string): Side | undefined =>
  /start|left|top|leading/.test(word)
    ? "start"
    : /end|right|bottom|trailing/.test(word)
      ? "end"
      : word.includes("center")
        ? "center"
        : undefined;

function gapOf(value: unknown): Look["gap"] {
  if (value === undefined) return;
  const amount = numeric(plainText(value).replace(/px$/, ""));
  if (Number.isFinite(amount)) {
    if (amount <= 0) return "none";
    // Small numbers count steps of a scale, and larger ones points.
    return amount <= 2 || (amount > 5 && amount <= 6)
      ? "small"
      : amount === 5 || amount > 16
        ? "large"
        : undefined;
  }
  const word = plainText(value).toLowerCase();
  if (word === "none") return "none";
  return /^(?:xs|sm|small|tight)$/.test(word)
    ? "small"
    : /^(?:lg|xl|\dxl|large|loose)$/.test(word)
      ? "large"
      : undefined;
}

/** A length in points, or a share of the space. */
function lengthOf(value: unknown): number | undefined {
  const text = plainText(value).trim();
  const amount = numeric(text.replace(/(?:px|pt|%)$/, ""));
  if (!(amount > 0)) return text === "full" ? 1 : undefined;
  return text.endsWith("%") ? Math.min(1, amount / 100) : Math.min(1_000, amount);
}

function lookOf(props: Props, act?: Handler): Look {
  const align = props.word("align") || props.word("textalign");
  const side = align === "stretch" ? "stretch" : sideOf(align);
  const justify = props.word("justify");
  const spread = /between|around|evenly/.test(justify) ? "between" : sideOf(justify);
  const color = props.color("background", "bg", "surface", "tint", "tone");
  // Grays and plain paint mean a quiet surface, which follows the appearance.
  const fill =
    color && /^(?:primary|secondary|tertiary|gray|white|black)$/.test(color)
      ? "surface"
      : color === "clear"
        ? undefined
        : color;
  const isBordered =
    (props.flag("border", "bordered", "outline") && props.word("border") !== "none") ||
    props.word("variant") === "outline";
  const padding = gapOf(props.get("padding", "p"));
  const width = lengthOf(props.get("width", "w"));
  const given = lengthOf(props.get("height", "h"));
  const height = given && given <= 1 && tall ? given * tall : given;
  const space = gapOf(props.get("gap", "spacing"));
  return {
    ...(space && { gap: space }),
    ...(side && { align: side }),
    ...(spread && { justify: spread }),
    ...(fill && { fill }),
    ...(isBordered && { isBordered }),
    // A thin box, such as the track of a bar, has no room around its content.
    ...((fill || isBordered || props.has("padding", "p")) &&
      padding !== "none" &&
      !(height && height > 1 && height < 32) && { isPadded: true }),
    ...(width && width !== 1 && { width }),
    ...(height && height > 1 && { height }),
    ...(act && { canTap: true }),
    ...(props.has("arialabel") && { label: props.text("arialabel") }),
  };
}

// Text

const marks: Record<string, [string, string]> = {
  strong: ["**", "**"],
  em: ["*", "*"],
  del: ["~~", "~~"],
  code: ["`", "`"],
  sub: ["", ""],
  sup: ["", ""],
};

const safeLink = (value: unknown) => {
  const url = plainText(value).trim();
  return /^(?:https?:\/\/|mailto:|tel:)[^\s<>]+$/i.test(url) ? url : undefined;
};

/** A tag inside a sentence as Markdown, or nothing when Markdown has no words for it. */
function markdown(element: Element): string | undefined {
  const type = meaning(String(element.type));
  const props = new Props(element);
  if (type === "br") return "\n";
  const inner = props.children.map((child) =>
    child instanceof Element ? markdown(child) : contentText(child),
  );
  if (inner.includes(undefined)) return;
  const words = inner.join("");
  const mark = marks[type];
  if (mark && words.trim() && !props.has("color", "size")) return mark[0] + words.trim() + mark[1];
  if (type === "link") {
    const url = safeLink(props.get("href", "url", "to"));
    return url ? `[${(words || url).replace(/[[\]]/g, "")}](${url})` : words;
  }
  return (type === "span" || type === "text") && !hasStyle(props) ? words : undefined;
}

/** Whether a tag styles its words. For a box, only what its words alone can have counts. */
const hasStyle = (props: Props, isBox = false) =>
  props.has(
    "color",
    "size",
    "weight",
    "textalign",
    "fontstyle",
    "italic",
    "bold",
    "underline",
    "strikethrough",
  ) ||
  (!isBox && props.has("align", "variant", "background", "bg"));

/** The styles that a tag adds to its words. */
function styleOf(type: string, props: Props): Partial<Span> {
  const weight = plainText(props.get("weight")).toLowerCase();
  const fill = props.color("background", "bg");
  const color = props.color("color", "tone");
  const isSmall = type === "caption" || sizeOf(props) === "small";
  return {
    ...((type === "strong" ||
      type === "badge" ||
      /bold|heavy|black|[6-9]00/.test(weight) ||
      props.flag("bold")) && { isBold: true }),
    ...((type === "em" || props.flag("italic") || props.word("fontstyle") === "italic") && {
      isItalic: true,
    }),
    ...((type === "del" || props.flag("strikethrough")) && { isStruck: true }),
    ...((type === "ins" || type === "u" || props.flag("underline")) && { isUnderlined: true }),
    ...(type === "code" && { isCode: true }),
    ...(isSmall && { isSmall }),
    ...(type === "mark" && { fill: "yellow" }),
    ...(fill && fill !== "clear" && { fill }),
    ...(type === "ins" && { color: "green" }),
    ...(type === "del" && { color: "red" }),
    ...(type === "caption" && { color: "secondary" }),
    ...(color && { color }),
  };
}

function spans(content: unknown, page: Page, style: Partial<Span> = {}): Span[] {
  return flatten(content, "", page.open).flatMap(({ value }): Span[] => {
    if (typeof value === "string") return [{ ...style, text: value.replace(/[ \t]*\n[ \t]*/g, " ") }];
    const type = meaning(String(value.type));
    const props = new Props(value);
    if (type === "br") return [{ ...style, text: "\n" }];
    const added = { ...style, ...styleOf(type, props) };
    if (type === "icon") {
      const icon = props.text("name", "icon", "symbol") || contentText(props.children).trim();
      return icon ? [{ ...added, text: "", icon }] : [];
    }
    if (type === "link") {
      const link = safeLink(props.get("href", "url", "to"));
      return spans(props.children, page, { ...added, ...(link && { link }) });
    }
    return spans(props.children, page, added);
  });
}

/** Neighbors of one style become one, and the ends lose their space. */
function joined(parts: Span[]): Span[] {
  const result: Span[] = [];
  for (const part of parts) {
    const last = result.at(-1);
    const isSame = last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...part, text: "" });
    if (isSame && !part.icon) last.text += part.text;
    else if (part.text || part.icon) result.push({ ...part });
  }
  const [first] = result;
  const last = result.at(-1);
  if (first) first.text = first.text.trimStart();
  if (last) last.text = last.text.trimEnd();
  return result.filter(({ text, icon }) => text || icon);
}

const sizeOf = (props: Props): "small" | "large" | "huge" | undefined => {
  const size = props.get("size", "variant", "textsize");
  const amount = numeric(plainText(size).replace(/(?:px|pt)$/, ""));
  if (Number.isFinite(amount))
    return amount <= 12 ? "small" : amount >= 24 ? "huge" : amount >= 18 ? "large" : undefined;
  const word = plainText(size).toLowerCase();
  if (/^(?:xs|sm|small|caption|footnote|tiny|overline)/.test(word)) return "small";
  if (/^(?:\dxl|huge|display|largetitle|title1|hero)/.test(word)) return "huge";
  return /^(?:lg|xl|large|title|headline|heading)/.test(word) ? "large" : undefined;
};

/** Markdown without the empty lines around it. */
const block = (text: string) => text.replace(/^(?:[ \t]*\n)+/, "").trimEnd();

/** The paragraphs of a text, each with the empty lines before it. Those inside a block of code belong to the code. */
function split(text: string): { text: string; gap: string }[] {
  const pieces: { text: string; gap: string }[] = [];
  const breaks = /(?<=^|\n)[ \t]*(`{3,}|~{3,})[\s\S]*?(?:\n[ \t]*\1|$)|\n(?:[ \t]*\n)+/g;
  let from = 0;
  let before = "";
  for (const found of text.matchAll(breaks)) {
    if (found[1]) continue;
    pieces.push({ text: text.slice(from, found.index), gap: before });
    [before] = found;
    from = found.index + before.length;
  }
  return [...pieces, { text: text.slice(from), gap: before }];
}

const isStructured = (text: string) => /^\s*(?:[-*+] |\d+[.)] |#{1,6} |> |\|)/m.test(text);

/** Texts and the small tags between them, as paragraphs. */
function paragraphs(run: Placed[], page: Page): Body {
  interface Paragraph {
    parts: (string | Element)[];
    path: string;
    /** The empty lines before it. */
    gap: string;
  }
  const all: Paragraph[] = [];
  for (const { value, path } of run) {
    const pieces = typeof value === "string" ? split(value) : [{ text: value, gap: "" }];
    for (const [index, { text, gap: before }] of pieces.entries()) {
      if (!all.length || index)
        all.push({ parts: [], path: index ? `${path}.p${index}` : path, gap: before });
      all.at(-1)?.parts.push(text);
    }
  }
  const ids: Body = [];
  let text = "";
  let start = "";
  const flush = () => {
    const words = block(text).replace(/^ {1,3}(?=\S.*$)/, "");
    text = "";
    if (!words) return;
    if (words.length > mostText) charge(Number.POSITIVE_INFINITY);
    ids.push(...page.add(start, { kind: "text", text: words }));
  };
  for (const { parts, path, gap: before } of all) {
    const tags = parts.filter((part): part is Element => part instanceof Element);
    const words = parts.filter((part) => typeof part === "string").join("");
    if (tags.length && !words.trim() && !(tags.length > 1 && tags.every((tag) => isMark(tag)))) {
      flush();
      const isColumn = tags.every((tag) => isParagraph(tag));
      const inside = tags.flatMap((tag, index) =>
        draw(tag, tags.length > 1 ? `${path}.r${index}` : path, page),
      );
      ids.push(
        ...(isColumn || inside.length < 2 ? inside : page.add(`${path}.r`, { kind: "row", body: inside })),
      );
      continue;
    }
    const written = parts.map((part) => (typeof part === "string" ? part : markdown(part)));
    if (!written.includes(undefined) || isStructured(words)) {
      if (!text) start = path;
      else text += before;
      text += parts
        .map((part, index) => written[index] ?? (part instanceof Element ? emphasized(part) : part))
        .join("");
      continue;
    }
    flush();
    const sentence = joined(parts.flatMap((part) => spans(part, page)));
    if (sentence.length) ids.push(...page.add(path, { kind: "words", spans: sentence }));
  }
  flush();
  return ids;
}

/** Whether a tag only marks some words of a sentence. */
const isMark = (element: Element) => {
  const type = meaning(String(element.type));
  return isInline(type) && !isParagraph(element) && !["badge", "icon", "link"].includes(type);
};

const emphasized = (element: Element) => {
  const words = contentText(element).trim();
  return words && `**${words}**`;
};

/** The parts of any content, one under another or as their tag arranges them. */
export const body = (content: unknown, path: string, page: Page, way: Way = "page"): Body =>
  laid(flatten(content, path, page.open), page, way);

function laid(all: Placed[], page: Page, way: Way = "page"): Body {
  const ids: Body = [];
  let run: Placed[] = [];
  const flush = () => {
    if (run.length) ids.push(...paragraphs(run, page));
    run = [];
  };
  for (const placed of arranged(all, way, page.open)) {
    if (placed instanceof Line) {
      flush();
      ids.push(...line(placed, page));
      continue;
    }
    const { value } = placed;
    // Things that stand side by side stay apart, while a sentence runs through its small tags.
    const isApart = way !== "page" && way !== "entry";
    const isPart = value instanceof Element && (isApart || !isInline(String(value.type)));
    if (!isPart) run.push(placed);
    else {
      flush();
      const inside = draw(value, placed.path, page);
      const flex = plainText(new Props(value).get("flex", "flexgrow", "grow"));
      const isFilling = way === "row" && Number.parseFloat(flex) > 0;
      ids.push(
        ...(isFilling && inside.length
          ? page.add(`${placed.path}.f`, { kind: "box", body: inside, isFilling })
          : inside),
      );
    }
  }
  flush();
  return ids;
}

/** The height of the box around the parts that are being drawn, which theirs can be a share of. */
let tall: number | undefined;
function inside<Result>(height: number | undefined, run: () => Result) {
  const outer = tall;
  tall = height;
  try {
    return run();
  } finally {
    tall = outer;
  }
}

/** Words and buttons side by side. What does not fit begins a new line. */
function line({ parts, isSpread, isLabeled }: Line, page: Page): Body {
  const ids: Body = [];
  const start = parts[0]?.path ?? "";
  let words: Placed[] = [];
  let hasSpace = !isSpread;
  const say = () => {
    if (words.length) ids.push(...paragraphs(words, page));
    words = [];
  };
  for (const part of parts) {
    const { value, path } = part;
    if (typeof value === "string") words.push({ value: words.length ? value : value.trimStart(), path });
    else if (isInline(String(value.type))) words.push(part);
    else {
      say();
      if (ids.length && !hasSpace) {
        ids.push(...page.add(`${start}.s`, { kind: "spacer" }));
        hasSpace = true;
      }
      ids.push(...draw(value, path, page));
    }
  }
  say();
  // The label of a field stands above it, and the buttons beside the field itself.
  const align = isLabeled && { align: "end" as const };
  return ids.length > 1 ? page.add(`${start}.r`, { kind: "row", body: ids, wraps: true, ...align }) : ids;
}

// Components

type Draw = (props: Props, path: string, page: Page) => Body;

const box =
  (kind: "box" | "row"): Draw =>
  (props, path, page) => {
    const display = props.word("display");
    if (display === "none") return [];
    if (display.endsWith("grid") && props.has("columns")) return grid(props, path, page);
    const act = props.handler("onclick", "onpress", "ontap");
    const direction = props.word("direction") || props.word("orientation") || props.word("axis");
    const isColumn =
      /column|vertical/.test(direction) ||
      /^(?:column|vstack|stack)$/.test(props.tag) ||
      display.endsWith("grid");
    const isRow =
      !isColumn && (kind === "row" || /row|horizontal/.test(direction) || display.endsWith("flex"));
    const { justify, align, ...look } = lookOf(props, act);
    const placed = flatten(props.children, path, page.open);
    // A box with nothing but words can style them, as a paragraph does.
    const isText =
      !isRow &&
      hasStyle(props, true) &&
      placed.every(({ value }) => typeof value === "string" || isInline(String(value.type)));
    const content = isText
      ? styled(placed, `${path}.t`, page, props)
      : inside(look.height, () => laid(placed, page, isRow ? "row" : isColumn ? "column" : "page"));
    const places = {
      ...(align && !isText && { align }),
      ...(justify && (isRow || justify !== "between") && { justify }),
    };
    const isPlain = !isRow && !Object.keys({ ...look, ...places }).length;
    if (!content.length) {
      // Without words a colored box is a sign itself, such as a swatch or a bar.
      const fill = paint(props.get("background", "bg"));
      const { isPadded: _, ...shape } = look;
      return fill && fill !== "clear"
        ? page.add(path, { kind: "box", body: [], ...shape, fill }, tap(act))
        : [];
    }
    // A plain column of one part is that part.
    if (isPlain && content.length === 1) return content;
    return page.add(path, { kind: isRow ? "row" : "box", body: content, ...look, ...places }, tap(act));
  };

const tap = (act: Handler | undefined, props?: Props): Acts | undefined =>
  act && { click: () => handle(props?.element.props ?? {}, () => act()) };

interface Form {
  /** What happens when a person sends it. */
  send?: Handler;
  /** The fields that still need a value for that. */
  missing: number;
}
/** The form around the parts that are being drawn. */
let around: Form = { missing: 0 };

const form: Draw = (props, path, page) => {
  const outer = around;
  const act = props.handler("onsubmit", "action");
  const own_: Form = { missing: 0 };
  own_.send = act ? () => own_.missing || act() : outer.send;
  around = own_;
  try {
    return box("box")(props, path, page);
  } finally {
    around = outer;
  }
};

/** Two answers to one event, as a button of a form can have them. */
const both = (first: Handler | undefined, second: Handler | undefined): Handler | undefined =>
  first && second
    ? (...values) => {
        first(...values);
        second(...values);
      }
    : (first ?? second);

const text: Draw = (props, path, page) => {
  const type = meaning(String(props.element.type));
  const content =
    props.has("text", "value", "content") && !props.children.length
      ? [props.get("text", "value", "content")]
      : props.children;
  const placed = flatten(content, path, page.open);
  if (placed.some(({ value }) => value instanceof Element && !isInline(String(value.type))))
    return laid(placed, page);
  if (!hasStyle(props) && ["text", "span"].includes(type)) return paragraphs(placed, page);
  return styled(placed, path, page, props);
};

/** Words in the style of the tag around them. */
function styled(content: Placed[], path: string, page: Page, props: Props): Body {
  const type = meaning(String(props.element.type));
  const size = type === "caption" ? "small" : sizeOf(props);
  const align = sideOf(props.word("textalign") || props.word("align"));
  const { isSmall: _, fill, ...style } = styleOf(type, props);
  const words = joined(
    spans(
      content.map(({ value }) => value),
      page,
      // The background of a box is its own.
      { ...style, ...(fill && isInline(type) && { fill }) },
    ),
  );
  return words.length
    ? page.add(path, {
        kind: "words",
        spans: words,
        ...(size && { size }),
        ...(align && align !== "start" && { align }),
      })
    : [];
}

const title: Draw = (props, path, page) => {
  const given = props.children.length ? props.children : [props.get("text", "title", "value")];
  const level = Math.min(
    6,
    Math.max(1, Math.round(props.number("level", Number(/^h([1-6])$/.exec(props.tag)?.[1] ?? 3)))),
  );
  const parts = given.map((part) => (part instanceof Element ? markdown(part) : contentText(part)));
  const words = parts.join("").replace(/\s+/g, " ").trim();
  const isPlain = !parts.includes(undefined) && !props.has("color", "align", "textalign");
  if (isPlain) return words ? page.add(path, { kind: "text", text: `${"#".repeat(level)} ${words}` }) : [];
  const align = sideOf(props.word("textalign") || props.word("align"));
  const color = props.color("color");
  const spanned = joined(spans(given, page, { isBold: true, ...(color && { color }) }));
  return spanned.length
    ? page.add(path, {
        kind: "words",
        spans: spanned,
        size: level < 3 ? "huge" : "large",
        ...(align && { align }),
      })
    : [];
};

const code: Draw = (props, path, page) => {
  const words = contentText(props.children).replace(/^\n+|\s+$/g, "");
  if (!words) return [];
  const isBlock = words.includes("\n") || props.tag === "pre" || props.tag === "codeblock";
  const fence = "`".repeat(Math.max(3, ...[...words.matchAll(/`+/g)].map(([found]) => found.length + 1)));
  const language = props.text("language", "lang").replace(/\W/g, "");
  return page.add(path, {
    kind: "text",
    text: isBlock ? `${fence}${language}\n${words}\n${fence}` : `\`${words}\``,
  });
};

const quote: Draw = (props, path, page) => {
  const words = block(contentText(props.children));
  return words ? page.add(path, { kind: "text", text: words.replace(/^/gm, "> ") }) : [];
};

const grid: Draw = (props, path, page) => {
  const content = body(props.children, path, page, "grid");
  const given = props.get("columns", "cols");
  const template = plainText(given);
  const [, repeated, each] = /repeat\(\s*(\d+)\s*,\s*([^)]*)/.exec(template) ?? [];
  const lengths = repeated ? Array(Math.min(12, Number(repeated))).fill(each) : template.trim().split(/\s+/);
  const count = numeric(given) || (repeated || /fr|px|auto/.test(template) ? lengths.length : 0);
  // Columns of a certain width, as on a board, do not spread over the whole line.
  const widths = lengths.map((length) => Number(/^([\d.]+)px$/.exec(length)?.[1]));
  const width = widths.reduce((total, next) => total + next, (widths.length - 1) * 12);
  if (!content.length) return [];
  return page.add(path, {
    kind: "grid",
    body: content,
    ...(count >= 1 && { columns: Math.min(12, Math.round(count)) }),
    ...(width > 1 && { width }),
    ...lookOf(props),
  });
};

const card: Draw = (props, path, page) => {
  const act = props.handler("onclick", "onpress", "ontap");
  const legend = props.children.find(
    (child) => child instanceof Element && plainName(String(child.type)) === "legend",
  );
  const parts = props.children.filter((child) => child !== legend);
  const { fill: tint, isPadded: _, isBordered: __, ...look } = lookOf(props, act);
  const fill =
    tint === "surface"
      ? undefined
      : (tint ??
        (props.tag === "alert" || props.tag === "callout"
          ? (systemColor(props.get("variant", "type", "status")) ?? "blue")
          : undefined));
  const note = props.text("subtitle", "description", "note", "footer", "footnote");
  const content = body(parts, path, page);
  const heading = props.text("title", "label", "heading", "name", "legend") || contentText(legend).trim();
  if (!content.length && !heading) return [];
  return page.add(
    path,
    { kind: "card", title: heading, body: content, ...(note && { note }), ...(fill && { fill }), ...look },
    tap(act),
  );
};

const list: Draw = (props, path, page) => {
  const isNumbered =
    props.tag === "ol" ||
    props.tag === "orderedlist" ||
    props.tag === "steps" ||
    props.flag("ordered", "numbered");
  const given = props.get("items", "data");
  const content =
    Array.isArray(given) && !props.children.length
      ? given.map(
          (entry) =>
            new Element(
              "item",
              typeof entry === "object" && entry && !(entry instanceof Element)
                ? (entry as Record<string, unknown>)
                : {},
              typeof entry === "object" && entry && !(entry instanceof Element) ? [] : [entry],
            ),
        )
      : props.children;
  const placed = flatten(content, path, page.open).filter(
    ({ value }) => value instanceof Element || value.trim(),
  );
  const isSimple = placed.every(({ value }) => {
    if (!(value instanceof Element)) return true;
    const item = new Props(value);
    if (
      meaning(String(value.type)) !== "item" ||
      item.has("onclick", "onpress", "ontap", "icon", "trailing", "leading", "value", "image")
    )
      return false;
    return flatten(item.children, "", page.open).every(
      ({ value: part }) => typeof part === "string" || markdown(part) !== undefined,
    );
  });
  if (!placed.length) return [];
  if (isSimple) {
    const lines = placed.map(({ value }, index) => {
      const item = value instanceof Element ? new Props(value) : undefined;
      const words = item
        ? item.children
            .map((part) => (part instanceof Element ? (markdown(part) ?? "") : contentText(part)))
            .join("")
        : String(value);
      const [heading, note] = [
        item?.text("title", "label", "text", "name") ?? "",
        item?.text("description", "subtitle", "detail", "note") ?? "",
      ];
      const line = [heading && (note || words.trim()) ? `**${heading}**` : heading, note, block(words)]
        .filter(Boolean)
        .join(": ");
      return `${isNumbered ? `${index + 1}.` : "-"} ${line.replaceAll("\n", "\n  ")}`;
    });
    return page.add(path, { kind: "text", text: lines.join("\n") });
  }
  const rows = placed.flatMap(({ value, path: id }) =>
    value instanceof Element ? draw(value, id, page) : body(value, id, page),
  );
  return rows.length ? page.add(path, { kind: "list", body: rows, ...(isNumbered && { isNumbered }) }) : [];
};

/** A row of a list: what leads it, its words, and what trails it. */
const item: Draw = (props, path, page) => {
  const act = props.handler("onclick", "onpress", "ontap");
  const icon = props.get("icon", "leading", "image");
  const lead =
    icon === undefined
      ? []
      : typeof icon === "string"
        ? page.add(`${path}.i`, { kind: "icon", name: icon })
        : body(icon, `${path}.i`, page);
  const heading = props.text("title", "label", "text", "name");
  const note = props.text("description", "subtitle", "detail", "note");
  const words = [
    ...(heading ? page.add(`${path}.t`, { kind: "text", text: heading }) : []),
    ...(note
      ? page.add(`${path}.n`, { kind: "words", spans: [{ text: note, color: "secondary" }], size: "small" })
      : []),
    ...body(props.children, path, page, "entry"),
  ];
  const trailing = props.get("trailing", "value", "accessory");
  const trail = trailing === undefined ? [] : body(trailing, `${path}.v`, page);
  const main =
    words.length > 1 && (lead.length || trail.length)
      ? page.add(`${path}.b`, { kind: "box", body: words, gap: "small" })
      : words;
  if (!lead.length && !trail.length && !act)
    return main.length > 1 ? page.add(path, { kind: "box", body: main }) : main;
  return page.add(
    path,
    {
      kind: "row",
      body: [...lead, ...main, ...trail],
      ...(trail.length && { justify: "between" }),
      ...(act && { canTap: true }),
    },
    tap(act),
  );
};

const badge: Draw = (props, path, page) => {
  const words = props.text("text", "label", "value") || contentText(props.children).trim();
  const color = props.color("color", "tone", "variant", "background", "status", "intent");
  const icon = iconOf(props);
  return words
    ? page.add(path, {
        kind: "badge",
        text: words,
        ...(color && !/^(?:primary|clear|surface)$/.test(color) && { color }),
        ...(icon && { icon }),
      })
    : [];
};

/** What an icon library calls a picture that nothing here draws, as in `<TrashIcon />`, `<Trash2 />` or `<FaTrash />`. */
function pictured({ type, children }: Element): string {
  if (typeof type !== "string" || !/^[A-Z]/.test(type) || children.length || isKnown(type)) return "";
  const name = type.replace(/^(?:Ai|Bi|Bs|Fa|Fi|Hi|Io|Lu|Md|Ri|Tb)(?=[A-Z])|(?:\d|Icon)+$/g, "");
  return name.replace(/(?<=[a-z])(?=[A-Z])/g, ".").toLowerCase();
}

/** The icon beside the words of a part. */
function iconOf(props: Props) {
  const given = props.get("icon", "lefticon", "starticon", "leadingicon");
  if (typeof given === "string") return given.trim();
  for (const part of [given, ...props.children]) {
    if (!(part instanceof Element)) continue;
    if (meaning(String(part.type)) === "icon")
      return new Props(part).text("name", "icon", "symbol") || contentText(part.children).trim();
    const name = pictured(part);
    if (name) return name;
  }
  return;
}

const icon: Draw = (props, path, page) => {
  const name = props.text("name", "icon", "symbol") || contentText(props.children).trim();
  const color = props.color("color", "tone");
  const size = sizeOf(props);
  const label = props.text("label", "arialabel", "title");
  return name
    ? page.add(path, {
        kind: "icon",
        name,
        ...(color && color !== "primary" && { color }),
        ...(size && { size }),
        ...(label && { label }),
      })
    : [];
};

const link: Draw = (props, path, page) => {
  const url = safeLink(props.get("href", "url", "to"));
  const words = contentText(props.children).trim() || props.text("title", "label", "text");
  const act = props.handler("onclick", "onpress");
  if (!url)
    return act
      ? page.add(path, { kind: "button", label: words, look: "plain" }, tap(act))
      : words
        ? page.add(path, { kind: "text", text: words })
        : [];
  return page.add(path, { kind: "link", text: words || url.replace(/^https?:\/\/(?:www\.)?/, ""), url });
};

const stat: Draw = (props, path, page) => {
  const given =
    props.get("value", "amount", "number") ?? (props.children.length ? props.children : undefined);
  const value =
    typeof given === "number" || !props.children.length
      ? props.amount(given, (amount) => figure(amount))
      : quantity(contentText(given).trim(), props.text("unit"));
  const note = props.text(
    "note",
    "description",
    "caption",
    "sub",
    "subtitle",
    "helptext",
    "detail",
    "change",
    "delta",
  );
  const trend = props.word("trend") || props.word("direction");
  const color = props.color("color", "tone");
  const mark = iconOf(props);
  return page.add(path, {
    kind: "stat",
    label: props.text("label", "title", "name"),
    value,
    ...(note && { note }),
    ...((trend === "up" || trend === "down") && { trend }),
    ...(color && color !== "primary" && { color }),
    ...(mark && { icon: mark }),
  });
};

const progress: Draw = (props, path, page) => {
  const amount = numeric(props.get("value", "progress", "percent", "current") ?? Number.NaN);
  const unit = props.text("unit");
  // The scale stays while the value changes, so it follows from the value that the answer starts with.
  const [start] = own(`${path}#`, amount);
  const guess = unit !== "%" && numeric(start) <= 1 && !props.has("percent") ? 1 : 100;
  const whole = props.number("max", props.number("total", guess));
  const share = amount / whole;
  const percent = Number.isNaN(share) ? gap : `${figure(Math.min(1, Math.max(0, share)) * 100, 0)}%`;
  const format = props.handler("format", "formatter");
  const color = props.color("color", "tone");
  const words = format
    ? plainText(format(amount))
    : !unit || unit === "%"
      ? percent
      : `${figure(amount)} / ${quantity(figure(whole), unit)}`;
  return page.add(path, {
    kind: "progress",
    label: props.label(),
    value: words,
    share: Math.min(1, Math.max(0, share)) || 0,
    ...((props.flag("ring", "circular") ||
      /ring|circ|gauge/.test(props.tag + props.word("variant") + props.word("type"))) && { isRing: true }),
    ...(color && color !== "primary" && { color }),
  });
};

/** What stands for a chart or a table whose data cannot be worked out. */
const nothingIn = (label: string): Node => ({ kind: "stat", label, value: gap });

const select = (act: Handler | undefined, count: number, row: (index: number) => unknown): Acts | undefined =>
  act && {
    select(value) {
      const index = Math.round(numeric(value));
      if (index >= 0 && index < count) act(index, row(index));
    },
  };

const plot: Draw = (props, path, page) => {
  const found = chart(props, page.open);
  const name = props.text("title", "label", "arialabel");
  if (!found) return page.add(path, nothingIn(name));
  if (!found.series.length) return found.labels.length ? page.add(path, nothingIn(name)) : [];
  const act = props.handler("onselect", "onclick", "onchange", "onpointclick", "onvaluechange");
  const data = props.get("data", "rows", "values");
  return page.add(
    path,
    { kind: "chart", ...found, ...(act && { canSelect: true }) },
    select(act, found.labels.length, (index) => (Array.isArray(data) ? data[index] : found.labels[index])),
  );
};

/** Whether a person can do something with a part or with what is inside it. */
const isUsed = (value: unknown): boolean =>
  value instanceof Element && (value.children.some(isUsed) || isAct(value) || isControl(value));

/** A table with something to use in it is a list of its rows, because a native table holds only words. */
function entriesOf(lines: TableLine[], path: string, page: Page): Body {
  const names = lines.find(({ isHead }) => isHead)?.cells.map(wordsOf) ?? [];
  const rows = lines.flatMap(({ path: at, cells, isHead }) => {
    if (isHead) return [];
    const ids = cells.flatMap((cell, index) => {
      const name = index && !cell.every(({ value }) => isAct(value)) ? names[index] : "";
      const label = new Element("span", { color: "secondary" }, [`${name} `]);
      return laid(name ? [{ value: label, path: `${at}.${index}.h` }, ...cell] : cell, page);
    });
    return ids.length ? page.add(at, { kind: "row", body: ids, wraps: true }) : [];
  });
  return rows.length ? page.add(path, { kind: "list", body: rows }) : [];
}

const sheet: Draw = (props, path, page) => {
  const lines = props.has("data", "rows", "items") ? [] : tableLines(props.children, path, page.open);
  if (lines.some(({ cells }) => cells.some((cell) => cell.some(({ value }) => isUsed(value)))))
    return entriesOf(lines, path, page);
  const found = table(props, page.open);
  if (!found) {
    // A table that says nothing about its data has none, rather than data that cannot be worked out.
    const isGiven =
      props.children.length || ["data", "rows", "items"].some((name) => name in props.element.props);
    return isGiven ? page.add(path, nothingIn(props.text("title", "label"))) : [];
  }
  if (!found.head.length) return [];
  const act = props.handler("onselect", "onrowclick", "onclick");
  const data = props.get("data", "rows", "items");
  const name = props.text("title", "caption");
  const heading = name ? page.add(`${path}.t`, { kind: "text", text: `**${name}**` }) : [];
  return [
    ...heading,
    ...page.add(
      path,
      { kind: "table", ...found, ...(act && { canSelect: true }) },
      select(act, found.rows.length, (index) => (Array.isArray(data) ? data[index] : found.rows[index])),
    ),
  ];
};

const picture: Draw = (props, path, page) => {
  const { view, shapes, taps, title: name } = drawing(props.element, page.open);
  const label = props.text("arialabel", "label", "title", "alt") || name;
  if (!shapes.length) return [];
  const act = props.handler("onclick", "ontap", "onpress");
  const drag = props.handler("ondrag", "onpan", "onpointermove");
  const acts: Acts = {};
  const point = (value: unknown) => {
    const [x, y] = Array.isArray(value) ? value.map(numeric) : [];
    const [left = 0, top = 0, width = 0, height = 0] = view;
    return x === undefined || y === undefined || !Number.isFinite(x + y)
      ? undefined
      : [Math.min(left + width, Math.max(left, x)), Math.min(top + height, Math.max(top, y))];
  };
  if (act) acts.click = (value) => void act(...(point(value) ?? []));
  if (drag)
    acts.drag = (value) => {
      const at = point(value);
      if (at) drag(...at);
    };
  acts.shape = (value) => void taps.get(plainText(value))?.();
  const height = lengthOf(props.get("height"));
  return page.add(
    path,
    {
      kind: "drawing",
      label,
      view,
      shapes,
      ...(act && { canTap: true }),
      ...(drag && { canDrag: true }),
      ...(height && height > 1 && !props.has("viewbox") && { height }),
    },
    act || drag || taps.size ? acts : undefined,
  );
};

const image: Draw = (props, path, page) => {
  // An address of the program's own would tell its server about the reader, so words are all that a picture has.
  const label =
    props.text("alt", "label", "arialabel", "title", "name") || contentText(props.children).trim();
  const query = (props.text("query", "search", "q") || label).slice(0, 200);
  if (!query) return [];
  const caption = props.text("caption", "description", "credit");
  const [width, height] = [lengthOf(props.get("width", "size")), lengthOf(props.get("height"))];
  const [, wide = "", high = "1"] =
    /^([\d.]+)(?:\s*[/:]\s*([\d.]+))?$/.exec(plainText(props.get("ratio", "aspect", "aspectratio")).trim()) ??
    [];
  const ratio =
    Number(wide) / Number(high) || (width && height && width > 1 && height > 1 ? width / height : 0);
  return page.add(path, {
    kind: "image",
    query,
    label: label || query,
    ...(caption && { caption }),
    ...(ratio > 0 && { ratio: Math.min(4, Math.max(0.25, ratio)) }),
    ...(width && width > 1 && width <= 160 && { width }),
    ...((/full|circle/.test(props.word("radius") + props.word("rounded") + props.word("shape")) ||
      props.tag === "avatar") && { isRound: true }),
  });
};

const gallery: Draw = (props, path, page) => {
  const given = props.get("images", "items", "queries");
  const content =
    Array.isArray(given) && !props.children.length
      ? given.map((entry) =>
          entry instanceof Element
            ? entry
            : new Element(
                "image",
                typeof entry === "object" && entry ? (entry as Record<string, unknown>) : { query: entry },
                [],
              ),
        )
      : props.children;
  const parts = body(content, path, page, "grid");
  return parts.length > 1 ? page.add(path, { kind: "gallery", body: parts }) : parts;
};

const button: Draw = (props, path, page) => {
  const type = props.word("type");
  const pressed = props.handler("onclick", "onpress", "ontap", "action", "onselect");
  // As on a page, a button of a form sends it unless it says something else.
  const isSending = type === "submit" || (!pressed && !type);
  const act = isSending ? both(pressed, around.send) : pressed;
  if (!act && props.has("href", "url", "to")) return link(props, path, page);
  const mark = iconOf(props);
  const placed = flatten(props.children, path, page.open);
  if (
    placed.some(({ value }) => value instanceof Element && !isInline(String(value.type)) && !pictured(value))
  )
    return box("box")(props, path, page);
  const words = contentText(props.children).trim();
  const name = props.text("label", "title", "text", "arialabel");
  // Without words a colored button is a sign itself, and one whose words are empty for now keeps its place.
  const isEmpty = !words && !mark && !!act && (props.children.length > 0 || !name);
  if (isEmpty && props.has("background", "bg")) return box("box")(props, path, page);
  const label = words || (isEmpty ? "" : name);
  if (!label && !mark && !isEmpty) return [];
  const variant = ["variant", "type", "color", "tone", "role", "intent"]
    .map((key) => props.word(key))
    .join(" ");
  const isStrong =
    /primary|prominent|solid|filled|accent/.test(variant) ||
    props.flag("primary", "ariapressed", "ariaselected", "ariacurrent") ||
    !/^(?:clear|surface|secondary|tertiary|gray|white)?$/.test(props.color("background", "bg") ?? "");
  const isDisabled = props.flag("disabled", "isdisabled") || !act || (isSending && around.missing > 0);
  const [width, height] = [lengthOf(props.get("width", "w")), lengthOf(props.get("height", "h"))];
  return page.add(
    path,
    {
      kind: "button",
      label,
      ...(mark && { icon: mark }),
      ...(isEmpty && name && { about: name }),
      ...(isStrong
        ? { look: "prominent" as const }
        : /ghost|plain|link|text/.test(variant)
          ? { look: "plain" as const }
          : {}),
      ...(/destructive|danger|error|red/.test(variant) && { isDestructive: true }),
      ...(isDisabled && { isDisabled }),
      ...(width && width > 1 && { width }),
      ...(height && height > 1 && { height }),
    },
    isDisabled ? undefined : tap(act, props),
  );
};

const scale =
  (kind: "slider" | "stepper"): Draw =>
  (props, path, page) => {
    const low = props.number("min", props.number("from", 0));
    const high = props.number("max", props.number("to", Math.max(100, low + 1)));
    const [value, set] = controlled(props, path, ["value", "checked"], low);
    const span = high - low;
    const given = props.number("step", 0);
    const isWhole = kind === "stepper" && Number.isInteger(low) && Number.isInteger(high);
    // A native slider refuses a step that is longer than its scale.
    const step = Math.min(span, given > 0 ? given : isWhole || span >= 10 ? 1 : span >= 1 ? 0.1 : 0.01);
    const amount = numeric(Array.isArray(value) ? value[0] : (value ?? low));
    if (!(span > 0 && Number.isFinite(span) && Number.isFinite(amount))) return [];
    const isDisabled = props.flag("disabled", "isdisabled", "readonly");
    const snap = (next: number) => {
      const near = Math.min(
        high,
        low + Math.round((Math.min(high, Math.max(low, next)) - low) / step) * step,
      );
      // Repeated fractional steps gather a binary remainder that nobody should see or compare.
      return keep(Number(near.toPrecision(12)));
    };
    return page.add(
      path,
      {
        kind,
        label: props.label(),
        text: props.flag("issaid")
          ? ""
          : props.amount(amount, (number) =>
              exact(number, Math.max(usualPlaces, places(step), places(low)), true),
            ),
        value: amount,
        low,
        high,
        step,
        ...(isDisabled && { isDisabled }),
      },
      isDisabled
        ? undefined
        : {
            change(next) {
              const number = numeric(next);
              if (Number.isFinite(number)) set(snap(number));
            },
          },
    );
  };

const toggle: Draw = (props, path, page) => {
  // On a page the value of a box to tick is what it stands for, not whether it has its mark.
  const isInput = props.tag === "input";
  const stands = isInput ? props.get("value") : undefined;
  const [value, set] = controlled(
    props,
    path,
    isInput ? ["checked"] : ["checked", "value", "on", "pressed", "selected", "active"],
    false,
    (next) => (stands !== undefined && props.word("type") === "radio" ? stands : next),
  );
  if (value === missing) return [];
  const isDisabled = props.flag("disabled", "isdisabled", "readonly");
  return page.add(
    path,
    {
      kind: "toggle",
      label: contentText(props.children).trim() || props.label(),
      isOn: !!value && value !== "false",
      ...(/check|input/.test(props.tag) && { isCheckbox: true }),
      ...(isDisabled && { isDisabled }),
    },
    isDisabled ? undefined : { change: (next) => set(next === true) },
  );
};

interface Choice extends Option {
  value: unknown;
}

function choiceOf(entry: unknown): Choice {
  if (entry instanceof Element) {
    const props = new Props(entry);
    const words = contentText(props.children).trim() || props.text("label", "title", "text");
    const mark = iconOf(props);
    return { label: words, value: props.get("value", "key", "id") ?? words, ...(mark && { icon: mark }) };
  }
  if (typeof entry !== "object" || !entry) return { label: plainText(entry), value: entry };
  if (Array.isArray(entry)) return { label: plainText(entry[1] ?? entry[0]), value: entry[0] };
  const fields = entry as Record<string, unknown>;
  const label = ["label", "name", "title", "text"]
    .map((name) => fields[name])
    .find((found) => found !== undefined && found !== null);
  const key = ["value", "key", "id"].find((name) => Object.hasOwn(fields, name));
  const value = key ? fields[key] : label;
  return {
    label: plainText(label ?? value),
    value,
    ...(typeof fields.icon === "string" && { icon: fields.icon }),
  };
}

const alike = (left: unknown, right: unknown) =>
  Object.is(left, right) ||
  (typeof left === "object" && left !== null && JSON.stringify(left) === JSON.stringify(right)) ||
  (typeof left !== typeof right && plainText(left) !== "" && plainText(left) === plainText(right));

/** The entries of a choice, which can stand in groups and in whatever a library puts around them. */
const entries = (content: unknown, page: Page): Element[] =>
  flatten(content, "", page.open).flatMap(({ value }): Element[] => {
    if (!(value instanceof Element)) return [];
    if (["option", "item"].includes(meaning(String(value.type))) || new Props(value).has("value"))
      return [value];
    const inside = entries(value.children, page);
    const [only] = inside;
    // The button of an entry has the words beside it.
    const isBare = only && inside.length === 1 && !new Props(only).label();
    return isBare ? [new Element("option", { value: new Props(only).get("value") }, value.children)] : inside;
  });

const picker: Draw = (props, path, page) => {
  const given = props.get("options", "items", "choices", "data", "values");
  const inner = flatten(props.children, "", page.open).flatMap(({ value }) =>
    value instanceof Element ? [value] : [],
  );
  const found = Array.isArray(given) ? given : entries(props.children, page);
  const options = (
    found.length ? found : inner.filter((entry) => meaning(String(entry.type)) !== "text")
  ).map(choiceOf);
  if (!options.length) return [];
  if (options.length > 500) charge(Number.POSITIVE_INFINITY);
  const isMultiple = props.flag("multiple", "multi", "multiselect");
  const [value, set] = controlled(
    props,
    path,
    ["value", "selected", "checked"],
    isMultiple ? [] : options[0]?.value,
  );
  const chosen = isMultiple ? (Array.isArray(value) ? value : []) : [value];
  const selected = [...options.keys()].filter((index) =>
    chosen.some((entry) => alike(options[index]?.value, entry)),
  );
  const isChoice = ({ value: entry }: Choice) => entry !== null && entry !== undefined && entry !== "";
  // Without a choice yet, a reader needs to know what there is to choose from.
  const picked = selected.map((index) => options[index]).filter((entry) => entry && isChoice(entry));
  const words = picked.length
    ? picked.map((entry) => entry?.label).join(", ")
    : options
        .filter(isChoice)
        .map(({ label }) => label)
        .join(" / ");
  const look = /segment|button|pill|tab/.test(
    props.word("variant") + props.word("type") + props.word("style") + props.tag,
  )
    ? "segments"
    : /radio|list|inline/.test(props.word("variant") + props.word("type") + props.tag)
      ? "list"
      : /menu|drop/.test(props.word("variant") + props.word("type") + props.tag)
        ? "menu"
        : undefined;
  const isDisabled = props.flag("disabled", "isdisabled", "readonly");
  return page.add(
    path,
    {
      kind: "picker",
      label:
        props.text("label", "title", "name", "arialabel", "placeholder") ||
        inner
          .filter((entry) => meaning(String(entry.type)) === "text")
          .map(contentText)
          .join(" ")
          .trim(),
      text: words,
      options: options.map(({ label, icon: mark }) => ({ label, ...(mark && { icon: mark }) })),
      selected: isMultiple ? selected : selected.slice(0, 1),
      ...(isMultiple && { isMultiple }),
      ...(look && { look }),
      ...(isDisabled && { isDisabled }),
    },
    isDisabled
      ? undefined
      : {
          change(next) {
            const index = numeric(next);
            const option = options[index];
            if (!option) return;
            if (!isMultiple) set(option.value);
            else if (selected.includes(index)) set(chosen.filter((entry) => !alike(option.value, entry)));
            else set([...chosen, option.value]);
          },
        },
  );
};

const input: Draw = (props, path, page) => {
  const type =
    props.word("type") ||
    (/number|numeric|decimal/.test(props.tag + props.word("inputmode") + props.word("keyboardtype"))
      ? "number"
      : "");
  if (type === "range") return scale("slider")(props, path, page);
  if (type === "checkbox" || type === "radio") return toggle(props, path, page);
  if (/^(?:date|time|datetime|month)/.test(type)) return date(props, path, page);
  if (type === "button" || type === "submit") return button(props, path, page);
  // An answer never asks for a secret or a file.
  if (type === "password" || type === "file" || type === "hidden") return [];
  const isNumber = type === "number";
  const [value, set] = controlled(props, path, ["value"], "");
  // A number in progress, such as "1.", stays as it is typed while it means the same number.
  const [typed, type_] = own(`${path}#`, "");
  const text =
    isNumber &&
    plainText(typed) !== "" &&
    (Object.is(numeric(typed), numeric(value)) || (value === "" && Number.isNaN(numeric(typed))))
      ? plainText(typed)
      : typeof value === "number" && Number.isNaN(value)
        ? ""
        : plainText(value);
  const isDisabled = props.flag("disabled", "isdisabled", "readonly");
  const isLong = props.tag === "textarea" || props.flag("multiline") || props.number("rows", 1) > 1;
  const submit = both(
    props.handler("onsubmit", "onenter", "onreturn", "onkeydown", "onkeypress", "onkeyup"),
    isLong ? undefined : around.send,
  );
  return page.add(
    path,
    {
      kind: "input",
      label: props.label("label"),
      text: text.slice(0, mostText),
      placeholder: props.text("placeholder"),
      ...(isLong && { isLong }),
      ...(isNumber && { isNumber }),
      ...(submit && { canSubmit: true }),
      ...(isDisabled && { isDisabled }),
    },
    isDisabled
      ? undefined
      : {
          change(next) {
            const words = plainText(next).slice(0, Math.min(mostText, props.number("maxlength", mostText)));
            if (isNumber) {
              type_(words);
              set(words.trim() ? numeric(words) : "");
            } else set(words);
          },
          ...(submit && { submit: () => handle(props.element.props, () => submit(value)) }),
        },
  );
};

const date: Draw = (props, path, page) => {
  const type = props.word("type") || props.word("mode") || props.tag;
  const [value, set] = controlled(props, path, ["value", "date", "selected"], "");
  const isDate = value instanceof Date;
  const words = isDate ? `${localDate(value)}T${value.toTimeString().slice(0, 5)}` : plainText(value).trim();
  const hasTime = /T?\d\d:\d\d/.test(words) && !isDate;
  const has =
    /datetime|dateandtime|both/.test(type) || (hasTime && leastDate.test(words.slice(0, 10)))
      ? "both"
      : /time/.test(type) || hasTime
        ? "time"
        : "date";
  const cut = (text: string) =>
    has === "date"
      ? text.slice(0, 10)
      : has === "time"
        ? text.replace(/^.*T/, "").slice(0, 5)
        : text.replace(" ", "T").slice(0, 16);
  const pattern = has === "date" ? leastDate : has === "time" ? /^\d\d:\d\d$/ : /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;
  const bound = (name: string) => {
    const text = cut(plainText(props.get(name)));
    return pattern.test(text) ? text : undefined;
  };
  const current = pattern.test(cut(words)) ? cut(words) : "";
  const [low, high] = [bound("min"), bound("max")];
  const isDisabled = props.flag("disabled", "isdisabled", "readonly");
  const format = props.handler("format", "formatter");
  return page.add(
    path,
    {
      kind: "date",
      label: props.label(),
      text: (format && current ? plainText(format(value)) : current.replace("T", " ")) || gap,
      value: current,
      has,
      ...(low && { low }),
      ...(high && { high }),
      ...(isDisabled && { isDisabled }),
    },
    isDisabled
      ? undefined
      : {
          change(next) {
            const text = plainText(next);
            if (!pattern.test(text)) return;
            if (!isDate) return set(text);
            if (has === "time") {
              const day = Number.isNaN(value.getTime()) ? localDate(new Date()) : localDate(value);
              set(new Date(`${day}T${text}`));
            } else {
              set(new Date(has === "date" ? `${text}T00:00` : text));
            }
          },
        },
  );
};

const tabs: Draw = (props, path, page) => {
  const pages: { label: string; value: unknown; content: unknown[]; path: string; icon?: string }[] = [];
  const names = new Map<unknown, string>();
  const collect = (content: unknown, at: string) => {
    for (const { value, path: id } of flatten(content, at, page.open)) {
      if (!(value instanceof Element)) continue;
      const inner = new Props(value);
      const tag = plainName(String(value.type));
      if (tag === "tabstrigger" || tag === "tabtrigger" || tag === "tabbutton")
        names.set(inner.get("value"), contentText(inner.children).trim());
      else if (tag === "tabslist" || tag === "tablist" || tag === "tabpanels") collect(inner.children, id);
      else {
        const label = inner.text("label", "title", "name", "tab");
        const mark = typeof inner.get("icon") === "string" ? inner.text("icon") : undefined;
        pages.push({
          label,
          value: inner.get("value", "id", "key") ?? label,
          content: inner.children,
          path: id,
          ...(mark && { icon: mark }),
        });
      }
    }
  };
  const given = props.get("items", "tabs");
  if (Array.isArray(given) && !props.children.length)
    for (const [index, entry] of given.entries()) {
      const { label, value } = choiceOf(entry);
      const fields = (typeof entry === "object" && entry ? entry : {}) as Record<string, unknown>;
      pages.push({
        label,
        value,
        content: [fields.content ?? fields.children ?? fields.body],
        path: `${path}.${index}`,
      });
    }
  else collect(props.children, path);
  if (!pages.length) return [];
  for (const entry of pages) entry.label ||= names.get(entry.value) || plainText(entry.value);
  const [value, set] = controlled(props, path, ["value", "selected", "active", "activetab"], pages[0]?.value);
  // The program may draw the other pages from the same values as this one, so they would say something wrong.
  const isOwn = props.held("value", "selected", "active", "activetab") !== undefined;
  const found = pages.findIndex((entry) => alike(entry.value, value));
  const selected = found >= 0 ? found : typeof value === "number" && pages[value] ? value : 0;
  return page.add(
    path,
    {
      kind: "tabs",
      label: props.text("label", "title", "arialabel"),
      options: pages.map(({ label, icon: mark }) => ({ label, ...(mark && { icon: mark }) })),
      selected,
      pages: pages.map((entry, index) =>
        isOwn && index !== selected ? [] : body(entry.content, entry.path, page),
      ),
    },
    {
      change(next) {
        const entry = pages[numeric(next)];
        if (entry)
          set(
            typeof value === "number" && typeof entry.value !== "number" ? pages.indexOf(entry) : entry.value,
          );
      },
    },
  );
};

const details: Draw = (props, path, page) => {
  const [value, set] = controlled(
    props,
    path,
    ["open", "isopen", "expanded"],
    props.flag("defaultopen", "defaultexpanded"),
  );
  const isSummary = (child: unknown) =>
    child instanceof Element &&
    ["summary", "accordiontrigger", "collapsibletrigger"].includes(plainName(String(child.type)));
  const summary = props.children.find(isSummary);
  const content = body(
    props.children.filter((child) => child !== summary),
    path,
    page,
  );
  const name = props.text("title", "label", "summary", "heading", "question") || contentText(summary).trim();
  // An accordion is only the place of the parts that open.
  if (!content.length || (!name && props.tag === "accordion")) return content;
  return page.add(
    path,
    { kind: "details", title: name, isOpen: !!value, body: content },
    { change: (next) => set(next === true) },
  );
};

const overlay =
  (isPopover: boolean): Draw =>
  (props, path, page) => {
    const [value, set] = controlled(props, path, ["open", "isopen", "visible", "show", "presented"], false);
    const close = props.handler("onclose", "ondismiss", "oncancel");
    const isTrigger = (child: unknown) =>
      child instanceof Element && /trigger$/.test(plainName(String(child.type)));
    const trigger = props.get("trigger", "opener") ?? props.children.find(isTrigger);
    const name = props.text("title", "label", "heading");
    const act = () => set(true);
    const words =
      trigger instanceof Element && isTrigger(trigger)
        ? contentText(trigger.children).trim()
        : typeof trigger === "string"
          ? trigger
          : "";
    const opener =
      trigger instanceof Element && !isTrigger(trigger)
        ? body(
            new Element(trigger.type, { onClick: act, ...trigger.props }, trigger.children),
            `${path}.o`,
            page,
          )
        : words || props.held("open", "isopen", "visible", "show", "presented") === undefined
          ? page.add(`${path}.o`, { kind: "button", label: words || name || "…" }, { click: act })
          : [];
    const content = body(
      props.children.filter((child) => child !== trigger),
      path,
      page,
    );
    if (!content.length) return opener;
    return page.add(
      path,
      { kind: "sheet", title: name, isOpen: !!value, opener, body: content, ...(isPopover && { isPopover }) },
      {
        change(next) {
          if (next === true) set(true);
          else {
            close?.();
            set(false);
          }
        },
      },
    );
  };

const menu: Draw = (props, path, page) => {
  const inner = flatten(props.children, "", page.open).flatMap(({ value }) =>
    value instanceof Element ? [new Props(value)] : [],
  );
  const trigger = inner.find((entry) => /trigger$/.test(entry.tag));
  const items = inner.flatMap((entry) =>
    /content$/.test(entry.tag)
      ? flatten(entry.children, "", page.open).flatMap(({ value }) =>
          value instanceof Element ? [new Props(value)] : [],
        )
      : entry === trigger
        ? []
        : [entry],
  );
  const shownItems = items.filter(
    (entry) => contentText(entry.children).trim() || entry.has("label", "title"),
  );
  if (!shownItems.length) return [];
  const actOf = (entry: Props) => entry.handler("onclick", "onselect", "onpress", "action");
  const mark = iconOf(props);
  return page.add(
    path,
    {
      kind: "menu",
      label: props.text("label", "title") || contentText(trigger?.children).trim() || "…",
      ...(mark && { icon: mark }),
      items: shownItems.map((entry) => {
        const own_ = iconOf(entry);
        return {
          label: contentText(entry.children).trim() || entry.text("label", "title"),
          ...(own_ && { icon: own_ }),
          ...((!actOf(entry) || entry.flag("disabled")) && { isDisabled: true }),
          ...(/destructive|danger|red/.test(
            entry.word("variant") + entry.word("color") + entry.word("role"),
          ) && { isDestructive: true }),
        };
      }),
    },
    {
      change(next) {
        const entry = shownItems[numeric(next)];
        if (entry && !entry.flag("disabled")) actOf(entry)?.();
      },
    },
  );
};

const spatial =
  (kind: "map" | "scene"): Draw =>
  (props, path, page) => {
    const taps = new Map<string, Handler>();
    const node = kind === "map" ? map(props, page.open, taps) : scene(props, page.open, taps);
    const label = props.text("label", "title", "arialabel");
    // Places inside the tag may still be on their way, but those of an attribute are all there.
    if (!node) return label && props.held(...placed) !== undefined ? page.add(path, nothingIn(label)) : [];
    return page.add(
      path,
      node,
      taps.size ? { shape: (value) => void taps.get(plainText(value))?.() } : undefined,
    );
  };

const inner: Draw = (props, path, page) => body(props.children, path, page);

const components: Record<(typeof names)[number], Draw> = {
  badge,
  box: box("box"),
  button,
  caption: text,
  card,
  cells: box("row"),
  chart: plot,
  code,
  codeblock: code,
  date,
  del: text,
  details,
  divider: (_, path, page) => page.add(path, { kind: "divider" }),
  em: text,
  form,
  gallery,
  grid,
  icon,
  image,
  input,
  ins: text,
  item,
  link,
  list,
  map: spatial("map"),
  mark: text,
  menu,
  picker,
  popover: overlay(true),
  pre: code,
  progress,
  blockquote: quote,
  quote,
  row: box("row"),
  rows: box("box"),
  scene: spatial("scene"),
  sheet: overlay(false),
  slider: scale("slider"),
  spacer: (_, path, page) => page.add(path, { kind: "spacer" }),
  span: text,
  stat,
  stepper: scale("stepper"),
  strong: text,
  svg: picture,
  table: sheet,
  tab: inner,
  tabs,
  text,
  time: text,
  title,
  toggle,
  u: text,
};

/** Draw one tag with everything inside it. */
export function draw(element: Element, path: string, page: Page): Body {
  charge(4);
  refer(element.props.ref);
  const type = meaning(String(element.type));
  const component = Object.hasOwn(components, type) ? components[type as keyof typeof components] : inner;
  try {
    return component(new Props(element), path, page);
  } catch (error) {
    page.fail(error);
    return page.add(path, { kind: "text", text: gap });
  }
}
