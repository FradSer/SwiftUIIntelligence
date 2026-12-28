import { Element, flatten, isInline, meaning, type Placed, plainName } from "./elements.ts";
import { numeric } from "./format.ts";
import { contentText, Props } from "./props.ts";
import { plain } from "./text.ts";

// How parts stand beside each other where a reply does not say so. The rules are those of a page: the words beside a
// control are its name, and buttons share the line of the words before them.

/** What a tag makes of its parts: a page, an entry of a list, a row, a column or a grid. */
export type Way = "page" | "entry" | "row" | "column" | "grid";

/** Words and buttons that share a line. */
export class Line {
  readonly parts: Placed[];
  /** Whether the buttons stand at its far end. */
  readonly isSpread: boolean;
  /** Whether it starts with a field that has a label above it. */
  readonly isLabeled: boolean;

  constructor(parts: Placed[], isSpread: boolean, isLabeled: boolean) {
    this.parts = parts;
    this.isSpread = isSpread;
    this.isLabeled = isLabeled;
  }
}

type Value = Placed["value"];
type Open = Parameters<typeof flatten>[2];
type Fits = (value: Value) => boolean;

const tagOf = (value?: Value) => (value instanceof Element ? plainName(String(value.type)) : "");
const kindOf = (value?: Value) => (value instanceof Element ? meaning(String(value.type)) : "");
const typeOf = (value?: Value) => (value instanceof Element ? new Props(value).word("type") : "");
const isLabel = (value: Value) => tagOf(value) === "label";

/** Paragraphs, which take a line of their own. */
export const isParagraph = (value: Value) => ["text", "caption"].includes(kindOf(value));

export const isControl = (value?: Value): value is Element =>
  kindOf(value) === "input"
    ? !/^(?:button|submit|reset|image|hidden|password|file)$/.test(typeOf(value))
    : ["toggle", "slider", "stepper", "picker", "date"].includes(kindOf(value));

/** An entry to tick, which has its words after it. */
const isCheckbox = (value?: Value) =>
  tagOf(value) === "checkbox" || (kindOf(value) === "input" && /^(?:checkbox|radio)$/.test(typeOf(value)));

/** A field for one line of text. */
const isField = (value?: Value) =>
  value instanceof Element &&
  kindOf(value) === "input" &&
  /^(?:text|search|email|tel|url|number)?$/.test(typeOf(value)) &&
  tagOf(value) !== "textarea" &&
  !new Props(value).has("multiline", "rows");

function isNameless(value: Value): value is Element {
  if (!isControl(value) || new Props(value).has("label", "title")) return false;
  const { children } = value;
  const words =
    kindOf(value) === "picker" ? children.filter((child) => isParagraph(child as Value)) : children;
  return !contentText(words).trim();
}

/** What a person presses. */
export const isAct = (value?: Value) =>
  ["button", "menu"].includes(kindOf(value)) ||
  (kindOf(value) === "input" && /^(?:button|submit)$/.test(typeOf(value)));

/** What stands beside its neighbors. */
const isPressed = (value?: Value) =>
  isAct(value) || (value !== undefined && isCheckbox(value) && isNameless(value));

const isWord = (value: Value) =>
  typeof value === "string" ||
  (isInline(String(value.type)) && !isParagraph(value) && kindOf(value) !== "br");

const isText = (value: Value) => isWord(value) || isParagraph(value) || kindOf(value) === "title";

/** Words that can name a control. A sign or a link beside it has a meaning of its own. */
const isName = (value: Value) =>
  isLabel(value) || (isWord(value) && !["badge", "icon", "link"].includes(kindOf(value)));

/** The words of one tag, or those between two tags. In a row each of them stands for itself. */
function isOne(): Fits {
  let first: Value | undefined;
  return (value) => {
    const isNext = first === undefined || (typeof first === "string" && typeof value === "string");
    first = value;
    return isNext && (isName(value) || isParagraph(value));
  };
}

/** Take the words at the end of a list, as far as they stand on one line. What comes later is a list from its end. */
function take(list: (Placed | Line)[], fits: Fits, isLater = false): Placed[] {
  const words: Placed[] = [];
  for (let next = list.at(-1); next && !(next instanceof Line) && fits(next.value); next = list.at(-1)) {
    list.pop();
    const { value, path } = next;
    const text = typeof value === "string" ? value : "";
    const cut = isLater ? text.indexOf("\n") : text.lastIndexOf("\n") + 1;
    if (isLater ? cut < 0 : !cut) {
      words.push(next);
      continue;
    }
    const [start, end] = [
      { value: text.slice(0, cut), path },
      { value: text.slice(cut), path: `${path}.l` },
    ];
    list.push(isLater ? end : start);
    words.push(isLater ? start : end);
    break;
  }
  return isLater ? words : words.reverse();
}

/** Longer words than these explain something instead of naming it. */
const longestName = 300;

