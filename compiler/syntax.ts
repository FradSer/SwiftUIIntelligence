import { type AnyNode, type Expression, type Options, Parser, type TokenType, tokTypes } from "acorn";
import jsx from "acorn-jsx";
import { provided, language } from "../runtime/names.ts";
import { stripTypeScript } from "./typescript.ts";

// Reads the JavaScript of a reply, together with the tags inside it.

interface Base {
  start: number;
  end: number;
}
export interface JsxIdentifier extends Base {
  type: "JSXIdentifier";
  name: string;
}
export interface JsxNamespacedName extends Base {
  type: "JSXNamespacedName";
  namespace: JsxIdentifier;
  name: JsxIdentifier;
}
export interface JsxMember extends Base {
  type: "JSXMemberExpression";
  object: JsxName;
  property: JsxIdentifier;
}
export type JsxName = JsxIdentifier | JsxNamespacedName | JsxMember;
export interface JsxAttribute extends Base {
  type: "JSXAttribute";
  name: JsxName;
  value: Syntax | null;
}
export interface JsxSpread extends Base {
  type: "JSXSpreadAttribute";
  argument: Expression;
}
export interface JsxOpening extends Base {
  type: "JSXOpeningElement";
  name: JsxName;
  attributes: (JsxAttribute | JsxSpread)[];
}
interface JsxClosing extends Base {
  type: "JSXClosingElement" | "JSXOpeningFragment" | "JSXClosingFragment";
}
export interface JsxElement extends Base {
  type: "JSXElement";
  openingElement: JsxOpening;
  children: Syntax[];
}
export interface JsxFragment extends Base {
  type: "JSXFragment";
  children: Syntax[];
}
interface JsxText extends Base {
  type: "JSXText";
  value: string;
}
interface JsxContainer extends Base {
  type: "JSXExpressionContainer";
  expression: Syntax;
}
interface JsxEmpty extends Base {
  type: "JSXEmptyExpression";
}

export type Syntax =
  | AnyNode
  | JsxName
  | JsxAttribute
  | JsxSpread
  | JsxOpening
  | JsxClosing
  | JsxElement
  | JsxFragment
  | JsxText
  | JsxContainer
  | JsxEmpty;

/** The parts of the parser that its types keep to themselves. */
interface Tokens {
  input: string;
  type: TokenType;
  start: number;
  pos: number;
  nextToken(): void;
  parseExpression(): Expression;
  parseStatement(context: null, isTop: boolean, exports: object): Syntax;
  parseSubscript(base: Syntax, ...rest: unknown[]): Syntax;
}
type Reading = new (options: Options, input: string, at: number) => Tokens;

/** Whether a name is that of a hook. */
export const isHook = (name: string) => /^use[A-Z]/.test(name);

