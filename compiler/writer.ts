import type {
  AnonymousFunctionDeclaration,
  ArrowFunctionExpression,
  CallExpression,
  FunctionDeclaration,
  FunctionExpression,
  NewExpression,
} from "acorn";
import { isInline, meaning, plainName } from "../runtime/elements.ts";
import { fewPlaces, places } from "../runtime/format.ts";
import { changes, controls, hooks, values } from "../runtime/names.ts";
import {
  bound,
  declared,
  everywhere,
  exported,
  filled,
  isComponent,
  isHook,
  isTag,
  type JsxElement,
  type JsxFragment,
  parts,
  type Syntax,
  some,
  writtenName,
} from "./syntax.ts";

// Writes the JavaScript of a reply into its program. The code keeps its meaning, but every loop and function counts
// its turns, whatever can grow without them pays for its size, and values know their names. `$` holds the helpers
// of runtime/index.ts, and a program's own `$` gets another name.

/** What a program tells the runtime about one of its functions. */
export interface Told {
  /** The names of the script that it uses, if it holds nothing else. */
  uses?: readonly string[];
  /** The number of its statement, if it can leave something behind. */
  from?: number;
}

export interface Scope {
  /** Everything that is declared here. */
  names: Set<string>;
  /** The values that a person or a handler can change, each with the name of what sets it. */
  states: Map<string, string>;
  /** Parameters, one of which may hold the event of a handler. */
  given?: Set<string>;
  /** Names whose value may be missing, because working it out can fail. */
  risky?: Set<string>;
}

type Callable =
  | AnonymousFunctionDeclaration
  | ArrowFunctionExpression
  | FunctionDeclaration
  | FunctionExpression;

/** What an answer consists of: words, values between them, and tags with everything inside them. */
export type Content = string | { value: Syntax } | Tag;
export interface Tag {
  name: string;
  attributes: Attribute[];
  body: Content[];
}

/** An attribute has only a name, or a text, a value, a list, or content with the text that its positions refer to. */
export interface Attribute {
  name: string;
  value?: Given;
}
type Given = string | Syntax | { content: Content[]; source: string } | { list: Given[] };

/** What stands for code that a program cannot have. It fails when it runs. */
const nothing = "$.k($.m)";
const isDollar = /^\$+$/;
/** The helpers have the name `$` to themselves. */
export const named = (name: string) => (isDollar.test(name) ? `${name}$` : name);
/** Entries of a list or an object that cost no more than the turn that makes them. */
const freeEntries = 12;
/** Everything that a list or an object holds when it is made. The body of a function comes later. */
const entriesOf = (node: Syntax): number =>
  /Function|^JSX/.test(node.type)
    ? 0
    : parts(node).reduce(
        (total, part) => total + entriesOf(part),
        /^(?:Array|Object)Expression$|^Property$|^Literal$/.test(node.type) ? 1 : 0,
      );
const isIdentifier = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
const keyed = (name: string) => (isIdentifier.test(name) ? name : JSON.stringify(name));

/** The hook that a call belongs to, also as `React.useState`. */
function hookOf(node: Syntax | null | undefined): string | undefined {
  if (node?.type !== "CallExpression") return;
  const { callee } = node;
  if (callee.type === "Identifier") return callee.name.startsWith("use") ? callee.name : undefined;
  const isReact =
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "React";
  return isReact && callee.property.type === "Identifier" ? callee.property.name : undefined;
}

/** `const [n, setN] = useState(0)`, or the same from a hook of the program itself. */
export function stateOf(declarator: Syntax): [string, string] | undefined {
  if (declarator.type !== "VariableDeclarator" || declarator.id.type !== "ArrayPattern") return;
  const [value, set] = declarator.id.elements;
  if (value?.type !== "Identifier" || set?.type !== "Identifier") return;
  const isUsual = plainName(set.name) === plainName(`set${value.name}`);
  return hookOf(declarator.init) === "useState" || isUsual ? [value.name, set.name] : undefined;
}

