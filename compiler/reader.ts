import { meaning, plainName } from "../runtime/elements.ts";
import { gap, wellFormed } from "../runtime/format.ts";
import { components, controls } from "../runtime/names.ts";
import {
  braced,
  Code,
  declared,
  effort,
  everywhere,
  exported,
  free,
  isTag,
  mentioned,
  type Syntax,
  some,
} from "./syntax.ts";
import type { Attribute, Content, Tag } from "./writer.ts";

// Takes a reply apart: Markdown, tags, values in braces, and the JavaScript between <script> and </script>. Whatever
// only looks like one of these stays text, because people also ask about markup, templates and formulas.

export interface Script {
  source: string;
  list: Syntax[];
  names: string[];
  /** The names in the parts of it that cannot be read. */
  broken: string[];
}

export interface Reading {
  /** The reply is still arriving, so its last part may be unfinished. */
  isPartial?: boolean;
  /** The names that the whole reply declares, as far as they are known. */
  names?: ReadonlySet<string>;
  /** The reply is known to hold more than Markdown. */
  isMarked?: boolean;
  /** The text is one cell of a table. */
  isCell?: boolean;
  /** What earlier versions of the reply have told about its code. */
  code?: Code;
}

interface Start {
  attributes: Attribute[];
  /** Some attribute has a value, which words about a tag rarely have. */
  isWritten: boolean;
  /** Some attribute has code that can be worked out here. */
  isLive: boolean;
  isClosed: boolean;
  end: number;
}

interface Open {
  tag: Tag;
  /** Where the tag ends although its end is missing. */
  end?: number;
}

const known = new Set<string>([...components, "br", "fragment", "none", "nothing", "option", "summary"]);
/** Tags that people also write about. In a sentence they are words until the reply has an interface. */
const familiar = new Set(
  (
    "a abbr article aside audio b blockquote body br button canvas caption code dd del details dialog div dl dt em " +
    "fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hr html i iframe img input ins label legend " +
    "li link main map mark menu meta meter nav ol option p picture pre progress q s script section select small span " +
    "strong style sub summary sup svg table tbody td template text textarea tfoot th thead time title tr u ul video"
  ).split(" "),
);
/** Tags that never have an end of their own. */
const single = new Set(["br", "hr", "img", "input", "divider", "spacer"]);
/** Components that hold nothing between their tags, or only the words of one line. */
const leaves = new Set(["date", "icon", "image", "input", "progress", "slider", "stepper"]);
const lines = new Set([
  "badge",
  "button",
  "caption",
  "code",
  "del",
  "em",
  "ins",
  "link",
  "mark",
  "span",
  "stat",
  "strong",
  "text",
  "title",
  "toggle",
  "u",
]);
/** Characters that a tag needs, because its text would read as other markup. */
const entities: Record<string, string> = {
  amp: "&",
  apos: "'",
  bull: "•",
  copy: "©",
  deg: "°",
  gt: ">",
  hellip: "…",
  larr: "←",
  lt: "<",
  mdash: "—",
  middot: "·",
  minus: "−",
  nbsp: "\u00a0",
  ndash: "–",
  quot: '"',
  rarr: "→",
  times: "×",
};
const decoded = (text: string) =>
  text.replace(
    /&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]{2,6}));/gi,
    (whole, decimal?: string, hex?: string, name = "") => {
      const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : 0;
      return code && code <= 0x10ffff ? String.fromCodePoint(code) : (entities[name] ?? whole);
    },
  );

const isFilled = (part: Content) => typeof part !== "string" || part.trim() !== "";
const isControl = (part: Content) =>
  typeof part === "object" && "name" in part && controls.has(meaning(part.name));
/** What a table holds apart from its rows. */
const isHead = (part: Content): boolean =>
  typeof part === "string" ||
  ("name" in part &&
    (/^th$|head|caption|^col/i.test(part.name) ||
      (["rows", "cells"].includes(meaning(part.name)) && part.body.every(isHead))));