/** Pass over the kind of a value that TypeScript lets a hook name, as in `useState<number>(0)`. */
const Reading = class extends (Parser.extend(jsx()) as unknown as Reading) {
  override parseSubscript(base: Syntax, ...rest: unknown[]) {
    const name = base.type === "MemberExpression" ? base.property : base;
    const kind = /<[^()]*?>(?=\()/y;
    kind.lastIndex = this.start;
    if (name.type === "Identifier" && isHook(name.name) && kind.test(this.input)) {
      this.pos = kind.lastIndex;
      this.nextToken();
    }
    return super.parseSubscript(base, ...rest);
  }
};

// A module is strict and has no comments in the style of HTML, which an engine would read differently.
const options: Options = { ecmaVersion: 2022, sourceType: "module" };

/** How many characters the reading of a reply looked at. Braces that never close make it look at the same ones again. */
export const effort = { spent: 0 };

export interface Braced {
  node?: Syntax;
  isSpread?: true;
  end: number;
  /** TypeScript-erased copy of the source slice when erasure was needed to parse. */
  cleaned?: { start: number; end: number; text: string };
}

/** What stands between the brace at this place and the one that closes it. Nothing comes back unless it is readable. */
function parseBraced(source: string, start: number): Braced | undefined {
  const tokens = new Reading(options, source, start + 1);
  try {
    tokens.nextToken();
    if (tokens.type === tokTypes.braceR) return { end: tokens.start + 1 };
    const isSpread = tokens.type === tokTypes.ellipsis;
    if (isSpread) tokens.nextToken();
    const node = tokens.parseExpression();
    if (tokens.type !== tokTypes.braceR) return;
    return { node, ...(isSpread && { isSpread }), end: tokens.start + 1 };
  } catch {
    // A text can also be nested more deeply than the parser can follow.
    return;
  } finally {
    effort.spent += tokens.pos - start;
  }
}

export function braced(source: string, start: number): Braced | undefined {
  const direct = parseBraced(source, start);
  if (direct) return direct;
  // Retry with offset-preserving TypeScript erasure only when raw JS/JSX parsing fails.
  const limit = Math.min(source.length, start + 4_000);
  const window = source.slice(start + 1, limit);
  if (!/(?:\bas\b|\bsatisfies\b|!|:|<)/.test(window)) return;
  const cleanedSlice = stripTypeScript(window);
  if (cleanedSlice === window) return;
  const padded = `${source.slice(0, start + 1)}${cleanedSlice}${source.slice(limit)}`;
  const retried = parseBraced(padded, start);
  if (!retried) return;
  return {
    ...retried,
    cleaned: { start: start + 1, end: retried.end, text: cleanedSlice.slice(0, retried.end - (start + 1)) },
  };
}

/** A script with more broken statements than this is beyond repair. */
const mostBroken = 20;

interface Statements {
  /** Exact source matching AST offsets (spaces replace erased TypeScript syntax when erasure was used). */
  source: string;
  list: Syntax[];
  broken: string[];
}

/** The statements of a script, and the parts of it that cannot be read. */
function parseStatements(source: string): Statements {
  const list: Syntax[] = [];
  const broken: string[] = [];
  let at = 0;
  while (at < source.length) {
    let start = at;
    try {
      const tokens = new Reading(options, source, at);
      tokens.nextToken();
      start = tokens.start;
      while (tokens.type !== tokTypes.eof) {
        start = tokens.start;
        list.push(tokens.parseStatement(null, true, {}));
      }
      break;
    } catch {
      if (start > at && source.slice(at, start).trim()) {
        // The parser may have refused a name for having it already. It starts again without that knowledge.
        at = start;
        continue;
      }
      // Go on with the next line that starts as far left as this statement.
      const indent = /[ \t]*$/.exec(source.slice(0, start))?.[0] ?? "";
      const next = new RegExp(`\\n${indent}(?=[\\p{L}_$])`, "gu");
      next.lastIndex = start;
      const end = broken.length < mostBroken && next.exec(source) ? next.lastIndex : source.length;
      broken.push(source.slice(start, end));
      at = end;
    }
  }
  return { source, list, broken };
}

export function statements(source: string): Statements {
  const direct = parseStatements(source);
  if (!direct.broken.length) return direct;
  const cleaned = stripTypeScript(source);
  if (cleaned === source) return direct;
  const retried = parseStatements(cleaned);
  // Keep TypeScript-erased output only when it strictly improves the parse.
  return retried.broken.length < direct.broken.length ||
    (retried.broken.length === direct.broken.length && retried.list.length > direct.list.length)
    ? retried
    : direct;
}

/** The code of one reply. While it arrives, each version repeats the last one, so nothing is read twice. */
export class Code {
  private readonly values = new Map<number, { text: string; read: Braced }>();
  private readonly scripts = new Map<string, Statements>();

  braced(source: string, start: number) {
    const known = this.values.get(start);
    if (known && source.startsWith(known.text, start)) {
      effort.spent += known.text.length;
      return known.read;
    }
    const read = braced(source, start);
    if (read) this.values.set(start, { text: source.slice(start, read.end), read });
    return read;
  }

  statements(source: string) {
    const read = this.scripts.get(source) ?? statements(source);
    this.scripts.set(source, read);
    return read;
  }
}

/** Work something out only once for a piece of code. */
export function once<Result>(work: (node: Syntax) => Result) {
  const known = new WeakMap<Syntax, Result>();
  return (node: Syntax): Result => {
    const found = known.get(node);
    if (found !== undefined) return found;
    const result = work(node);
    known.set(node, result);
    return result;
  };
}

const isSyntax = (value: unknown): value is Syntax =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

/** What a piece of code consists of, in the order of the text. */
export const parts = once((node): readonly Syntax[] =>
  Object.values(node)
    .flat()
    .filter(isSyntax)
    .sort((left, right) => left.start - right.start),
);

/** The places that a pattern fills. */
export function filled(pattern: Syntax | null): Syntax[] {
  switch (pattern?.type) {
    case undefined:
      return [];
    case "ObjectPattern":
      return pattern.properties.flatMap((property) =>
        filled("value" in property ? property.value : property),
      );
    case "ArrayPattern":
      return pattern.elements.flatMap(filled);
    case "AssignmentPattern":
      return filled(pattern.left);
    case "RestElement":
      return filled(pattern.argument);
    default:
      return [pattern as Syntax];
  }
}

/** The names that a pattern declares. */
export const bound = (pattern: Syntax | null): string[] =>
  filled(pattern).flatMap((place) => (place.type === "Identifier" ? [place.name] : []));

/** What a statement exports, or the statement itself. */
export const exportedFrom = (node: Syntax): Syntax =>
  ((node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") &&
    node.declaration) ||
  node;

/** The names that a statement gives to everything after it. */
export function declared(statement: Syntax): string[] {
  switch (statement.type) {
    case "VariableDeclaration":
      return statement.declarations.flatMap(({ id }) => bound(id));
    case "FunctionDeclaration":
    case "ClassDeclaration":
      return bound(statement.id);
    case "ExportNamedDeclaration":
      return statement.declaration ? declared(statement.declaration) : [];
    case "ExportDefaultDeclaration":
      return statement.declaration.type === "Identifier" ? [] : [exported(statement) ?? ""];
    default:
      return [];
  }
}

/** The component that a script hands over with `export default`. One without a name gets one. */
export function exported(statement: Syntax): string | undefined {
  if (statement.type !== "ExportDefaultDeclaration") return;
  const { declaration } = statement;
  if (declaration.type === "Identifier") return declaration.name;
  return ("id" in declaration && declaration.id?.name) || "Answer";
}

const word = "[\\p{L}_$][\\p{L}\\p{N}_$]*";

/** The names that a part of a script declares although it cannot be read. */
export const mentioned = (source: string) =>
  [
    ...source.matchAll(new RegExp(`\\b(?:const|let|var|function|class)\\s+(${word}|[[{][^=]*)`, "gu")),
  ].flatMap(([, names = ""]) => names.match(new RegExp(word, "gu")) ?? []);

/** As in React, a component of the program itself starts with a capital letter. */
export const isComponent = (name: string) => /^[\p{Lu}_$]/u.test(name);

export function writtenName(name: JsxName): string {
  if (name.type === "JSXIdentifier") return name.name;
  return name.type === "JSXNamespacedName"
    ? `${name.namespace.name}:${name.name.name}`
    : `${writtenName(name.object)}.${name.property.name}`;
}

/** The names that a function declares with `var`, in whichever block of it they stand. */
const hoisted = (node: Syntax): string[] =>
  /Function/.test(node.type)
    ? []
    : [
        ...(node.type === "VariableDeclaration" && node.kind === "var" ? declared(node) : []),
        ...parts(node).flatMap(hoisted),
      ];

/** Code whose own names mean nothing to the code around it. */
const closed = /Function|^(?:Block|For|SwitchS|Catch|Static|ClassE)/;

/** The names that a piece of code takes from around itself. */
function outside(withTags: boolean) {
  const find = once((node): ReadonlySet<string> => {
    const used = new Set<string>();
    const own = new Set(/Function/.test(node.type) ? parts(node).flatMap(hoisted) : []);
    const declare = (pattern?: Syntax | null) => {
      for (const name of bound(pattern ?? null)) own.add(name);
    };
    const visit = (part: Syntax): void => {
      if (part.type === "FunctionDeclaration") declare(part.id);
      if (part !== node && closed.test(part.type)) {
        for (const name of find(part)) used.add(name);
        return;
      }
      switch (part.type) {
        case "Identifier":
          used.add(part.name);
          return;
        case "MemberExpression":
          visit(part.object);
          if (part.computed) visit(part.property);
          return;
        case "Property":
        case "PropertyDefinition":
        case "MethodDefinition":
          if (part.computed) visit(part.key);
          if (part.value) visit(part.value);
          return;
        case "LabeledStatement":
          visit(part.body);
          return;
        case "BreakStatement":
        case "ContinueStatement":
        case "MetaProperty":
          return;
        case "JSXOpeningElement": {
          const [name = ""] = writtenName(part.name).split(".");
          if (withTags && isComponent(name)) used.add(name);
          break;
        }
        case "FunctionDeclaration":
        case "FunctionExpression":
        case "ArrowFunctionExpression":
          declare(part.id);
          part.params.forEach(declare);
          break;
        case "VariableDeclarator":
        case "ClassDeclaration":
        case "ClassExpression":
          declare(part.id);
          break;
        case "CatchClause":
          declare(part.param);
      }
      // A pattern holds code too, for what is missing.
      parts(part).forEach(visit);
    };
    visit(node);
    for (const name of own) used.delete(name);
    return used;
  });
  return find;
}

export const free = outside(false);
/** The same with the names of its components, some of which the program declares. */
export const needed = outside(true);

/** Whether some part of the code meets a condition. */
export const some = (node: Syntax, condition: (part: Syntax) => boolean): boolean =>
  condition(node) || parts(node).some((part) => some(part, condition));

export const isTag = ({ type }: Syntax) => type === "JSXElement" || type === "JSXFragment";

/** The names that every program has. */
export const everywhere: ReadonlySet<string> = new Set([...language, ...provided]);