/** What a function declares for its own body. */
export function scopeOf({
  id,
  params,
  body,
}: Pick<Callable, "params"> & { id?: Callable["id"]; body: Syntax }): Scope {
  const given = new Set(params.flatMap(bound));
  const names = new Set([...given, ...bound(id ?? null)]);
  const states = new Map<string, string>();
  const visit = (part: Syntax) => {
    if (part.type === "FunctionDeclaration" || part.type === "ClassDeclaration")
      for (const name of declared(part)) names.add(name);
    if (/Function|Class/.test(part.type)) return;
    if (part.type === "VariableDeclarator") {
      for (const name of bound(part.id)) names.add(name);
      const state = stateOf(part);
      if (state) states.set(...state);
    }
    parts(part).forEach(visit);
  };
  visit(body);
  return { names, states, given };
}

const isNumber = (node: Syntax) => node.type === "Literal" && typeof node.value === "number";
/** A number with more decimals than a result may keep. */
const isLong = (node: Syntax) =>
  node.type === "Literal" && typeof node.value === "number" && places(node.value) > fewPlaces;
const products = new Set(["*", "/", "%", "**"]);

/** Whether the code takes any value of a part for an answer, such as a yes. */
function isAsked(node: Syntax, part: Syntax): boolean {
  switch (node.type) {
    case "ConditionalExpression":
    case "IfStatement":
    case "WhileStatement":
    case "DoWhileStatement":
    case "ForStatement":
      return part === node.test;
    case "SwitchStatement":
      return part === node.discriminant;
    case "LogicalExpression":
      return true;
    case "UnaryExpression":
      return node.operator === "!";
    case "BinaryExpression":
      return /^[!=]==?$/.test(node.operator);
    case "CallExpression":
    case "NewExpression":
      return part !== node.callee;
    default:
      return false;
  }
}

/** Methods that change what they belong to. */
const mutators = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "set",
  "add",
  "delete",
  "clear",
  "getOrInsert",
  "getOrInsertComputed",
]);

/** The name of the field that code takes, unless it works that out. */
export function fieldOf(node: Syntax): string | undefined {
  if (node.type !== "MemberExpression") return;
  const { property, computed } = node;
  if (property.type === "Literal") return String(property.value);
  return property.type === "Identifier" && !computed ? property.name : undefined;
}

/** What a piece of code changes by itself, and not through its parts. */
export interface Change {
  /** The variables that it reaches it by. */
  names: string[];
  /** Whether it changes something inside of a value, and not only the variable. */
  isInside: boolean;
  /** What it puts there. A result of arithmetic is left out. */
  puts: Syntax[];
}

/** The variables that lead to the places that a piece of code names. */
function rootsOf(node: Syntax): string[] {
  switch (node.type) {
    case "MemberExpression":
      return rootsOf(node.object);
    case "ChainExpression":
      return rootsOf(node.expression);
    case "AssignmentExpression":
      return rootsOf(node.left);
    case "LogicalExpression":
      return [node.left, node.right].flatMap(rootsOf);
    case "ConditionalExpression":
      return [node.consequent, node.alternate].flatMap(rootsOf);
    default:
      return bound(node);
  }
}

export function changeIn(node: Syntax): Change | undefined {
  const at = (target: Syntax, puts: Syntax[]): Change => {
    const places = filled(target);
    const isInside = places.some(({ type }) => /^(?:Member|Chain)/.test(type));
    return { names: places.flatMap(rootsOf), isInside, puts };
  };
  switch (node.type) {
    case "ForInStatement":
    case "ForOfStatement":
      return node.left.type === "VariableDeclaration" ? undefined : at(node.left, [node.right]);
    case "AssignmentExpression":
      return at(node.left, /^(?:|\?\?|\|\||&&)=$/.test(node.operator) ? [node.right] : []);
    case "UpdateExpression":
      return at(node.argument, []);
    case "UnaryExpression":
      return node.operator === "delete" ? at(node.argument, []) : undefined;
    case "CallExpression": {
      const { callee } = node;
      const name = fieldOf(callee);
      if (callee.type !== "MemberExpression" || !name) return;
      if (mutators.has(name)) {
        const names = rootsOf(callee.object);
        const isOrder = /^(?:sort|reverse)$/.test(name);
        // Nobody else has what a call has just made, as in `[...rows].sort()`.
        if (isOrder && !names.length) return;
        return { names, isInside: true, puts: isOrder ? [] : node.arguments };
      }
      const [target, ...puts] = node.arguments;
      // As in `rows.forEach(seen.add, seen)`.
      if (name === "forEach" && target?.type === "MemberExpression")
        return { names: rootsOf(target), isInside: true, puts: [callee.object] };
      const isObject = callee.object.type === "Identifier" && callee.object.name === "Object";
      return isObject && name === "assign" && target
        ? { names: rootsOf(target), isInside: true, puts }
        : undefined;
    }
    default:
      return;
  }
}