function nameOf(words: Placed[]) {
  const text = contentText(words.map(({ value }) => value));
  if (text.length > longestName) return "";
  return plain(text)
    .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/, "")
    .replace(/\s+/g, " ")
    .replace(/\s*[:：]\s*$/, "")
    .trim();
}

/** Whether the words give this number, perhaps with a unit. */
function hasNumber(content: unknown, number: unknown): boolean {
  if (Array.isArray(content)) return content.some((entry) => hasNumber(entry, number));
  if (content instanceof Element) return hasNumber(content.children, number);
  const figure = String(content).replace(/^[^\p{L}\d-]+|\D{1,6}$/gu, "");
  return typeof number === "number" && figure !== "" && numeric(figure) === number;
}

/** Whether the words beside a control give its value already, so that it does not have to show twice. */
const isSaid = (control: Element, words: Placed[]) =>
  hasNumber(
    words.map(({ value }) => value),
    new Props(control).get("value"),
  );

const withName = (control: Element, path: string, words: Placed[]): Placed => ({
  value: new Element(
    control.type,
    { ...control.props, label: nameOf(words), ...(isSaid(control, words) && { isSaid: true }) },
    control.children,
  ),
  path,
});

/** A `<label>` with one control in it is that control, and the other words are its name. */
function unlabeled(part: Placed, open: Open): Placed[] {
  if (!(part.value instanceof Element) || !isLabel(part.value)) return [part];
  const inside = flatten(part.value.children, part.path, open);
  const controls = inside.filter(({ value }) => isControl(value));
  const [control] = controls;
  if (!control) return [part];
  const words = inside.filter((entry) => entry !== control);
  return controls.length === 1 && isNameless(control.value) && nameOf(words)
    ? [withName(control.value, control.path, words)]
    : inside;
}

const isBlock = (part?: Placed) => part?.value instanceof Element && !isInline(String(part.value.type));

/**
 * Whether a text stands for itself. Space parts words from each other, but nothing from a component, unless an empty
 * line keeps words and a component apart.
 */
function isFilled({ value }: Placed, before?: Placed, after?: Placed) {
  if (typeof value !== "string" || value.trim() || !(isBlock(before) || isBlock(after))) return true;
  return /\n[ \t]*\n/.test(value) && !!before && !!after && isBlock(before) !== isBlock(after);
}

/** Give every control without a name the words beside it. */
function named(all: Placed[], way: Way, open: Open): Placed[] {
  const parts = all.flatMap((part) => unlabeled(part, open));
  // The list runs from its end, which is quick to take.
  const rest = parts.filter((part, index) => isFilled(part, parts[index - 1], parts[index + 1])).reverse();
  const done: Placed[] = [];
  const fits = () => (way === "row" ? isOne() : way === "column" ? isLabel : isName);
  for (let part = rest.pop(); part; part = rest.pop()) {
    const { value, path } = part;
    if (!isNameless(value)) {
      done.push(part);
      continue;
    }
    const before = () => {
      const spaces: Placed[] = [];
      while (kindOf(done.at(-1)?.value) === "spacer") spaces.push(done.pop() as Placed);
      const words = take(done, fits());
      if (nameOf(words)) return words;
      for (const entry of [...words, ...spaces]) done.push(entry);
      return;
    };
    const after = () => {
      const words = take(rest, fits(), true);
      if (nameOf(words) && (isCheckbox(value) || isSaid(value, words))) return words;
      for (const entry of words.reverse()) rest.push(entry);
      return;
    };
    const words = isCheckbox(value) ? (after() ?? before()) : (before() ?? after());
    done.push(words ? withName(value, path, words) : part);
  }
  return done;
}

/** Put the parts of a tag on their lines. What stands alone comes back as it is. */
export function arranged(all: Placed[], way: Way, open: Open): (Placed | Line)[] {
  if (way === "grid") return all;
  const parts = named(all, way, open);
  if (way === "row" || way === "column") return parts;
  const rest = parts.reverse();
  const done: (Placed | Line)[] = [];
  for (let part = rest.pop(); part; part = rest.pop()) {
    if (!isPressed(part.value)) {
      done.push(part);
      continue;
    }
    // The entry of a checklist shares its line with the buttons after it, and so does a field after nothing but words.
    const [last, before] = [done.at(-1), done.at(-2)].map((entry) =>
      entry instanceof Line ? undefined : entry,
    );
    const field = isField(last?.value) && (done.length === 1 || (!!before && isText(before.value)));
    const entry = isCheckbox(last?.value) && done.length === 1;
    const line = field || entry ? [done.pop() as Placed] : take(done, isWord);
    const isSpread = entry || (!field && way === "entry" && line.length > 0);
    const isLabeled = field && !isNameless(last?.value ?? "");
    for (
      let next: Placed | undefined = part;
      next;
      next = isPressed(rest.at(-1)?.value) ? rest.pop() : undefined
    ) {
      line.push(next);
      for (const word of take(rest, isWord, true)) line.push(word);
    }
    done.push(new Line(line, isSpread, isLabeled));
  }
  return done;
}
