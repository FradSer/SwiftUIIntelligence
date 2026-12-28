import type { Literal } from "acorn";
import {
  declared,
  everywhere,
  exportedFrom,
  free,
  isHook,
  needed,
  once,
  parts,
  type Syntax,
  some,
} from "./syntax.ts";
import { changeIn, fieldOf, named, scopeOf, type Told } from "./writer.ts";

// A script runs again for every picture of its reply, like the body of a component. People also write into it what
// belongs outside, such as a list whose entries a state holds and an effect follows. The runtime therefore keeps a
// constant one object for as long as it comes out the same (`$.o`). This finds the moment for that: the constant is
// complete, and nothing else has taken hold of it yet. All statements stay as they are and where they are.
//
// No value may ever change because of that. Whoever else could hold a part of a constant is therefore accounted for:
// - Another constant that is not complete. Whatever works on the same ones belongs to one group with them.
// - A constant that is complete. The runtime looks into it again (`$.w`) once something may have put a part there.
// - A function that keeps something for itself. Where a name can lead to one, the runtime looks at what a statement
//   works with (`$.q`) and at what it made (`$.y`).
// - A function that nobody calls by its name. Each one that can leave something behind says so when it runs (`$.f`),
//   and the program says which ones the next statement can run (`$.i`). After any other one, all constants are new.

type Names = ReadonlySet<string>;

// What a piece of code does

const isFunction = (node: Syntax | null | undefined) => !!node && /Function/.test(node.type);
/** Whether a call of it runs other code. */
const isCallable = (node: Syntax | null | undefined) => !!node && /Function|^Class/.test(node.type);

/** What the language has for work with nothing but numbers and texts. */
const arithmetic = new Set(
  "Math Number String Boolean parseInt parseFloat isNaN isFinite undefined NaN Infinity".split(" "),
);

const isArithmetic = (node: Syntax) => {
  if (node.type !== "CallExpression") return false;
  const { callee } = node;
  const base = callee.type === "MemberExpression" ? callee.object : callee;
  return base.type === "Identifier" && arithmetic.has(base.name);
};

/** Whether code results in a number, a text or the like, which holds nothing and which nobody can change. */
const isPlain = (node: Syntax | null | undefined): boolean =>
  !node ||
  (node.type === "Literal" && !("regex" in node && node.regex)) ||
  /^(?:TemplateLiteral|(?:Unary|Binary|Update)Expression)$/.test(node.type) ||
  (node.type === "ConditionalExpression" && isPlain(node.consequent) && isPlain(node.alternate)) ||
  (node.type === "AssignmentExpression" && !!changeIn(node)?.puts.every(isPlain)) ||
  isArithmetic(node);

/** Whether a statement does more than make a value. The functions in it wait until somebody calls them. */
const acts = once((statement): boolean => {
  // Taking a list apart can run a function that yields its entries.
  const does = (node: Syntax): boolean =>
    /^(?:(?:Call|New|TaggedTemplate)Expression|SpreadElement|ArrayPattern)$/.test(node.type) ||
    !!changeIn(node) ||
    (!isFunction(node) && parts(node).some(does));
  return !declared(statement).length || does(statement);
});

/** The names whose values a statement takes itself. What only its functions use can wait until they run. */
const taken = once((statement): Names => {
  const names = new Set<string>();
  const visit = (node: Syntax) => {
    if (isFunction(node)) return;
    if (node.type === "Identifier" || node.type === "JSXIdentifier") names.add(node.name);
    parts(node).forEach(visit);
  };
  visit(statement);
  return names;
});

/** Whether code can run a function of the language that changes something, such as `push`, without naming it. */
const isBlind = (node: Syntax) =>
  /^(?:call|apply|bind)$/.test(fieldOf(node) ?? "") ||
  (node.type === "CallExpression" && node.callee.type === "MemberExpression" && !fieldOf(node.callee));

/** Whether code does what neither the compiler nor the runtime sees. */
const hides = (statement: Syntax) =>
  some(statement, (part) => {
    // Fields that run code of their own, or that nobody finds.
    if (part.type === "Identifier") return /^(?:Symbol|prototype|definePropert(?:y|ies))$/.test(part.name);
    if ("kind" in part && /^[gs]et$/.test(part.kind)) return true;
    // A function of the language with another name, as in `const add = list.push.bind(list)`.
    return fieldOf(part) === "bind" && "object" in part && part.object.type === "MemberExpression";
  });