/** Whether a tag that is still arriving, or that ends an arriving reply, can turn into something else. */
function isEarly({ name, attributes, body }: Tag, isOpen = false) {
  const type = meaning(name);
  // The words of a label belong to its control, which can stand in it or after it.
  if (plainName(name) === "label")
    return !body.some(isControl) || (isOpen && !body.some((part) => isFilled(part) && !isControl(part)));
  // A choice needs its entries, and the rows of a table tell whether there is something to use in them.
  if (type === "table") return isOpen && body.every(isHead);
  return isOpen && ["button", "cells", "menu", "picker"].includes(type) && !attributes.some(isList);
}
const isList = ({ name }: Attribute) => /^(?:options|items|choices|data|values)$/.test(plainName(name));

/** How long the braces of one value may stay open across the paragraphs of an arriving reply. */
const longestValue = 20_000;
/** The most characters of one line of a table. */
const longestRow = 5_000;

/** A reply that takes more work than this is data, and reading stops there. */
const mostEffort = 2_000_000;

/** The position after the brace that closes the one at `start`, or -1 while it is still open. */
function closing(source: string, start: number) {
  let depth = 0;
  let at = start;
  for (; at < source.length; at++) {
    const character = source[at];
    if (character === "{") depth++;
    else if (character === "}" && --depth === 0) break;
    else if (character === '"' || character === "'" || character === "`") {
      const from = at;
      do at++;
      while (at < source.length && source[at] !== character && (source[at] !== "\\" || ++at));
      // An apostrophe between letters opens nothing.
      if (at >= source.length && /\p{L}/u.test(source[from - 1] ?? "")) at = from;
    }
  }
  // This takes less time than parsing the same text.
  effort.spent += (at - start) / 16;
  return at < source.length ? at + 1 : -1;
}

/** Where the braces of a formula end, when those at this place belong to one, as in \frac{a}{b}, x^{n} and a_{i}. */
function formula(source: string, start: number) {
  const before = source.slice(Math.max(0, start - 40), start);
  let at = start;
  if (/(?:\\[a-z]+(?:\[[^\]]*\])?_?|\^|(?<![\p{L}\p{N}])[\p{L}\p{N}]_|\p{Pe}_)$/iu.test(before))
    while (source[at] === "{" && closing(source, at) > 0) at = closing(source, at);
  return at;
}

/** A code span ends at a run of the same length, within its paragraph. */
function codeEnd(source: string, start: number, isPartial = false) {
  let from = start + 1;
  while (source[from] === "`") from++;
  const run = source.slice(start, from);
  const rest = source.slice(from);
  const paragraph = /\n[ \t]*\n/.exec(rest)?.index ?? rest.length;
  const end = new RegExp(`(?<!\`)${run}(?!\`)`).exec(rest.slice(0, paragraph));
  if (end) return from + end.index + run.length;
  // A span that is still arriving keeps its content literal.
  return isPartial && paragraph === rest.length ? source.length : from;
}

/** Split a table row at its unescaped pipes, leaving values and code whole. */
function cells(line: string) {
  const result: string[] = [];
  let cell = "";
  for (let at = 0; at < line.length; at++) {
    if (line[at] === "`") {
      const end = codeEnd(line, at);
      cell += line.slice(at, end).replaceAll("\\|", "|");
      at = end - 1;
      continue;
    }
    const end = line[at] === "{" ? closing(line, at) : -1;
    if (end > 0 && /[|]/.test(line.slice(at, end)) && braced(line, at)) {
      cell += line.slice(at, end);
      at = end - 1;
    } else if (line[at] === "\\" && line[at + 1] === "|") {
      cell += "|";
      at++;
    } else if (line[at] === "|") {
      result.push(cell);
      cell = "";
    } else cell += line[at];
  }
  result.push(cell);
  const trimmed = result.map((value) => value.trim());
  if (!trimmed[0]) trimmed.shift();
  if (!trimmed.at(-1)) trimmed.pop();
  return trimmed;
}

