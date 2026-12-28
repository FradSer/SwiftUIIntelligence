import { systemColor } from "./color.ts";
import { type Component, Element, meaning, plainName } from "./elements.ts";
import { gap, numeric, quantity, shown } from "./format.ts";

/** What a person does with a part: its own function, called with a plain value. */
export type Handler = (...values: unknown[]) => unknown;

const isGiven = (value: unknown) => value !== undefined && value !== null && value !== "";

/** Names of the properties that a style object shares with a component. */
const styles: Record<string, string> = {
  alignitems: "align",
  backgroundcolor: "background",
  borderradius: "radius",
  flexdirection: "direction",
  fontsize: "size",
  fontstyle: "fontstyle",
  fontweight: "weight",
  gridtemplatecolumns: "columns",
  justifycontent: "justify",
  textalign: "textalign",
};

/** What a text such as `color: red; text-align: center` says. */
const declarations = (style: string) =>
  style.split(";").flatMap((entry): [string, string][] => {
    const [, name, value] = /^\s*([\w-]+)\s*:\s*(.+?)\s*$/.exec(entry) ?? [];
    return name && value ? [[name, value]] : [];
  });

/** The attributes of one tag, whichever spelling they have. */
export class Props {
  readonly element: Element;
  private readonly values = new Map<string, unknown>();

  constructor(element: Element) {
    this.element = element;
    const { style } = element.props;
    if (style)
      for (const [name, value] of typeof style === "string" ? declarations(style) : Object.entries(style)) {
        const plain = plainName(name);
        this.values.set(styles[plain] ?? plain, value);
      }
    // The name of a field on a page is for its form, not for people.
    const isField = /^(?:input|select|textarea|button)$/.test(String(element.type));
    for (const [name, value] of Object.entries(element.props))
      if (name !== "style" && !(isField && name === "name")) this.values.set(plainName(name), value);
  }

  /** The tag as the program wrote it. */
  get tag() {
    return typeof this.element.type === "string" ? plainName(this.element.type) : "";
  }

  get children(): unknown[] {
    const { children } = this.element;
    return children.length || !this.values.has("children") ? children : [this.values.get("children")];
  }

  has(...names: string[]) {
    return names.some((name) => isGiven(this.values.get(name)));
  }

  /** The first of these attributes that has a value. */
  get(...names: string[]): unknown {
    for (const name of names) {
      const value = this.values.get(name);
      if (isGiven(value)) return value;
    }
    return undefined;
  }

  /** The first of these attributes that is there, also when it says that there is nothing yet. */
  held(...names: string[]): unknown {
    const name = names.find((name) => this.values.get(name) !== undefined);
    return name && this.values.get(name);
  }

  text(...names: string[]) {
    return plainText(this.get(...names)).trim();
  }

  number(name: string, fallback: number) {
    const value = numeric(this.values.get(name));
    return Number.isFinite(value) ? value : fallback;
  }

  /** An attribute without a value means yes. */
  flag(...names: string[]) {
    const value = this.get(...names);
    return value !== undefined && value !== false && value !== "false" && value !== 0;
  }

  word(name: string) {
    const value = this.values.get(name);
    return typeof value === "string" ? value.trim().toLowerCase() : "";
  }

  color(...names: string[]) {
    return systemColor(this.get(...names));
  }

  handler(...names: string[]): Handler | undefined {
    const value = this.get(...names);
    return typeof value === "function" ? (value as Handler) : undefined;
  }

  /** What a component is about: its label, or else the words inside it. */
  label(...names: string[]) {
    const label = this.text(...names, "label", "title", "name", "arialabel");
    return label || contentText(this.children).trim();
  }

  /** A number with its unit, in the program's own words when it has a `format`. */
  amount(value: unknown, read: (value: number) => string) {
    const format = this.handler("format", "formatter", "formatvalue", "valueformatter");
    if (format) {
      const words = format(value);
      if (isGiven(words)) return plainText(words);
    }
    if (typeof value !== "number") return quantity(plainText(value), this.text("unit", "suffix"));
    return (
      this.text("prefix") + quantity(Number.isFinite(value) ? read(value) : gap, this.text("unit", "suffix"))
    );
  }
}

/** An attribute as text. A list reads as a list. */
export function plainText(value: unknown): string {
  if (value instanceof Element || (Array.isArray(value) && value.some((entry) => entry instanceof Element)))
    return contentText(value);
  if (value === null || value === undefined || typeof value === "boolean" || typeof value === "function")
    return "";
  return shown(value);
}

/** The words of what stands inside a tag, without the tags in it. */
export function contentText(content: unknown): string {
  if (Array.isArray(content)) return content.map(contentText).join("");
  if (!(content instanceof Element)) return plainText(content);
  if (typeof content.type === "function") return contentText((content.type as Component)(content.props));
  const type = meaning(content.type);
  if (type === "br") return "\n";
  return type === "icon" ? "" : contentText(new Props(content).children);
}