/** The variables that a statement changes, which it may leave half done. */
function changed(node: Syntax): string[] {
  const names = new Set<string>();
  some(node, (part) => {
    for (const name of changeIn(part)?.names ?? []) names.add(name);
    return false;
  });
  return [...names];
}
/** These bind their operands less tightly than anything that the writer puts around them. */
const isLoose = ({ type }: Syntax) =>
  /^(?:Sequence|Conditional|Assignment|ArrowFunction|Yield)Expression$/.test(type);
/** Without its spaces, one of these could join its neighbor to another token or to a comment. */
const apart = new Set(["+", "-", "<", ">", "<<", ">>", ">>>", "in", "instanceof"]);
const ended = new Set([
  "ExpressionStatement",
  "VariableDeclaration",
  "ReturnStatement",
  "ThrowStatement",
  "BreakStatement",
  "ContinueStatement",
  "DoWhileStatement",
]);
/** Tags whose parts stand apart, so that the space between them says nothing. */
const layouts = new Set(
  "cells chart gallery grid list map menu picker row rows scene svg table tabs g defs".split(" "),
);
const events = new Set(
  "target currentTarget preventDefault stopPropagation persist key keyCode which".split(" "),
);
/** Whether a function takes the event of a browser apart, as in `({ target }) => …`. */
const isTaken = (params: Syntax[]) => {
  const [first] = params;
  return (
    params.length === 1 &&
    first?.type === "ObjectPattern" &&
    first.properties.length > 0 &&
    first.properties.every(
      (entry) =>
        entry.type === "Property" &&
        !entry.computed &&
        entry.key.type === "Identifier" &&
        events.has(entry.key.name),
    )
  );
};
const isHandler = (name: string) =>
  /^on(?:[A-Z:_-]|(?:click|change|input|submit|select|press|tap|drag|toggle)$)/.test(name) ||
  name === "action";

/** The content of a tag without the indentation that belongs to the layout of the tag. */
function outdented(body: Content[]): Content[] {
  let least = Number.POSITIVE_INFINITY;
  for (const [index, part] of body.entries())
    if (typeof part === "string")
      for (const [line, space = ""] of part.matchAll(/\n([ \t]*)(?![ \t\n])/g)) {
        // Space at the end of a text belongs to a line only when something follows on it.
        const isLast = part.endsWith(line) && index === body.length - 1;
        if (!isLast) least = Math.min(least, space.length);
      }
  if (!least || least === Number.POSITIVE_INFINITY) return body;
  const indent = new RegExp(`\\n[ \\t]{1,${least}}`, "g");
  return body.map((part) => (typeof part === "string" ? part.replace(indent, "\n") : part));
}

const isListed = (text: string) => /^[ \t]*(?:[-*+] |\d+[.)] |#{1,6} |> |\|)/m.test(text);

/** The words between two tags inside JavaScript, where the breaks of the lines belong to the code. */
function spoken(text: string) {
  const lines = text.split(/\r?\n/);
  if (lines.length === 1) return text;
  if (isListed(text)) {
    const indents = lines
      .slice(1)
      .filter((line) => line.trim())
      .map((line) => line.length - line.trimStart().length);
    return lines.map((line, index) => line.slice(index ? Math.min(...indents) : 0)).join("\n");
  }
  return lines
    .map((line, index) => (index ? line.trimStart() : line))
    .map((line, index) => (index < lines.length - 1 ? line.trimEnd() : line))
    .filter(Boolean)
    .join(" ");
}

export class Writer {
  private readonly source: string;
  private readonly scopes: Scope[];
  private readonly functions: ReadonlyMap<Syntax, Told>;
  /** The name of the variable that each call of a hook belongs to. */
  private readonly labels = new Map<Syntax, string>();
  /** Whether the code stands inside a list or an object, which pays for everything in it. */
  private isInside = false;

  /** `source` is the text that the positions in the syntax refer to, and the last scope is the innermost. */
  constructor(source: string, scopes: Scope[], functions: ReadonlyMap<Syntax, Told> = new Map()) {
    this.source = source;
    this.scopes = scopes;
    this.functions = functions;
  }