/** The names that a statement declares for itself alone. */
const ownOf = (statement: Syntax): Names[] =>
  declared(statement).length ? [] : [scopeOf({ params: [], body: statement }).names];

/** What code leaves behind when it runs together with all functions in it. */
interface Traces {
  /** The names of the script that it changes. */
  names: Set<string>;
  /** Those of them that it gives something else than a number or a text. */
  filled: Set<string>;
  /** Whether it changes what it has under another name, such as a parameter, and can store something there. */
  isHidden: boolean;
  /** Whether it can put an object into another one. */
  isPut: boolean;
}

const tracesOf = once((statement): Traces => {
  const traces: Traces = { names: new Set(), filled: new Set(), isHidden: false, isPut: false };
  const visit = (node: Syntax, around: Names[]) => {
    const scopes = "params" in node ? [scopeOf(node).names, ...around] : around;
    const { names, isInside, puts } = changeIn(node) ?? { names: [], isInside: false, puts: [] };
    const places = names.map((name) => scopes.findIndex((own) => own.has(name)));
    const isPut = !puts.every(isPlain);
    for (const [index, name] of names.entries()) {
      // A block can have a name of its own that means something else beside it.
      if (places[index] !== -1 && !needed(statement).has(name)) continue;
      traces.names.add(name);
      if (isPut) traces.filled.add(name);
    }
    if (isInside && isPut) traces.isPut = true;
    if (isInside ? !places.length || places.some((at) => at >= 0) : isPut && places.some((at) => at > 0))
      traces.isHidden = true;
    if (isBlind(node)) traces.isHidden = traces.isPut = true;
    for (const part of parts(node)) visit(part, scopes);
  };
  visit(statement, ownOf(statement));
  return traces;
});

/** The functions of a statement that can leave something behind when they run, without those inside of them. */
const leaving = once((statement): readonly Syntax[] => {
  const outermost = (node: Syntax): Syntax[] => (isFunction(node) ? [node] : parts(node).flatMap(outermost));
  return outermost(statement).filter((node) => {
    const { names, isHidden, isPut } = tracesOf(node);
    return names.size > 0 || isHidden || isPut;
  });
});

/** Whether code means the object that it belongs to. */
const isBound = once(
  (node): boolean => /^(?:Super|ThisExpression)$/.test(node.type) || parts(node).some(isBound),
);

/** Whether a function has values of the functions and blocks around it. */
const isClosure = (node: Syntax, around: Names[]) =>
  [...needed(node)].some((name) => around.some((own) => own.has(name))) ||
  // The one of an arrow is that of the code around it.
  (/^Arrow/.test(node.type) && isBound(node));

/** Methods of the language that call what they get and forget it. */
const callers = new Set(
  "every filter find findIndex findLast findLastIndex flatMap forEach map reduce reduceRight some sort toSorted".split(
    " ",
  ),
);

/** Whether code gives a value of its own a method with such a name. */
const isCaller = (node: Syntax) => {
  if (node.type === "AssignmentExpression") return callers.has(fieldOf(node.left) ?? "");
  if (!("computed" in node && "key" in node && node.key) || node.computed) return false;
  const name = "name" in node.key ? node.key.name : String((node.key as Literal).value);
  return callers.has(name) && !isPlain(node.value);
};

/** Whether code makes something other than a function that can hold an object where nobody finds it. */
const isStore = (node: Syntax) =>
  /^(?:Class|Yield)/.test(node.type) ||
  (node.type === "Identifier" && /^Weak(?:Map|Set)$/.test(node.name)) ||
  fieldOf(node) === "bind";

/** Whether what a part of some code gives ends there, as in a sum, or is what the code results in. */
function isGiven(node: Syntax, part: Syntax): boolean {
  switch (node.type) {
    case "ArrowFunctionExpression":
      return part === node.body;
    case "CallExpression":
      return part === node.callee || isArithmetic(node);
    case "ConditionalExpression":
    case "IfStatement":
      return part === node.test;
    default:
      return /^(?:(?:Return|Expression)Statement|(?:Binary|Unary)Expression|TemplateLiteral)$/.test(
        node.type,
      );
  }
}

