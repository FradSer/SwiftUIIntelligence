import { isInline } from "../runtime/elements.ts";
import { gap } from "../runtime/format.ts";
import { constantsIn, isEarly } from "./constants.ts";
import { Reader } from "./reader.ts";
import { Code, exportedFrom, type Syntax, statements } from "./syntax.ts";
import { type Content, named, type Scope, stateOf, type Tag, Writer } from "./writer.ts";

/** What a program expects of the runtime that runs it. A client with an older one shows the words instead. */
export const programVersion = 3;

/** A reply as its readers get it. */
export interface Compiled {
  /** The reply in words. One with a program has here only what is left without it. */
  text: string;
  /** One JavaScript function that draws the reply with the runtime. */
  program?: string;
}

/** How much of a reply may follow a name that it has not declared yet, before that name is ordinary text. */
const maxWait = 1_000;
/** Longer wait while an open `<script>` block is actively streaming right after leading prose references it. */
const maxScriptWait = 8_000;

/** The words between the values and components of a reply. A value reads as a gap, because nothing worked it out. */
function wordsOf(body: Content[]): string {
  const parts = body.map((part) => {
    if (typeof part === "string") return part;
    if ("value" in part) return gap;
    const inner = wordsOf(part.body);
    return isInline(part.name) ? inner : `\n\n${inner}\n\n`;
  });
  return parts
    .join("")
    .replace(/[ \t]*\n[ \t]*(?:\n[ \t]*)+/g, "\n\n")
    .trim();
}

const shows = (body: Content[], component: Tag): boolean =>
  body.some(
    (part) =>
      typeof part === "object" &&
      "name" in part &&
      part !== component &&
      (part.name === component.name || shows(part.body, component)),
  );

/** Leave out the components that a script hands over although the reply shows them itself. */
function without(body: Content[], handed: Tag[]): Content[] {
  const extra = new Set<Content>(handed.filter((tag) => shows(body, tag)));
  return extra.size ? body.filter((part) => !extra.has(part)) : body;
}

/** Whether the language allows a variable with this name. */
const isAllowed = (name: string) => statements(`let ${name}`).list.length === 1;

/** A statement of its own for everything that one declares. */
function single(node: Syntax): Syntax[] {
  const declaration = exportedFrom(node);
  return declaration.type === "VariableDeclaration"
    ? declaration.declarations.map((entry) => ({ ...declaration, declarations: [entry] }))
    : [node];
}

/** Apply offset-preserving TypeScript-erased slices to `source` before writing code. */
function patchedSource(source: string, patches: readonly { start: number; end: number; text: string }[]) {
  if (!patches.length) return source;
  const chars = source.split("");
  for (const { start, end, text } of patches) {
    for (let index = 0; index < text.length && start + index < end && start + index < chars.length; index++)
      chars[start + index] = text[index] ?? " ";
  }
  return chars.join("");
}

/** One function that declares what the scripts declare, does what they do, and returns the content. */
function programOf({ source, scripts, patches }: Reader, body: Content[]): string {
  const all = scripts.flatMap(({ source: code, list }) =>
    list.flatMap(single).map((node) => ({ code, node })),
  );
  const { steps, functions } = constantsIn(all.map(({ node }) => node));
  const names = new Set(scripts.flatMap((script) => [...script.names, ...script.broken.filter(isAllowed)]));
  const states = new Map<string, string>();
  for (const { node } of all) {
    const declaration = exportedFrom(node);
    if (declaration.type !== "VariableDeclaration") continue;
    for (const entry of declaration.declarations) {
      const state = stateOf(entry);
      if (state) states.set(...state);
    }
  }
  const read = new Set(scripts.flatMap((script) => script.names));
  const risky = new Set([...names].filter((name) => !read.has(name)));
  const declared = [...names].map((name) => named(name) + (risky.has(name) ? "=$.m" : ""));
  const scopes: Scope[] = [{ names, states, risky }];
  const written = (areEarly: boolean) =>
    all.map(({ code, node }, at) => {
      const text = isEarly(node) === areEarly ? new Writer(code, scopes, functions).top(node) : "";
      return areEarly ? text : (steps[at] ?? "") + text;
    });
  // Only the statements tell which values may be missing, but a function is there from the start.
  const statements = written(false);
  const early = written(true);
  const content = new Writer(patchedSource(source, patches), scopes).content(body);
  return [
    '($)=>{"use strict";',
    declared.length ? `let ${declared.join(",")};` : "",
    ...early,
    ...statements,
    steps[all.length] ?? "",
    `return[${content.join(",")}]}`,
  ].join("");
}

/**
 * Turn a reply into its words, or into a program for the runtime where it holds more than Markdown. A partial reply
 * shows what is complete so far, and its open tags count as closed. Longer and longer versions of one reply take less
 * work when they share their `code`.
 */
export function compile(reply: string, isPartial = false, code = new Code()): Compiled {
  try {
    return compiled(reply, isPartial, code);
  } catch {
    // Tags inside one another without end fill the stack. Nobody loses the reply over that.
    return { text: reply };
  }
}

function compiled(reply: string, isPartial: boolean, code: Code): Compiled {
  const first = new Reader(reply, { isPartial, code });
  const { source, isMarked, names } = first;
  // Only the whole reply tells which names it declares, and that its tags are more than words.
  const known = { isPartial, names, isMarked, code };
  const whole = isMarked ? new Reader(source, known) : first;
  const { awaited = source.length, held = source.length } = whole;
  // A name that nothing declares so far may still be on its way (longer window while a <script> streams).
  const afterAwaited = source.slice(awaited);
  const waitsForScript = /<script\b/i.test(afterAwaited) && !/<\/script\s*>/i.test(afterAwaited);
  const isWaiting =
    isPartial && source.length - awaited <= (waitsForScript ? maxScriptWait : maxWait) && awaited < held;
  const end = isWaiting ? awaited : held;
  const { body, handed } = isWaiting ? new Reader(source.slice(0, end), known) : whole;
  const until = (text: string) => (end < source.length ? text.trimEnd() : text);
  if (isMarked || whole.hasTable)
    return {
      text: isMarked ? wordsOf(body) : until(source.slice(0, end)),
      program: programOf(whole, without(body, handed)),
    };
  // Words alone keep every character. While they arrive, only the marks that are still open get an end.
  return { text: isPartial ? until(body.join("")) : source };
}