/** One reading of a reply, from its start to its end or to the place where it has to wait. */
export class Reader {
  readonly source: string;
  readonly body: Content[] = [];
  readonly scripts: Script[] = [];
  /** Erasure patches from `{expr}` slices that required TypeScript stripping. */
  readonly patches: { start: number; end: number; text: string }[] = [];
  /** The components that scripts hand over to be shown where the script stands. */
  readonly handed: Tag[] = [];
  readonly names: Set<string>;
  /** The reply holds more than Markdown, so its own characters no longer read as the answer. */
  isMarked: boolean;
  hasTable = false;
  /** Where the reply first uses a name that nothing before this place declares. */
  awaited?: number;
  /** Where the part begins that the reply has not finished. */
  held?: number;

  private readonly isPartial: boolean;
  private readonly isCell: boolean;
  private readonly code: Code;
  private readonly open: Open[] = [];
  private at = 0;
  /** Where the part begins that is being read. */
  private from = 0;
  private text = "";
  /** Whether the reply ends with a block of code, where marks mean nothing. */
  private endsInCode = false;

  constructor(
    source: string,
    { isPartial = false, names, isMarked = false, isCell = false, code = new Code() }: Reading = {},
  ) {
    this.source = wellFormed(source);
    this.isPartial = isPartial;
    this.names = new Set(names);
    this.isMarked = isMarked;
    this.isCell = isCell;
    this.code = code;
    if (!isCell) effort.spent = 0;
    while (this.at < this.source.length && effort.spent < mostEffort) {
      this.from = this.at;
      const { end = Number.POSITIVE_INFINITY } = this.open.at(-1) ?? {};
      if (this.at < end) this.step();
      else {
        this.flush();
        this.open.pop();
      }
    }
    if (this.at < this.source.length) this.held = this.at;
    this.flush();
    if (isPartial) this.complete();
  }

  private get into() {
    return this.open.at(-1)?.tag.body ?? this.body;
  }

  private flush() {
    if (this.text) this.into.push(this.open.length ? decoded(this.text) : this.text);
    this.text = "";
  }

  private write(end: number) {
    this.text += this.source.slice(this.at, end);
    this.at = end;
  }

  private writeCode(end: number) {
    this.endsInCode = end === this.source.length;
    this.write(end);
  }

  private add(content: Content) {
    this.flush();
    this.into.push(content);
  }

  private match(pattern: RegExp) {
    pattern.lastIndex = this.at;
    return pattern.exec(this.source);
  }

  /**
   * Leave out what the reply has not finished. It appears once it is complete. A part that is still open after its
   * paragraph was never one, so its first character is an ordinary one, unless it is code with its own empty lines.
   */
  private hold(isCode = false) {
    const rest = this.source.slice(this.at);
    if (!this.isPartial || (isCode ? rest.length > longestValue : /\n[ \t]*\n/.test(rest)))
      return this.write(this.at + 1);
    this.held = this.at;
    this.at = this.source.length;
  }

  private startsLine() {
    return /(?:^|\n)[ \t]*$/.test(this.source.slice(Math.max(0, this.at - 200), this.at));
  }