/**
 * Whether a value is made of nothing but numbers and texts, by code that makes nothing else but the functions that it
 * results in. None of them can keep an object that the script gets to see later.
 */
const isBare = once((value): boolean => {
  const makes = (node: Syntax, isResult: boolean): boolean => {
    if (/^(?:Object|Array(?!ow)|New|Class|TaggedTemplate|Spread|Rest|JSX|Yield)/.test(node.type)) return true;
    if (node.type === "Literal" && "regex" in node && node.regex) return true;
    if (node.type === "CallExpression" && !isArithmetic(node))
      if (!isResult || node.callee.type === "MemberExpression") return true;
    if (isFunction(node) && !isResult) return true;
    return parts(node).some((part) => makes(part, isGiven(node, part)));
  };
  return !tracesOf(value).isHidden && !makes(value, true);
});

/** Whether a call of this gives something that changes with time, or starts something that goes on later. */
const isLive = (name: string) =>
  isHook(name) ||
  /^(?:React|Promise|queueMicrotask|requestAnimationFrame|set(?:Timeout|Interval))$/.test(name);

// What a script consists of

/** What a statement leaves behind together with the functions that it gets by their names, or by what holds them. */
interface Effects extends Traces {
  /** The numbers of the statements that those functions belong to. */
  sources: number[];
}

/** A statement that declares a name, and what it gives to it. For a part of something, that is the declaration. */
interface Maker {
  statement: Syntax;
  value: Syntax | null | undefined;
  /** Whether another statement can give it another value. */
  isVariable: boolean;
}

function makerOf(statement: Syntax): Maker {
  const node = exportedFrom(statement);
  if (node.type !== "VariableDeclaration") return { statement, value: node, isVariable: false };
  const [entry] = node.declarations;
  const value = entry?.id.type === "Identifier" ? entry.init : entry;
  return { statement, value, isVariable: node.kind !== "const" };
}

/** Whether a statement declares a function that is there from the start. */
export const isEarly = (statement: Syntax) => exportedFrom(statement).type === "FunctionDeclaration";

/** A script that declares more than this is no work of a person or a model, and it does without. */
const mostNames = 200;
const mostSources = 50;

class Script {
  readonly statements: readonly Syntax[];
  readonly makers = new Map<string, Maker>();
  /** The statements that declare or use each name. */
  readonly users = new Map<string, Syntax[]>();
  /** The names whose value follows a state or the like. */
  readonly moving = new Set(["globalThis"]);
  /** The statements that have nothing to do with those. */
  readonly fixed: Set<Syntax>;
  /** The names that can get something else than a number or a text later, for themselves or as a part. */
  private readonly filled = new Set<string>();
  /** What each statement can leave behind, unless too many can. */
  readonly effects: ReadonlyMap<Syntax, Effects> | undefined;
  /** Whether a method of the script has the name of one that forgets what it gets. */
  private readonly hasCallers: boolean;

  constructor(statements: readonly Syntax[]) {
    this.statements = statements;
    this.fixed = new Set(statements);
    this.hasCallers = statements.some((statement) => some(statement, isCaller));
    for (const statement of statements) {
      for (const name of declared(statement)) {
        if (this.makers.has(name)) this.moving.add(name);
        this.makers.set(name, makerOf(statement));
        this.use(name, statement);
      }
      for (const name of needed(statement)) this.use(name, statement);
      for (const name of tracesOf(statement).filled) this.filled.add(name);
    }
    // Whoever calls a function that calls a hook gets something that moves. Whoever only names it does not. Both loops
    // come to the names that they add on their way.
    const live = new Set([...this.users.keys()].filter(isLive));
    for (const name of live)
      for (const statement of this.users.get(name) ?? [])
        if (acts(statement)) this.move(statement);
        else for (const own of declared(statement)) live.add(own);
    // Whatever takes something that moves moves with it, and so does what it changes.
    for (const name of this.moving) for (const statement of this.users.get(name) ?? []) this.move(statement);
    this.effects = this.findEffects();
  }