  private scopeWith(name: string) {
    return this.scopes.findLast(({ names }) => names.has(name));
  }

  private isKnown(name: string) {
    return this.scopeWith(name) !== undefined || everywhere.has(name);
  }

  /** Whether the code runs inside a function, since an answer is drawn without waiting for anything. */
  private get isLater() {
    return this.scopes.some(({ given }) => given);
  }

  private isRisky(node: Syntax) {
    return node.type === "Identifier" && !!this.scopeWith(node.name)?.risky?.has(node.name);
  }

  /** The text between two parts, which holds only keywords, signs, space and comments. */
  private between(from: number, to: number) {
    if (from === to) return "";
    return this.source
      .slice(from, to)
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, (comment) => (comment.includes("\n") ? "\n" : " "))
      .replace(/\s+/g, (space) => (space.includes("\n") ? "\n" : " "))
      .replace(/\s?([{(,;:?=[])\s?/g, "$1")
      .replace(/\s([)\]}])/g, "$1");
  }

  private raw(node: Syntax) {
    return this.source.slice(node.start, node.end);
  }

  /** The node with its parts written anew, or as given. */
  private pieces(node: Syntax, given?: Map<Syntax, string>) {
    let text = "";
    let at = node.start;
    for (const part of parts(node)) {
      text += this.between(at, part.start) + (given?.get(part) ?? this.part(node, part));
      at = part.end;
    }
    return text + this.between(at, node.end);
  }

  /** A part of some code, which has to be there where the code asks about it. */
  private part(node: Syntax, part: Syntax) {
    return this.isRisky(part) && isAsked(node, part) ? `$.k(${this.code(part)})` : this.code(part);
  }

  /** An expression where a comma would end it. */
  private value(node: Syntax) {
    return node.type === "SequenceExpression" ? `(${this.code(node)})` : this.code(node);
  }

  code(node: Syntax): string {
    switch (node.type) {
      case "Identifier":
        return named(node.name);
      case "Literal":
        if (node.regex) return `$.g(${this.raw(node)})`;
        if (isLong(node)) return `$.d(${this.raw(node)})`;
        // Whole numbers without an end could take the engine as long as it lives.
        return typeof node.value === "bigint" ? this.raw(node).slice(0, -1) : this.raw(node);
      case "TemplateLiteral": {
        const texts = node.quasis.map(({ value }) => JSON.stringify(value.cooked ?? value.raw));
        if (!node.expressions.length) return texts[0] ?? '""';
        const all = texts.flatMap((text, index) => {
          const expression = node.expressions[index];
          return [...(text === '""' ? [] : [text]), ...(expression ? [this.value(expression)] : [])];
        });
        return `$.j(${all.join(",")})`;
      }
      case "TaggedTemplateExpression": {
        const { quasis, expressions } = node.quasi;
        const text = quasis.map(({ value }, index) => {
          const expression = expressions[index];
          return value.raw + (expression ? `\${${this.code(expression)}}` : "");
        });
        return `${this.code(node.tag)}\`${text.join("")}\``;
      }
      case "BinaryExpression":
      case "LogicalExpression":
        return this.operation(node);
      case "AssignmentExpression": {
        const { operator, left, right } = node;
        if (operator !== "+=" || isNumber(right)) return this.pieces(node);
        if (left.type === "MemberExpression" && left.object.type !== "Super")
          return `$.u(${this.value(left.object)},${this.keyOf(left)},${this.value(right)})`;
        return `${this.code(left)}=$.a(${this.code(left)},${this.value(right)})`;
      }
      case "ArrayExpression":
      case "ObjectExpression":
        return this.collection(node);
      case "CallExpression":
      case "NewExpression":
        return this.call(node);
      case "MemberExpression": {
        const { object, property, computed } = node;
        if (computed || property.type !== "Identifier") return this.pieces(node);
        const isEvent =
          events.has(property.name) &&
          object.type === "Identifier" &&
          this.scopeWith(object.name)?.given?.has(object.name);
        return this.pieces(
          node,
          new Map([
            [property, property.name],
            ...(isEvent ? ([[object, `$.v(${this.code(object)})`]] as const) : []),
          ]),
        );
      }
      case "Property":
        if (node.shorthand && node.key.type === "Identifier") {
          const { name } = node.key;
          return (named(name) === name ? "" : `${name}:`) + this.code(node.value);
        }
        return this.withKey(node);
      case "PropertyDefinition":
      case "MethodDefinition":
        return this.withKey(node);
      case "VariableDeclarator": {
        const [name] = bound(node.id);
        if (node.init && name) this.labels.set(node.init, name);
        return this.pieces(node);
      }
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        return this.callable(node);
      case "BlockStatement":
        return `{${this.list(node.body)}}`;
      case "StaticBlock":
        return `static{${this.list(node.body)}}`;
      case "SwitchCase":
        return `${node.test ? `case ${this.code(node.test)}` : "default"}:${this.list(node.consequent)}`;
      case "IfStatement": {
        const { consequent, alternate } = node;
        const given = new Map<Syntax, string>([[consequent, this.statement(consequent)]]);
        if (alternate) given.set(alternate, this.statement(alternate));
        return this.pieces(node, given);
      }
      case "LabeledStatement":
        return `${this.code(node.label)}:${this.statement(node.body)}`;
      case "ForStatement":
      case "ForInStatement":
      case "ForOfStatement":
      case "WhileStatement":
      case "DoWhileStatement": {
        if (node.type === "ForOfStatement" && node.await && !this.isLater) return `${nothing};`;
        const { body } = node;
        const inner = body.type === "BlockStatement" ? this.list(body.body) : this.statement(body);
        return this.pieces(node, new Map([[body, `{$.t();${inner}}`]]));
      }
      case "AwaitExpression":
        return this.isLater ? this.pieces(node) : nothing;
      case "ImportExpression":
        return nothing;
      case "MetaProperty":
        return node.meta.name === "import" ? nothing : this.raw(node);
      case "DebuggerStatement":
        return ";";
      case "JSXElement":
      case "JSXFragment":
        return this.element(node);
      default:
        return this.pieces(node);
    }
  }

  /** A field or method, whose own name stays as it is. */
  private withKey(node: Syntax & { key: Syntax; computed: boolean }) {
    const { key, computed } = node;
    return this.pieces(node, computed ? undefined : new Map([[key, this.raw(key)]]));
  }

  /** A list or an object. One turn of a loop could make many entries at once, so those pay for themselves. */
  private collection(node: Extract<Syntax, { type: "ArrayExpression" | "ObjectExpression" }>) {
    const given = new Map<Syntax, string>();
    if (node.type === "ObjectExpression")
      for (const entry of node.properties)
        if (entry.type === "SpreadElement") given.set(entry, `...$.e(${this.value(entry.argument)})`);
    const { isInside } = this;
    this.isInside = true;
    const text = this.pieces(node, given);
    this.isInside = isInside;
    if (isInside) return text;
    const count = entriesOf(node);
    return count > freeEntries ? `($.c(${count}),${text})` : text;
  }

  private keyOf({ property, computed }: Syntax & { property: Syntax; computed: boolean }) {
    return !computed && property.type === "Identifier" ? JSON.stringify(property.name) : this.value(property);
  }

  private operation(node: Extract<Syntax, { type: "BinaryExpression" | "LogicalExpression" }>) {
    const { operator, left, right } = node;
    if (operator === "+" && !isNumber(left) && !isNumber(right))
      return `$.a(${this.value(left)},${this.value(right)})`;
    // `items.length && <card>…</card>` would show a zero for an empty list.
    if (operator === "&&" && isTag(right)) {
      const test = this.part(node, left);
      return `(${isLoose(left) ? `(${test})` : test}?${this.code(right)}:null)`;
    }
    const [before = "", after = ""] = this.between(left.end, right.start).split(operator);
    const sign = apart.has(operator) ? ` ${operator} ` : operator;
    const middle = before.trim() + sign + after.trim();
    // The decimals of a factor say nothing about those of the result.
    const [first, last] = [left, right].map((part) =>
      products.has(operator) && isLong(part) ? this.raw(part) : this.part(node, part),
    );
    return this.between(node.start, left.start) + first + middle + last + this.between(right.end, node.end);
  }

  private call(node: CallExpression | NewExpression): string {
    const { callee, arguments: given } = node;
    const name = callee.type === "Identifier" ? callee.name : "";
    if (name === "Array" && !this.scopeWith(name))
      return `$.n(${given.map((entry) => this.value(entry)).join(",")})`;
    const hook = hookOf(node) ?? "";
    if (!isHook(hook)) return this.pieces(node);
    const label = this.labels.get(node);
    const place = hooks[hook];
    const all = given.map((entry) => this.value(entry));
    if (label && place !== undefined && all.length <= place) {
      while (all.length < place) all.push("undefined");
      all.push(JSON.stringify(label));
    }
    return `${this.code(callee)}(${all.join(",")})`;
  }

  private callable(node: Callable): string {
    const { id, params, body } = node;
    const inner = new Writer(this.source, [...this.scopes, scopeOf(node)], this.functions);
    const { uses, from } = this.functions.get(node) ?? {};
    const steps = ["$.t()", ...(from === undefined ? [] : [`$.f(${from})`])];
    let head = "";
    let start = `${steps.join(";")};`;
    let at = node.start;
    for (const part of [id, ...params]) {
      if (!part) continue;
      const isEvent = part !== id && isTaken(params);
      if (isEvent) start += `let ${inner.code(part)}=$.v($e);`;
      head += this.between(at, part.start) + (isEvent ? "$e" : inner.code(part));
      at = part.end;
    }
    const rest = this.between(at, body.start).trimEnd();
    // The runtime reads this comment at the end of the function.
    const end = uses ? `/*${uses.join()}*/` : "";
    if (body.type === "BlockStatement") return `${head}${rest}{${start}${inner.list(body.body)}${end}}`;
    const arrow = head + rest.slice(0, rest.indexOf("=>") + 2);
    return isTaken(params)
      ? `${arrow}{${start}return ${inner.value(body)}${end}}`
      : `${arrow}(${steps.join()},${inner.value(body)}${end})`;
  }

  list(all: Syntax[]) {
    return all.map((statement) => this.statement(statement)).join("");
  }

  statement(node: Syntax) {
    const text = this.code(node);
    return ended.has(node.type) && !text.endsWith(";") ? `${text};` : text;
  }

  // Programs. A statement of a script fails alone, and the values that it was meant to set are missing then.

  /** A statement of a script. The names that it declares exist already. */
  top(node: Syntax): string {
    switch (node.type) {
      case "ImportDeclaration":
      case "ExportAllDeclaration":
        return "";
      case "ExportNamedDeclaration":
        return node.declaration ? this.top(node.declaration) : "";
      case "ExportDefaultDeclaration": {
        const { declaration } = node;
        if (declaration.type === "Identifier") return "";
        return `${named(exported(node) ?? "")}=${this.code(declaration)};`;
      }
      case "FunctionDeclaration":
        return `${named(node.id?.name ?? "")}=${this.code(node)};`;
      case "ClassDeclaration":
        return this.guarded(`${named(node.id?.name ?? "")}=${this.code(node)}`, bound(node.id));
      case "VariableDeclaration":
        return node.declarations.map((entry) => this.assigned(entry)).join("");
      case "ExpressionStatement":
        if (node.expression.type === "Literal") return "";
        return this.isSafe(node.expression)
          ? this.statement(node)
          : this.guarded(this.statement(node), changed(node));
      default:
        return this.guarded(this.statement(node), changed(node));
    }
  }

  /** A statement that can fail, and the names that have no value then. */
  private guarded(statement: string, names: string[]) {
    const own = names.filter((name) => this.scopeWith(name));
    for (const name of own) this.scopeWith(name)?.risky?.add(name);
    return `$.s(()=>{${statement}}${own.length ? `,v=>${own.map(named).join("=")}=v` : ""});`;
  }

  private assigned(node: Extract<Syntax, { type: "VariableDeclarator" }>): string {
    const { id, init } = node;
    if (!init) return "";
    const text = this.code(node);
    const statement = id.type === "ObjectPattern" ? `(${text});` : `${text};`;
    const isWhole = id.type === "Identifier" || stateOf(node) !== undefined;
    return isWhole && this.isSafe(init) ? statement : this.guarded(statement, bound(id));
  }

  /** Whether the code can run where a failure would take the rest of the answer with it. */
  private isSafe(node: Syntax): boolean {
    const all = (list: (Syntax | null | undefined)[]) => list.every((part) => !part || this.isSafe(part));
    /** The same where the code works with the values, which a missing one refuses. */
    const used = (...list: Syntax[]) => list.every((part) => !this.isRisky(part) && this.isSafe(part));
    switch (node.type) {
      case "Literal":
      case "ArrowFunctionExpression":
      case "FunctionExpression":
      case "JSXElement":
      case "JSXFragment":
        return true;
      case "Identifier":
        return this.isKnown(node.name);
      case "TemplateLiteral":
        return used(...node.expressions);
      case "UnaryExpression":
        return used(node.argument);
      case "BinaryExpression":
        return !/^i/.test(node.operator) && used(node.left, node.right);
      case "LogicalExpression":
        return used(node.left, node.right);
      case "ConditionalExpression":
        return used(node.test) && all([node.consequent, node.alternate]);
      case "ArrayExpression":
        return all(node.elements);
      case "ObjectExpression":
        return node.properties.every(
          (entry) => entry.type === "Property" && !entry.computed && this.isSafe(entry.value),
        );
      case "CallExpression":
        return Object.hasOwn(hooks, hookOf(node) ?? "") || /^use(?:Layout)?Effect$/.test(hookOf(node) ?? "")
          ? used(...node.arguments)
          : false;
      default:
        return false;
    }
  }

  private safely(node: Syntax) {
    if (this.isSafe(node)) return this.value(node);
    const text = this.value(node);
    return `$.s(()=>${text.startsWith("{") ? `(${text})` : text})`;
  }

  // Tags

  private element(node: JsxElement | JsxFragment): string {
    const all = node.children.flatMap((child) => this.child(child));
    if (node.type === "JSXFragment") return this.tag("", [], all);
    const attributes = node.openingElement.attributes.map((entry): Attribute => {
      if (entry.type === "JSXSpreadAttribute") return { name: "...", value: entry.argument };
      const { value } = entry;
      if (!value) return { name: writtenName(entry.name) };
      return {
        name: writtenName(entry.name),
        value:
          value.type === "JSXExpressionContainer"
            ? value.expression
            : value.type === "Literal"
              ? String(value.value)
              : value,
      };
    });
    return this.tag(writtenName(node.openingElement.name), attributes, all);
  }

  /** What stands inside a tag of JavaScript. */
  private child(node: Syntax): string[] {
    if (node.type === "JSXText") {
      const text = spoken(node.value);
      return text ? [JSON.stringify(text)] : [];
    }
    if (node.type !== "JSXExpressionContainer") return [this.code(node)];
    return node.expression.type === "JSXEmptyExpression" ? [] : [this.words(node.expression)];
  }

  /** A value among the words of the answer. */
  words(node: Syntax): string {
    if (isTag(node)) return this.code(node);
    if (node.type === "Literal" && typeof node.value === "string") return JSON.stringify(node.value);
    if (node.type === "Literal" && typeof node.value === "number") return JSON.stringify(String(node.value));
    if (node.type === "TemplateLiteral" && !node.expressions.length) return this.code(node);
    return this.isSafe(node) ? `$.x(${this.value(node)})` : `$.x(()=>${this.arrowed(node)})`;
  }

  private arrowed(node: Syntax) {
    const text = this.value(node);
    return text.startsWith("{") ? `(${text})` : text;
  }

  /** The content of the answer or of the tag with this name, part by part. */
  content(body: Content[], tag?: string): string[] {
    const all = tag === undefined ? body : outdented(body);
    const isApart = tag !== undefined && layouts.has(meaning(tag));
    const isBlock = (part: Content | undefined) =>
      isApart || part === undefined || (typeof part === "object" && "name" in part && !isInline(part.name));
    return all.flatMap((part, index) => {
      if (typeof part === "object") return ["value" in part ? this.words(part.value) : this.whole(part)];
      const next = all[index + 1];
      let text = index ? part : part.replace(/^(?:[ \t]*\n)+/, "");
      if (next === undefined) text = text.replace(/\s*\n\s*$/, "");
      // A component after the marker of a list stands alone, and the marker would point at nothing.
      else if (isBlock(next)) text = text.replace(/(^|\n)[ \t]*(?:[-*+]|\d+[.)])[ \t]*$/, "$1");
      // Space parts words from each other. A component stands apart on its own, but only an empty line keeps it off
      // the line of the words beside it.
      if (!text.trim()) {
        const components = [all[index - 1], next].filter(isBlock).length;
        const isKept = !components || (components === 1 && index > 0 && /\n\s*\n/.test(text));
        text = isKept ? text.replace(/\s*\n\s*\n\s*/, "\n\n") : "";
      }
      return text ? [JSON.stringify(text)] : [];
    });
  }

  private whole({ name, attributes, body }: Tag) {
    return this.tag(name, attributes, this.content(body, name));
  }

  /** A tag with everything inside it, which is written already. */
  tag(name: string, attributes: Attribute[], content: string[]): string {
    const [root = "", ...rest] = name.split(".");
    const isOwn = isComponent(root) && this.scopeWith(root) && rest.every((step) => isIdentifier.test(step));
    const type = isOwn ? [named(root), ...rest].join(".") : JSON.stringify(name);
    const properties = this.properties(name, attributes);
    return `$.h(${[type, ...(properties || content.length ? [properties || "0"] : []), ...content].join(",")})`;
  }

  private properties(tag: string, attributes: Attribute[]): string {
    const isControl = controls.has(meaning(tag));
    const isHeard = attributes.some(({ name }) => name === "..." || changes.includes(plainName(name)));
    const all: string[] = [];
    for (const { name: given, value } of attributes) {
      if (given === "...") {
        if (isPart(value)) all.push(`...${this.safely(value)}`);
        continue;
      }
      const name = given.replace(/^bind:/, "");
      all.push(`${keyed(name)}:${this.attribute(name, value)}`);
      // A control that only shows a value of the program also changes it.
      const isBound = !isHeard && (name !== given || (isControl && values.has(plainName(name))));
      const set = isBound && isPart(value) ? this.setter(value) : undefined;
      if (set) all.push(`onChange:${set}`);
    }
    if (isControl && this.isSaid(attributes)) all.push("isSaid:true");
    return all.length ? `{${all.join(",")}}` : "";
  }

  /** Whether the label of a control gives its value already, so that it does not have to show twice. */
  private isSaid(attributes: Attribute[]) {
    const [label, value] = ["label", "value"].map(
      (wanted) => attributes.find(({ name }) => plainName(name) === wanted)?.value,
    );
    if (!isPart(value) || typeof label !== "object") return false;
    const text = this.raw(value);
    if ("content" in label)
      return label.content.some(
        (part) =>
          typeof part === "object" &&
          "value" in part &&
          label.source.slice(part.value.start, part.value.end) === text,
      );
    return (
      isPart(label) &&
      label.type === "TemplateLiteral" &&
      label.expressions.some((part) => this.raw(part) === text)
    );
  }

  private attribute(name: string, value: Given | undefined): string {
    if (value === undefined) return "true";
    if (typeof value === "string") return JSON.stringify(value);
    if ("list" in value) return `[${value.list.map((entry) => this.attribute(name, entry)).join(",")}]`;
    if ("content" in value) {
      const writer = new Writer(value.source, this.scopes, this.functions);
      return writer.tag("", [], writer.content(value.content));
    }
    if (!isHandler(name)) return this.safely(value);
    const isFunction = /Function/.test(value.type) || hookOf(value) !== undefined;
    // `onClick={add(1)}` means what happens on a click, not while the answer is drawn.
    const isAct =
      !isFunction && some(value, ({ type }) => /^(?:Call|Assignment|Update)Expression$/.test(type));
    return isAct ? `(...a)=>$.r(${this.value(value)},...a)` : this.safely(value);
  }

  /** What changes the value that this expression reads, when that is a value of the program. */
  private setter(node: Syntax): string | undefined {
    const place = node.type === "ChainExpression" ? node.expression : node;
    if (place.type === "Identifier") return this.scopeWith(place.name)?.states.get(place.name);
    if (place.type !== "MemberExpression") return;
    let root: Syntax = place;
    while (root.type === "MemberExpression" || root.type === "ChainExpression")
      root = root.type === "ChainExpression" ? root.expression : root.object;
    const all = this.scopes.flatMap(({ states }) => [...states.values()]);
    if (root.type !== "Identifier" || !this.scopeWith(root.name) || !all.length) return;
    const text = `$.p([${all.map(named).join(",")}],${this.value(place.object)},${this.keyOf(place)})`;
    return place.object.type === "Identifier" ? text : `$.s(()=>${text})`;
  }
}

const isPart = (value: Given | undefined): value is Syntax => typeof value === "object" && "type" in value;