  private step() {
    const { source, at } = this;
    if (at === 0 || source[at - 1] === "\n") {
      // At a paragraph boundary four columns start literal Markdown. Inside a tag they belong to its layout.
      const code =
        !this.open.length &&
        this.match(/(?<=^|(?:^|\n)[ \t]*\r?\n)(?: {4}| {0,3}\t)[^\n]*(?:\n(?: {4}| {0,3}\t)[^\n]*)*/y)?.[0];
      if (code) return this.writeCode(at + code.length);
      const fence = this.match(/[ \t]*(`{3,}|~{3,})/y)?.[1];
      if (fence) {
        const end = new RegExp(`\\n[ \\t]*${fence[0]}{${fence.length},}[ \\t]*(?=\\n|$)`, "g");
        end.lastIndex = at + fence.length;
        return this.writeCode(end.exec(source) ? end.lastIndex : source.length);
      }
      if (!this.isCell && this.table()) return;
    }
    switch (source[at]) {
      case "`":
        return this.write(codeEnd(source, at, this.isPartial));
      case "\\":
        return this.write(Math.min(at + 2, source.length));
      case "<":
        return this.tag();
      case "{":
        return this.value();
      default: {
        const special = /[`\\<{\n]/g;
        special.lastIndex = at + 1;
        this.write(source[at] === "\n" ? at + 1 : (special.exec(source)?.index ?? source.length));
      }
    }
  }

  // Values

  /** Whether the code in braces is meant to be worked out. A text can have braces too. */
  private isLive(node: Syntax): boolean {
    const names = [...free(node)];
    const isOwn = names.some((name) => this.names.has(name));
    if (names.some((name) => !this.names.has(name) && !everywhere.has(name))) {
      this.awaited ??= this.from;
      if (!isOwn && !(this.isMarked && some(node, isTag))) return false;
    }
    if (isOwn || some(node, isTag)) return node.type !== "SequenceExpression";
    // Code that uses nothing of the reply is code only where the reply already is one.
    if (this.open.length) return node.type !== "ObjectExpression" && node.type !== "SequenceExpression";
    const isWord = node.type === "Identifier" || (node.type === "Literal" && typeof node.value !== "string");
    return this.isMarked && !isWord && node.type !== "ObjectExpression" && node.type !== "SequenceExpression";
  }

  private mentions(code: string) {
    return !!code.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu)?.some((name) => this.names.has(name));
  }

  private value() {
    const { source, at } = this;
    const after = formula(source, at);
    if (after > at) return this.write(after);
    const read = this.code.braced(source, at);
    if (read) {
      const { node, isSpread, end } = read;
      // Nothing or a comment
      if (!node && (this.open.length || (this.isMarked && source.slice(at, end).includes("/*")))) {
        if (read.cleaned) this.patches.push(read.cleaned);
        this.at = end;
      } else if (!node || isSpread || !this.isLive(node)) this.write(at + 1);
      else {
        if (read.cleaned) this.patches.push(read.cleaned);
        this.add({ value: node });
        this.isMarked = true;
        this.at = end;
      }
      return;
    }
    const end = closing(source, at);
    const code = source.slice(at + 1, end < 0 ? undefined : end - 1);
    if (end < 0) return this.hold(this.isMarked && (this.mentions(code) || /=>|<\w/.test(code)));
    // The answer must not claim anything in place of code that cannot be read.
    if (!this.isMarked || !this.mentions(code)) return this.write(at + 1);
    this.text += gap;
    this.at = end;
  }

  /** A text in quotes, which can hold values as well. */
  private quoted(text: string): Attribute["value"] {
    const content: Content[] = [];
    let words = "";
    for (let at = 0; at < text.length; at++) {
      const read = text[at] === "{" && formula(text, at) === at ? braced(text, at) : undefined;
      const names = read?.node && free(read.node);
      if (!read?.node || ![...(names ?? [])].some((name) => this.names.has(name))) {
        words += text[at];
        continue;
      }
      if (words) content.push(decoded(words));
      words = "";
      content.push({ value: read.node });
      if (read.cleaned) {
        const cleaned = read.cleaned;
        text = `${text.slice(0, cleaned.start)}${cleaned.text}${text.slice(cleaned.start + cleaned.text.length)}`;
      }
      at = read.end - 1;
    }
    if (!content.length) return decoded(text);
    if (words) content.push(decoded(words));
    return { content, source: text };
  }

  // Tags

  /** Read a tag from after its name to its closing bracket. Nothing comes back while the tag is incomplete. */
  private start(from: number): Start | undefined {
    const { source } = this;
    const attributes: Attribute[] = [];
    let isWritten = false;
    let isLive = false;
    let at = from;
    const space = () => {
      while (/\s/.test(source[at] ?? "")) at++;
    };
    for (;;) {
      space();
      if (at >= source.length) return;
      if (source[at] === ">") return { attributes, isWritten, isLive, isClosed: false, end: at + 1 };
      if (source.startsWith("/>", at)) return { attributes, isWritten, isLive, isClosed: true, end: at + 2 };
      if (source[at] === "{") {
        const read = this.code.braced(source, at);
        const end = read?.end ?? closing(source, at);
        if (end < 0) return;
        const node = read?.node;
        if (node && read.isSpread) {
          if (read.cleaned) this.patches.push(read.cleaned);
          attributes.push({ name: "...", value: node });
        } else if (node?.type === "Identifier") {
          if (read.cleaned) this.patches.push(read.cleaned);
          attributes.push({ name: node.name, value: node });
        }
        at = end;
        continue;
      }
      const name = /[\p{L}\p{N}_$:@.-]+/uy;
      name.lastIndex = at;
      const key = name.exec(source)?.[0];
      if (!key) {
        at++;
        continue;
      }
      at += key.length;
      space();
      if (source[at] !== "=") {
        attributes.push({ name: key });
        continue;
      }
      isWritten = true;
      at++;
      space();
      const quote = source[at];
      if (quote === undefined) return;
      if (quote === "{") {
        const read = this.code.braced(source, at);
        const end = read?.end ?? closing(source, at);
        if (end < 0) return;
        // An attribute that cannot be read is missing. A guess could mislabel what it belongs to.
        if (read?.node) {
          if (read.cleaned) this.patches.push(read.cleaned);
          attributes.push({ name: key, value: read.node });
          if ([...free(read.node)].every((used) => this.names.has(used) || everywhere.has(used)))
            isLive = true;
          else this.awaited ??= this.from;
        }
        at = end;
      } else if (quote === '"' || quote === "'") {
        const start = ++at;
        while (at < source.length && source[at] !== quote) {
          const end = source[at] === "{" ? closing(source, at) : -1;
          at = end < 0 ? at + 1 : end;
        }
        if (at >= source.length) return;
        attributes.push({ name: key, value: this.quoted(source.slice(start, at++)) });
      } else {
        const start = at;
        while (at < source.length && !/[\s>]/.test(source[at] ?? "") && !source.startsWith("/>", at)) at++;
        attributes.push({ name: key, value: source.slice(start, at) });
      }
    }
  }

  private isOwn(name: string) {
    return /^[\p{Lu}_$]/u.test(name) && this.names.has(name.split(".")[0] ?? "");
  }

  /** Whether a complete tag is one, rather than words about one. An arriving reply may not know yet. */
  private isMeant(name: string, { isWritten, isLive, isClosed, end }: Start): boolean | undefined {
    const { source, isMarked } = this;
    const isInside = this.open.length > 0;
    const isOwn = this.isOwn(name);
    const isKnown = isOwn || known.has(meaning(name));
    if (!isKnown && !isInside) return false;
    const startsLine = this.startsLine();
    const isFamiliar = !isOwn && familiar.has(name.toLowerCase());
    if (isFamiliar && !isMarked && !isInside && !startsLine && !isLive)
      return this.isCell && name.toLowerCase() === "br";
    if (isOwn || isClosed || isWritten) return true;
    if (single.has(name.toLowerCase())) return isMarked || isInside || this.isCell;
    const rest = source.slice(end);
    if (hasEnd(name, rest)) return true;
    const endsLine = /^[ \t]*(?:\n|$)/.test(rest);
    if (startsLine && (endsLine || isInside) && isKnown && (isMarked || isInside || !isFamiliar)) return true;
    if (!this.isPartial || /\n[ \t]*\n/.test(rest)) return false;
    return (isKnown && (isMarked || isInside)) || undefined;
  }

  private tag() {
    const { source, at } = this;
    const isInside = this.open.length > 0;
    if ((this.isMarked || isInside) && source.startsWith("<!--", at)) {
      const end = source.indexOf("-->", at);
      if (end < 0) return this.hold(true);
      this.at = end + 3;
      return;
    }
    const [whole = "", isEnd, name = ""] = this.match(/<(\/?)([A-Za-z][\w.:-]*)(?=[\s/>{]|$)/y) ?? [];
    const isComplete = at + whole.length < source.length;
    if (!whole || !isComplete) {
      // A name can also start an email address, a placeholder or a longer tag.
      return this.isPartial && /^<\/?[\w.:-]*$/.test(source.slice(at)) ? this.hold() : this.write(at + 1);
    }
    if (isEnd) return this.leave(name);
    if (/^script$/i.test(name)) return this.script(at + whole.length);
    const start = this.start(at + whole.length);
    if (!start) return this.unfinished(at + whole.length, name);
    const isMeant = this.isMeant(name, start);
    if (isMeant === undefined) return this.hold();
    if (!isMeant) return this.write(at + 1);
    this.isMarked = true;
    const tag: Tag = { name, attributes: start.attributes, body: [] };
    if (meaning(name) === "br") this.text += "\n";
    else this.add(tag);
    this.at = start.end;
    if (start.isClosed || single.has(name.toLowerCase())) return;
    const rest = source.slice(this.at);
    const type = meaning(name);
    if ((!leaves.has(type) && !lines.has(type)) || hasEnd(name, rest)) this.open.push({ tag });
    else if (!leaves.has(type)) {
      // Without its end, it holds the words that follow it on its line. More of them may be on their way.
      const line = this.isPartial && !/\n[ \t]*\n/.test(rest) ? undefined : /\n|$/.exec(rest)?.index;
      this.open.push({ tag, ...(line !== undefined && { end: this.at + line }) });
    }
  }

  /** A tag that never ends takes its paragraph with it, unless it was only a comparison. */
  private unfinished(from: number, name: string) {
    const rest = this.source.slice(from);
    const isWritten =
      /^\s+[\w:@.-]+\s*=/.test(rest) &&
      (known.has(meaning(name)) || this.isOwn(name) || this.open.length > 0);
    if (this.isPartial && (isWritten || !/\n[ \t]*\n/.test(rest))) return this.hold(isWritten);
    if (!isWritten) return this.write(this.at + 1);
    this.isMarked = true;
    this.at = from + (/\n[ \t]*\n/.exec(rest)?.index ?? rest.length);
  }

  /** The end of a tag also ends what was left open inside it. */
  private leave(name: string) {
    const index = this.open.findLastIndex(({ tag }) => tag.name.toLowerCase() === name.toLowerCase());
    if (index < 0 && !(this.isMarked && (this.open.length || known.has(meaning(name)))))
      return this.write(this.at + 1);
    const end = this.match(/<\/[\w.:-]+\s*>/y);
    if (!end) return this.hold();
    if (index >= 0) {
      this.flush();
      this.open.length = index;
    }
    this.at += end[0].length;
  }

  // Scripts

  private script(from: number) {
    const { source, at } = this;
    // A sentence can name the tag.
    const begin = source.indexOf(">", from) + 1;
    if (!this.startsLine() && !this.open.length && !this.isMarked) return this.write(at + 1);
    if (!begin) return this.hold();
    const close = /<\/script\s*>/gi;
    close.lastIndex = begin;
    const found = close.exec(source);
    if (!found && this.isPartial) return this.hold(true);
    const rest = source.slice(begin);
    // Without its end, a script ends where its paragraph does.
    const end = found?.index ?? begin + (/\n[ \t]*\n/.exec(rest)?.index ?? rest.length);
    const code = source.slice(begin, end);
    const { source: parsedSource, list, broken } = this.code.statements(code);
    if (!found && !list.length) return this.write(at + 1);
    const script = { source: parsedSource, list, names: list.flatMap(declared), broken: broken.flatMap(mentioned) };
    this.scripts.push(script);
    for (const name of [...script.names, ...script.broken]) this.names.add(name);
    for (const statement of list) {
      const component = exported(statement);
      if (!component) continue;
      const tag: Tag = { name: component, attributes: [], body: [] };
      this.handed.push(tag);
      this.add(tag);
    }
    this.isMarked = true;
    this.at = found ? close.lastIndex : end;
    // The empty lines around a script would only add to each other.
    if (/(?:^|\n)[ \t]*$/.test(this.text)) this.at += this.match(/(?:[ \t]*\n)*/y)?.[0].length ?? 0;
  }

  // Tables

  /** A Markdown table becomes a component of its own, because a client draws its columns natively. */
  private table() {
    const header = this.match(/[^\n]*\|[^\n]*(?:\n|$)/y)?.[0];
    if (!header?.trim() || header.length > longestRow) return false;
    const { source, at } = this;
    const rule = source.slice(at + header.length).split("\n", 1)[0] ?? "";
    const isRuled = source.length > at + header.length + rule.length || !this.isPartial;
    if (!isRuled || !header.endsWith("\n")) {
      if (!this.isPartial || !header.trimStart().startsWith("|")) return false;
      this.hold();
      return true;
    }
    if (!/^[\s|:-]*-[\s|:-]*$/.test(rule)) return false;
    const [head, columns] = [cells(header.trim()), cells(rule.trim())];
    if (!head.length || columns.length !== head.length || !columns.every((cell) => /^:?-+:?$/.test(cell)))
      return false;
    this.at += header.length + rule.length + 1;
    const rows: string[][] = [];
    for (;;) {
      const [line, end] = this.match(/[^\n]*\|[^\n]*(\n|$)/y) ?? [];
      if (!line?.trim() || line.length > longestRow) break;
      if (this.isPartial && !end) {
        this.at = source.length;
        break;
      }
      rows.push(cells(line.trim()));
      this.at += line.length;
    }
    const sides = columns.map((cell) =>
      cell.endsWith(":") ? (cell.startsWith(":") ? "center" : "end") : "start",
    );
    const read = (list: string[]) => ({ list: head.map((_, index) => this.cell(list[index] ?? "")) });
    this.add({
      name: "table",
      attributes: [
        { name: "head", value: read(head) },
        { name: "rows", value: { list: rows.map(read) } },
        ...(columns.some((cell) => cell.includes(":")) ? [{ name: "align", value: { list: sides } }] : []),
      ],
      body: [],
    });
    this.hasTable = true;
    return true;
  }

  private cell(text: string): string | { content: Content[]; source: string } {
    const { names, isMarked } = this;
    const { body, awaited, patches } = new Reader(text, { names, isMarked, isCell: true });
    if (awaited !== undefined) this.awaited ??= this.from;
    return body.every((part) => typeof part === "string")
      ? body.join("")
      : { content: body, source: patchedSource(text, patches) };
  }

  // The end of an arriving reply

  /** Leave out what would turn into something else at the end once the rest of it is there. */
  private settle() {
    for (let index = this.open.length - 1; index >= 0; index--) {
      const tag = this.open[index]?.tag;
      if (!tag || !isEarly(tag, true)) continue;
      this.open.length = index;
      this.into.pop();
    }
    const body = this.into;
    const index = body.findLastIndex(isFilled);
    const last = body[index];
    if (typeof last === "object" && "name" in last && isEarly(last)) body.length = index;
  }

  /** Give the marks of Markdown that are still open an end, and leave out those without words. */
  private complete() {
    this.settle();
    const body = this.into;
    const isDrawn = (part?: Content) => typeof part === "object" && "name" in part;
    if (!body.length || isDrawn(body.at(-1))) return;
    // Marks can also be open around a value at the end.
    const last = typeof body.at(-1) === "string" ? (body.pop() as string) : "";
    // Code ends with the reply anyway, and half of its last line would read as a part of it.
    if (this.endsInCode) return void body.push(last.replace(/(^|\n)[ \t]*(?:`+|~+)$/, "$1"));
    const words = body
      .slice(body.findLastIndex(isDrawn) + 1)
      .map((part) => (typeof part === "string" ? part : "x"));
    const [block = ""] = [...words, last].join("").split(newBlock).slice(-1);
    const from = Math.max(0, last.length - block.length);
    const earlier = block.slice(0, block.length - (last.length - from));
    const text = last.slice(0, from) + completed(last.slice(from), earlier);
    if (text) body.push(text);
  }
}

/** Marks never reach over an empty line, or into the next entry of a list. */
const newBlock = /\n[ \t]*\n|\n(?=[ \t]*(?:[-*+]|\d+[.)]|#{1,6}|>)[ \t])/;
/** The marker of an entry or a heading that has no words yet. */
const loneMarker = /(?<=^|\n)[ \t]*(?:[-*+]|\d+[.)]?|#{1,6}|>)[ \t]*$/;

/** The last block of Markdown as it reads once its marks are closed. `earlier` is what stands before `text` in it. */
function completed(text: string, earlier: string): string {
  const withoutMarker = (words: string) =>
    words.slice(0, words.length - (loneMarker.exec(earlier + words)?.[0].length ?? 0));
  let words = withoutMarker(text);
  const whole = earlier + words;
  const cut = (at: number) => words.slice(0, Math.max(0, at - earlier.length));
  /** The marks that are open, with where they start and where their words do. */
  const open: { sign: string; count: number; start: number; from: number }[] = [];
  const marks =
    /\\[\s\S]|https?:\/\/[^\s<>()[\]*]+|(`+|~{3,})|(\*+|~+|_+)|!?\[|\](\((?:[^()\n]|\([^()\n]*(?:\)|$))*(\))?)?/g;
  for (let found = marks.exec(whole); found; found = marks.exec(whole)) {
    const [mark, code, sign, address, isWhole] = found;
    const start = found.index;
    const from = marks.lastIndex;
    const [previous = " ", next = ""] = [whole[start - 1], whole[from]];
    if (code) {
      const end = whole.indexOf(code, from);
      if (end < 0) {
        open.push({ sign: code, count: 1, start, from });
        break;
      }
      marks.lastIndex = end + code.length;
    } else if (sign) {
      const [first = ""] = sign;
      let count = sign.length;
      for (let last = open.at(-1); /\S/.test(previous) && count && last?.sign === first; last = open.at(-1)) {
        const closed = Math.min(2, count, last.count);
        count -= closed;
        last.count -= closed;
        if (!last.count) open.pop();
      }
      // A product, a name or a range has such characters of its own. At the end, only the next one tells.
      const isOwn =
        first === "~" ? count === 1 : (count === 1 || first === "_") && /[\p{L}\p{N}]/u.test(previous);
      if (count && (from === whole.length || (/\S/.test(next) && !isOwn)))
        open.push({ sign: first, count, start: from - count, from });
    } else if (mark.endsWith("[")) open.push({ sign: mark, count: 1, start, from });
    else if (mark[0] === "]") {
      const at = open.findLastIndex((entry) => entry.sign.endsWith("["));
      const [link] = at < 0 ? [] : open.splice(at);
      if (!link || isWhole || from < whole.length || (!address && isPlace(whole, link.start))) continue;
      if (!whole.slice(link.from, start).trim()) words = cut(link.start);
      else if (start < earlier.length) words += ")";
      // Nobody should follow half an address.
      else words = `${cut(start + 1)}()`;
    }
  }
  for (const { sign, count, start, from } of open.reverse()) {
    const isLink = sign.endsWith("[");
    if (isLink && isPlace(whole, start)) continue;
    const filled = words.trimEnd();
    if (earlier.length + filled.length <= from) words = cut(start);
    else words = filled + (isLink ? "]()" : sign.repeat(count));
  }
  return withoutMarker(words);
}

/** Whether a bracket picks from a list, as in `list[0]`, instead of starting a link. */
const isPlace = (text: string, at: number) => /\w/.test(text[at - 1] ?? "");

/** Apply offset-preserving TypeScript-erased slices to `source` before writing code. */
export function patchedSource(
  source: string,
  patches: readonly { start: number; end: number; text: string }[],
) {
  if (!patches.length) return source;
  const chars = source.split("");
  for (const { start, end, text } of patches) {
    for (let index = 0; index < text.length && start + index < end && start + index < chars.length; index++)
      chars[start + index] = text[index] ?? " ";
  }
  return chars.join("");
}

function hasEnd(name: string, rest: string) {
  const end = rest.search(new RegExp(`</${name.replaceAll(".", "\\.")}\\s*>`, "i"));
  effort.spent += (end < 0 ? rest.length : end) / 64;
  return end >= 0;
}