  private use(name: string, statement: Syntax) {
    const list = this.users.get(name);
    if (list) list.push(statement);
    else this.users.set(name, [statement]);
  }

  private move(statement: Syntax) {
    if (!this.fixed.delete(statement)) return;
    for (const name of [...declared(statement), ...tracesOf(statement).names]) this.moving.add(name);
  }

  /** Whether a name stands for something that has only numbers and texts to hide. */
  isBare(name: string) {
    const maker = this.makers.get(name);
    if (!maker) return arithmetic.has(name);
    return !!maker.value && isBare(maker.value) && !this.filled.has(name);
  }

  /** Something may get into these in a way that is not in sight. */
  fill(names: Iterable<string>) {
    for (const name of names) if (!this.isPlain(name)) this.filled.add(name);
  }

  /** Whether a name never stands for more than a number or a text. */
  isPlain(name: string) {
    return !this.filled.has(name) && isPlain(this.makers.get(name)?.value);
  }

  /** Whether a name can stand for an object, other than a function of the script. */
  isObject(name: string) {
    const isOwn = this.filled.has(name) || !isFunction(this.makers.get(name)?.value);
    return isOwn && this.makers.has(name) && !this.moving.has(name) && !this.isPlain(name);
  }

  /** What a statement can leave in a value besides the parts of other values. */
  makes(statement: Syntax): Pick<Origin, "uses" | "isClosed"> {
    const made = { uses: new Set<string>(), isClosed: false };
    const visit = (node: Syntax, around: Names[], isForgotten: boolean) => {
      if (isStore(node)) made.isClosed = true;
      if (isCallable(node) && !isForgotten) {
        for (const name of needed(node)) if (needed(statement).has(name)) made.uses.add(name);
        if (isClosure(node, around)) made.isClosed = true;
      }
      const scopes = "params" in node ? [scopeOf(node).names, ...around] : around;
      const isCall = node.type === "CallExpression" && callers.has(fieldOf(node.callee) ?? "");
      const forgotten = isCall && !this.hasCallers ? node.arguments[0] : undefined;
      for (const part of parts(node)) visit(part, scopes, part === forgotten);
    };
    visit(statement, ownOf(statement), false);
    return made;
  }

  private findEffects(): ReadonlyMap<Syntax, Effects> | undefined {
    if (this.makers.size > mostNames) return;
    const all = new Map<Syntax, Effects>();
    for (const statement of this.statements) {
      const traces = tracesOf(statement);
      all.set(statement, { ...traces, names: new Set(traces.names), sources: [] });
    }
    const sources = this.statements.flatMap((statement, at) =>
      leaving(statement).length ? [{ statement, at }] : [],
    );
    if (sources.length > mostSources) return;
    for (const { statement: source, at } of sources) {
      const from = tracesOf(source);
      const reached = new Set([source]);
      for (const statement of reached) {
        const to = all.get(statement);
        for (const name of from.names) to?.names.add(name);
        if (from.isHidden && to) to.isHidden = true;
        if (from.isPut && to) to.isPut = true;
        to?.sources.push(at);
        for (const name of declared(statement))
          for (const user of this.users.get(name) ?? []) reached.add(user);
      }
    }
    return all;
  }

  /** What the program tells about its functions. */
  functions(): ReadonlyMap<Syntax, Told> {
    const all = new Map<Syntax, Told>();
    const isSteady = (node: Syntax, name: string) => {
      const maker = this.makers.get(name);
      if (maker) return !maker.isVariable && !this.moving.has(name);
      // The name of a tag may be that of a component of the runtime.
      return everywhere.has(name) || !free(node).has(name);
    };
    const usesOf = (node: Syntax, around: Names[]) => {
      const names = [...needed(node)];
      return isClosure(node, around) || !names.every((name) => isSteady(node, name))
        ? undefined
        : names.filter((name) => this.makers.has(name));
    };
    for (const [at, statement] of this.statements.entries()) {
      const visit = (node: Syntax, around: Names[], isClosed: boolean, outer?: number) => {
        const from = outer ?? (leaving(statement).includes(node) ? at : undefined);
        let scopes = around;
        if (isFunction(node) && "params" in node) {
          all.set(node, { uses: isClosed ? undefined : usesOf(node, around), from });
          scopes = [scopeOf(node).names, ...around];
        }
        // What stands in a class belongs to it.
        for (const part of parts(node)) visit(part, scopes, isClosed || /^Class/.test(node.type), from);
      };
      visit(statement, ownOf(statement), !this.fixed.has(statement));
    }
    return all;
  }
}

/** What can stand behind a name, as far as the statements up to now tell. */
interface Origin {
  /** The names whose values it can have parts of. */
  parts: Set<string>;
  /** Those of them that functions in it use. */
  uses: Set<string>;
  /** Whether something in it can hold an object where nobody finds it. */
  isClosed: boolean;
}

/** Everything that some names lead to, and what of it code with these names can use itself and through functions. */
interface Way {
  all: Names;
  used: Names;
  isClosed: boolean;
}

class Origins {
  private readonly all = new Map<string, Origin>();
  /** The answers that still hold. */
  private readonly ways = new Map<string, Way>();

  from(names: Iterable<string>): Way {
    const key = [...names].join();
    const way = this.ways.get(key) ?? this.find(names);
    this.ways.set(key, way);
    return way;
  }

  private find(names: Iterable<string>): Way {
    const used = new Set(names);
    const all = new Set(used);
    let isClosed = false;
    // This also comes to the names that it adds on its way.
    for (const name of all) {
      const origin = this.all.get(name);
      if (!origin) continue;
      isClosed ||= origin.isClosed;
      for (const other of origin.uses) used.add(other);
      for (const other of origin.parts) all.add(other);
    }
    return { used, all, isClosed };
  }

  /** A statement gives something to a name. */
  add(name: string, statement: Syntax, { uses, isClosed }: Pick<Origin, "uses" | "isClosed">) {
    const origin = this.all.get(name) ?? { parts: new Set(), uses: new Set(), isClosed: false };
    this.all.set(name, origin);
    const size = () => origin.parts.size + origin.uses.size + Number(origin.isClosed);
    const before = size();
    for (const other of needed(statement)) origin.parts.add(other);
    for (const other of uses) origin.uses.add(other);
    origin.isClosed ||= isClosed;
    if (size() !== before) this.ways.clear();
  }
}

/** Constants that can hold the same objects, and the statements that make them. Nobody else has seen them yet. */
interface Group {
  names: Set<string>;
  statements: Set<Syntax>;
}

export interface Constants {
  /** What the program does before each statement and, as the last entry, after all of them. */
  steps: string[];
  functions: ReadonlyMap<Syntax, Told>;
}

/** How a program hands the constants of its script to the runtime. Each statement declares one thing at most. */
export function constantsIn(statements: readonly Syntax[]): Constants {
  const nothing: Constants = { steps: [], functions: new Map() };
  if (statements.some(hides)) return nothing;
  const script = new Script(statements);
  const { makers, moving, fixed, effects } = script;
  if (!effects) return nothing;
  const functions = script.functions();
  const needs = new Set([...functions.values()].flatMap(({ uses }) => uses ?? []));
  const steps = Array.from({ length: statements.length + 1 }, () => "");

  /** Whether something ran that may have given the constants so far an object that the runtime has not seen. */
  let isLoose = false;
  /** The variables that may have got one. */
  const given = new Set<string>();
  const tighten = (at: number) => {
    if (isLoose) steps[at] += `$.w(${[...given].map(named).join()});`;
    isLoose = false;
    given.clear();
  };

  const together = (names: string[]) => {
    const list = names.map(named).join();
    return names.length === 1 ? list : `[${list}]`;
  };
  const open = new Map<string, Group>();
  /** The names of the constants that have been complete once. */
  const known = new Set<string>();
  const finish = (group: Group, at: number) => {
    for (const name of group.names) open.delete(name);
    // A function does what it did only while everything that it uses is the same.
    for (const statement of group.statements)
      for (const name of needed(statement)) {
        const other = open.get(name);
        if (other) finish(other, at);
      }
    const names = [...group.names];
    const isAlone = names.length === 1 && group.statements.size === 1;
    if (isAlone && names.every((name) => script.isPlain(name) && !needs.has(name))) return;
    for (const name of names) known.add(name);
    tighten(at);
    steps[at] += `${together(names)}=$.o(${JSON.stringify(names.join())},${together(names)});`;
  };

  /** Whatever one statement works on belongs together. */
  const join = (statement: Syntax, works: Set<string>) => {
    if (!works.size) return;
    // The largest group takes in the others.
    const groups = new Set([...works].flatMap((name) => open.get(name) ?? []));
    const [group = { names: new Set<string>(), statements: new Set<Syntax>() }, ...others] = [...groups].sort(
      (left, right) => right.statements.size - left.statements.size,
    );
    for (const other of others) {
      for (const name of other.names) works.add(name);
      for (const before of other.statements) group.statements.add(before);
    }
    group.statements.add(statement);
    for (const name of works) {
      group.names.add(name);
      open.set(name, group);
    }
  };

  /** The names that have a value by now, and where it can come from. */
  const there = new Set<string>();
  const origins = new Origins();
  for (const statement of statements) {
    if (!isEarly(statement)) continue;
    const own = declared(statement);
    if (fixed.has(statement)) join(statement, new Set(own));
    for (const name of own) {
      there.add(name);
      origins.add(name, statement, script.makes(statement));
    }
  }

  let expected = "";
  for (const [at, statement] of statements.entries()) {
    if (isEarly(statement)) continue;
    const own = declared(statement);
    const isActing = acts(statement);
    const isFixed = fixed.has(statement);
    const { used } = origins.from(needed(statement));
    const uses = isActing ? used : taken(statement);
    const { names, isHidden, isPut, sources } = effects.get(statement) as Effects;

    // Something can also get to where the changed values have their parts from.
    const isFilling = isHidden && isPut;
    const changed = origins.from([...names, ...(isFilling ? used : [])]).all;
    if (isFilling) script.fill(changed);
    const made = script.makes(statement);
    // What a state holds can be a function of an earlier picture.
    if (!isFixed) made.isClosed = true;
    for (const name of [...own, ...changed]) origins.add(name, statement, made);

    const objects = isFixed ? [...uses].filter((name) => there.has(name) && script.isObject(name)) : [];
    const works = new Set(isFixed ? own : []);
    if (isFixed && isActing)
      for (const name of names) if (there.has(name) && !moving.has(name)) works.add(name);
    // A statement without a name of its own is there for what it changes. Any other one takes what is complete.
    if (isActing && isHidden && !own.length) for (const name of objects) works.add(name);
    for (const name of uses) {
      const group = works.has(name) ? undefined : open.get(name);
      if (group) finish(group, at);
    }
    // It can take something out of a complete constant, where nobody finds it any more.
    if (objects.some((name) => known.has(name) && !open.has(name))) tighten(at);
    // A function in one of these can give away what it holds. It can also be gone after the statement.
    const isWary = isActing && works.size > 0 && origins.from(needed(statement)).isClosed;
    const wary = isWary
      ? objects.filter((name) => [...origins.from([name]).all].some((other) => !script.isBare(other)))
      : [];
    const present = wary.filter((name) => open.has(name));
    const others = wary.filter((name) => !open.has(name)).map((name) => JSON.stringify(name));
    if (wary.length && (names.size || isHidden))
      steps[at] += `$.q(${[present.length ? together(present) : 0, ...others].join()});`;
    join(statement, new Set(works));
    // Whatever else runs has got here by a way that is not in sight.
    const now = isActing ? sources.join() : "";
    if (now !== expected) steps[at] += `$.i(${now});`;
    expected = now;
    // What a state holds can change something too.
    if (isActing && (isPut || !isFixed)) isLoose = true;
    if (isActing && !isFixed)
      for (const name of names) if (makers.get(name)?.isVariable && script.isObject(name)) given.add(name);
    for (const name of own) there.add(name);
    if (wary.length) steps[at + 1] += `$.y(${[together([...works]), ...others].join()});`;
  }
  for (const group of open.values()) finish(group, statements.length);
  return { steps, functions };
}
