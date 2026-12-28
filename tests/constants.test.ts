import assert from "node:assert/strict";
import test from "node:test";
import { runInThisContext } from "node:vm";
import { compile } from "../compiler/compile.ts";
import { missing } from "../runtime/format.ts";
import { beginDrawing, constant, endDrawing, expect, ran } from "../runtime/state.ts";
import { alike, areOpaque, Pairs, settle } from "../runtime/values.ts";
import { Device } from "./device.ts";

// A script runs again for every picture, and a constant that comes out the same stays one object. No value may ever
// change because of that.

function open(source: string, saved?: string) {
  const { program } = compile(source);
  assert.ok(program, source);
  const device = new Device().open(program, saved);
  assert.deepEqual(device.failures, [], source);
  return device;
}
const using = (declarations: string, content: string) => `<script>\n${declarations}\n</script>\n\n${content}`;
/** Wait for the next moment that the clock tells apart. */
const later = () => {
  for (const before = Date.now(); Date.now() === before; );
};
/** A function with an object that nothing else leads to. */
const hidden = "(() => { const own = { x: 1 }; return () => own })()";

test("a script keeps its order, and the runtime hears of a constant once it is complete", () => {
  const { program = "" } = compile(
    using(
      `const [n, setN] = useState(1)
const rate = 0.2, twice = n * 2, plans = [{ price: 10 }, { price: 40 }]
for (const plan of plans) plan.tax = plan.price * rate
const taxes = plans.map(p => p.tax + tip())
const seen = [], keep = plan => { seen.push(plan) }
plans.forEach(keep)
const get = ${hidden}
const own = get()
function tip() { return rate }`,
      "{twice} {taxes.join()} {seen.length} {own.x}",
    ),
  );
  const steps =
    /(?:[a-z]+=)?\$\.[fioqwy]\([^)]*\)|\/\*[a-z]*\*\/|=useState|twice=|for\(|\.map|\.push|\.forEach|=get\(/g;
  assert.deepEqual(program.match(steps), [
    // What a function uses stands at its end, unless it has something else.
    "/*rate*/",
    "=useState",
    "twice=",
    // What ran so far may have given something to the constants before.
    "$.w()",
    'rate=$.o("rate",rate)',
    "for(",
    'plans=$.o("plans",plans)',
    'tip=$.o("tip",tip)',
    ".map",
    "/*tip*/",
    // This function says when it runs, and one statement expects that.
    "$.f(7)",
    ".push",
    "/*seen*/",
    'seen=$.o("seen",seen)',
    'keep=$.o("keep",keep)',
    "$.i(7)",
    ".forEach",
    "$.i()",
    "/**/",
    "$.w()",
    'get=$.o("get",get)',
    "=get(",
    // This one can give away what it has, so the runtime looks at that.
    '$.y(own,"get")',
    'taxes=$.o("taxes",taxes)',
    'seen=$.o("seen",seen)',
    'own=$.o("own",own)',
  ]);
});

test("a constant that comes out the same stays one object, as if it stood outside of the component", () => {
  const plans = 'const plans = [{ name: "Basic" }, { name: "Team" }]';
  for (const constants of [
    plans,
    // Another constant is another one each time.
    `const now = Date.now(), feed = [{ at: now }], money = new Intl.NumberFormat("en-US")\n${plans}`,
    'const now = new Date(), plans = ["Basic", "Team"].map(name => ({ name, due: addDays(now, 3) }))',
    // Later statements complete it.
    'const plans = []\nfor (const name of ["Basic", "Team"]) plans.push({ name })',
    'const plans = [], add = (list, name) => { list.push({ name }) }\nadd(plans, "Basic")\nadd(plans, "Team")',
    `${plans}\nplans.forEach((p, i) => { p.at = i; p.draft = 1 })\nfor (const p of plans) delete p.draft`,
    'const all = [{ name: "Team", n: 2 }, { name: "Basic", n: 1 }]\nall.forEach(p => { p.twice = p.n * 2 })\nconst plans = all.sort((a, b) => a.n - b.n)',
    // It shares its entries with others, which other statements complete.
    `const plans = [], last = [], far = [], all = []
for (const name of ["Far", "Off"]) { const p = { name }; far.push(p); all.push(p) }
for (const name of ["Basic", "Team"]) { const p = { name }; plans.push(p); last.push(p) }
for (const p of [{ name: "Own" }]) { all.push(p); last.push(p) }`,
    // It holds functions and the like, which use other constants.
    'const plans = ["Basic", "Team"].map(name => ({ name, run: (a, b) => a + b, icon: <Star />, rule: /a/ }))\nfunction Star() { return "*" }',
    'const rate = 2, { round } = Math, plans = ["Basic", "Team"].map(name => ({ name, cost: x => tax(x) }))\nconst tax = x => round(more(x) * rate), more = x => x + 1',
    'const plans = [{ name: "Basic", view: Shown }, { name: "Team", view: Shown }]\nfunction Shown() { const [own] = useState(1); return own }',
    'const { plans, count } = (() => ({ plans: ["Basic", "Team"].map(name => ({ name })), count: 2 }))()',
    // Another function remembers how far it is.
    'const chance = (seed => () => (seed = (seed * 16807) % 2147483647))(42)\nconst plans = ["Basic", "Team"].map(name => ({ name, x: chance() }))',
    'let seed = 42\nfunction chance() { seed = (seed * 16807) % 2147483647; return seed }\nconst plans = ["Basic", "Team"].map(name => ({ name, x: chance() }))',
  ]) {
    const source = using(
      `const [plan, setPlan] = useState(null), [picked, setPicked] = useState([]), [runs, setRuns] = useState(0)
${constants}
const flip = p => { setPlan(p); setPicked(picked.includes(p) ? picked.filter(other => other !== p) : [...picked, p]) }
useEffect(() => setRuns(n => n + 1), [plans])`,
      `{plans.map(p => p === plan ? "[" + p.name + "]" : p.name).join(" ")}, {picked.map(p => p.name).join("+")}, {runs}

{plans.map(p => <button key={p.name} onClick={() => flip(p)}>{p.name}</button>)}`,
    );
    const device = open(source).press("Team");
    later();
    device.press("Basic").press("Team");
    assert.equal(device.text, "Basic [Team], Basic, 1", constants);
    // An effect also runs when the reply opens.
    assert.equal(open(source, device.saved).text, "Basic [Team], Basic, 2", constants);
  }
});

test("a constant never holds back what is new", () => {
  for (const [script, right] of [
    // A function in it sees the constants and values that it uses.
    ["const now = Date.now(), tools = [{ run: () => now }]", "tools[0].run() === now"],
    ["const tools = [{ run: () => read() }], read = () => now, now = Date.now()", "tools[0].run() === now"],
    ["const tools = [{ read: () => n, list: [1].map(n => n) }]", "tools[0].read() === n"],
    ["const Shown = () => n, tabs = [{ view: <Shown /> }]", "tabs[0].view.type() === n"],
    ["let count = 0\nconst tools = [{ read: () => count }]\ncount = n", "tools[0].read() === n"],
    ["const now = Date.now(), get = (function () { return () => arguments[0] })(now)", "get() === now"],
    [
      "const box = { at: Date.now(), reader() { return () => this.at } }, read = box.reader()",
      "read() === box.at",
    ],
    [
      "const at = 1, all = [at], now = Date.now()\nfor (const x of [1]) { const at = now; all.push(() => at) }",
      "all[1]() === now",
    ],
    ["class Box { run() { return 1 } }\nconst box = new Box(), run = box.run", "run === box.run"],
    [
      "const rows = [{ x: 1 }], get = () => rows, first = get()\n</script>\n\n<script>\nconst rows = [{ x: 1 }]",
      "get() === rows",
    ],
    // Parts of two constants stay the same objects, whoever puts them there.
    [
      "const now = Date.now(), rows = [{ at: now }, { at: 0, isBig: true }], big = rows.filter(r => r.isBig)",
      "rows.includes(big[0])",
    ],
    ["const rows = [1], add = row => { rows.push(row); return row }, own = add({ x: 1 })", "rows[1] === own"],
    [
      "const rows = [{ in: {} }], first = rows[0]\nrows[0].in = {}\nconst own = [rows[0].in]",
      "own[0] === rows[0].in",
    ],
    [
      "const all = { rows: [] }, { rows } = all\nrows.push({ x: 1 })\nconst own = [all.rows[0]]",
      "own[0] === rows[0]",
    ],
    [
      "const rows = [{}]\nrows.forEach(r => { r.in = n > 9 ? 1 : { x: 1 } })\nconst own = [rows[0].in]",
      "own[0] === rows[0].in",
    ],
    ["const rows = []\n;[{ x: 1 }].forEach(rows.push, rows)\nconst own = [rows[0]]", "own[0] === rows[0]"],
    ['const rows = [], how = "push"\nrows[how]({ x: 1 })\nconst own = [rows[0]]', "own[0] === rows[0]"],
    [
      "const box = {}, put = row => { Object.assign(box, { row }); return row }, own = put({ x: 1 })",
      "own === box.row",
    ],
    [
      // Node 24 has no Map.getOrInsert. Exercise the same alias through set and get there.
      "getOrInsert" in Map.prototype
        ? "const all = new Map(), size = all.size, own = all.getOrInsert(1, { x: 1 })"
        : "const all = new Map(), size = all.size, own = all.set(1, { x: 1 }).get(1)",
      "own === all.get(1)",
    ],
    ["const box = {}\n;[box.row] = [{ x: 1 }]\nconst own = [box.row]", "own[0] === box.row"],
    ["let last\nfor (last of [{ x: 1 }]) {}\nconst own = [last]", "own[0] === last"],
    [
      "let last\nconst keep = x => (last = x)\nif (n >= 0) keep({ x: 1 })\nconst own = [last]",
      "own[0] === last",
    ],
    [
      "let best\nfor (const x of [1, 2]) { if (x > 1) { const best = x } else best = { x } }\nconst own = [best]",
      "own[0] === best",
    ],
    [
      `const near = [], far = [Date.now()], seen = [], done = []
for (const x of [1]) { near.push(x); seen.push(x) }
for (const x of [1, 2]) { far.push(x); done.push(x) }
for (const x of [3]) { far.push(x); done.push(x) }
for (const x of [1]) { const row = { x }; near.push(row); far.push(row) }
const size = seen.length`,
      "near.at(-1) === far.at(-1)",
    ],
    // What keeps an object where nobody finds it gives the same one again.
    [`let get = () => null\nget = ${hidden}\nconst own = get()`, "own === get()"],
    [`const make = ${hidden}, get = () => make(), own = get()`, "own === get()"],
    [
      `function get() { return make() }\nconst all = [get], make = ${hidden}, own = all[0]()`,
      "own === make()",
    ],
    [`const get = ${hidden.replace("{ x: 1 }", "/a/g")}, own = get()`, "own === get()"],
    [`const get = ${hidden.replace("{ x: 1 }", "() => 1")}, own = get()`, "own === get()"],
    [
      `const box = {}, put = (to, get) => { to.get = get }, size = Object.keys(box).length
;[box].forEach(b => put(b, ${hidden}))
const own = box.get()`,
      "own === box.get()",
    ],
    [
      `const make = ${hidden}, get = () => 1\n;[get].forEach(g => { g.more = make })\nconst own = get.more()`,
      "own === make()",
    ],
    [
      `const own = ${hidden}, jobs = [own], done = []\nwhile (jobs.length) done.push(jobs.pop()())`,
      "done[0] === own()",
    ],
    [
      "const hold = run => ({ run }), box = (() => { const own = { x: 1 }; return hold(() => own) })(), own = box.run()",
      "own === box.run()",
    ],
    [
      "const all = [], bus = { map: f => { all.push(f); return f } }, get = (() => { const own = { x: 1 }; return bus.map(() => own) })(), own = all[0]()",
      "own === get()",
    ],
    [
      "const box = (() => { const own = { x: 1 }; return { rows: (function* () { yield own })(), get: () => own } })(), all = [...box.rows]",
      "all[0] === box.get()",
    ],
    [
      "class Box { #own = { x: 1 }; get() { return this.#own } }\nconst box = new Box(), own = box.get()",
      "own === box.get()",
    ],
    ["class Box extends (class { static own = { x: 1 } }) {}\nconst { own } = Box", "own === Box.own"],
    [
      "const all = new WeakMap(), key = {}\nall.set(key, { x: 1 })\nconst own = all.get(key)",
      "own === all.get(key)",
    ],
    ["const box = Object.create({ own: { x: 1 } }), { own } = box", "own === box.own"],
    ['const box = new Error("a", { cause: { x: 1 } }), { cause } = box', "cause === box.cause"],
    // What the words change starts anew with each picture.
    ["const list = [1, 2, 3]", 'list.reverse().join("") === "321"'],
    ["const next = (() => { let id = 0; return () => ++id })()", "next() + next() === 3"],
    ["function* ids() { yield 1; yield 2 }\nconst all = ids()", "all.next().value === 1"],
    ["const rules = [{ rule: /a/g }]", 'rules[0].rule.test("ab")'],
    // Fields can run code of their own, or stay out of sight.
    ["let count = 0\nconst box = { get x() { return count } }\ncount = n", "box.x === n"],
    ["let reads = 0\nconst box = { get x() { reads++; return 1 } }, all = [box.x, box.x]", "reads === 2"],
    ['const rows = [1]\nObject.defineProperty(rows, "sum", { value: n })', "rows.sum === n"],
    [
      'const rows = [], add = rows.push["bind"](rows)\nadd({ x: 1 })\nconst own = [rows[0]]',
      "own[0] === rows[0]",
    ],
    // A state decides about it, also through functions and under other names.
    ["const rows = [1]\nif (n > 1) rows.push(2)\nconst count = rows.length", "count === Math.max(1, n)"],
    [
      "const rows = [1]\nfunction fill() { rows.push(2) }\nif (n > 1) fill()\nconst count = rows.length",
      "count === Math.max(1, n)",
    ],
    [
      "let sum = 0\nconst add = x => { sum += x }, all = list => list.forEach(add)\nall([n, n])",
      "sum === n * 2",
    ],
    ["const rows = [1], fill = (list, x) => { list.push(x) }\nfill(rows, n)", "rows[1] === n"],
    ["const rows = [1], other = rows\nother.push(n)", "rows[1] === n"],
    ["const all = { rows: [1] }, { rows } = all\nrows.push(n)", "all.rows[1] === n"],
    ["const rows = [{ x: 1 }]\nfor (const row of rows) row.x += n", "rows[0].x === 1 + n"],
    ["const rows = [{ x: 1 }]\nrows.forEach(row => { row.in = { x: n } })", "rows[0].in.x === n"],
    [
      "const box = { x: 1 }, all = [box.x]\nif (n === 1) Object.freeze(box)",
      "Object.isFrozen(box) === (n === 1)",
    ],
    // A function of an earlier picture uses the constants of that one.
    [
      `const kept = useRef({}).current, rows = [], size = rows.length
rows.push(1)
const read = () => rows
kept.now = kept.next
kept.next = read
const box = { read: null }
;[box].forEach(b => { b.read = kept.now })
const own = box.read?.()`,
      "own === box.read?.()",
    ],
    // Statements take their turns.
    ["const rows = [2, 1], first = rows[0]\nrows.sort()", "first === 2 && rows[0] === 1"],
    [
      "const rows = [{ x: 1 }, { x: 4 }]\nlet best\nrows.forEach(row => { if (!best || row.x > best.x) best = row })",
      "best === rows[1]",
    ],
  ] as const) {
    const device = open(
      using(
        `const [n, setN] = useState(0)\n${script}`,
        `{${right} ? "right" : "wrong"} {n}\n\n<button onClick={() => setN(n + 1)}>Again</button>`,
      ),
    );
    for (const count of [1, 2]) {
      later();
      assert.equal(device.press("Again").text, `right ${count}`, script);
    }
    assert.deepEqual(device.failures, [], script);
  }
});

test("nobody can tell whether constants stay, whatever two statements in a row do", () => {
  // They hand objects around: in the open, through functions and other names, and from one picture to the next.
  const statements = [
    "const own# = rows.pop()",
    "const own# = get()",
    "const own# = keep({ x: 1 })",
    "const own# = put({ x: 1 })",
    "const own# = set({ x: 1 })",
    "const own# = box.run?.({ x: 1 })",
    "const own# = tools.get()",
    "const own# = [@]",
    "box.run = get",
    "box.run = put",
    "box.of = @",
    "all.forEach(b => { b.run = kept.now })",
    "all.forEach(b => { b.of = b.run?.(); b.run = null })",
    "last = @",
    "kept.of = put({ x: 1 })",
    "if (n >= 0) box.run = get",
    "if (n === 1) Object.freeze(box)",
    "box.at = Math.random()",
  ];
  const places = [
    "rows[0]",
    "rows.at(-1)",
    "box.of",
    "kept.of",
    "last",
    "get()",
    "keep()",
    "late",
    "box.run?.()",
  ];
  const [kept, made] = [new Device(), new Device()];
  const texts = (device: Device, program: string) => {
    // Nothing of the script before is left.
    device.open("($) => ['']").open(program);
    return [device.text, ...[1, 2, 3].map(() => device.press("Again").text)].join("\n");
  };
  for (const first of statements)
    for (const second of statements) {
      const names: string[] = [];
      const lines = [first, second].map((statement, at) => {
        const line = statement.replace("#", String(at)).replace("@", names.at(-1) ?? "{ x: 1 }");
        if (line.startsWith("const")) names.push(`own${at}`);
        return line;
      });
      const found = [...names.flatMap((name) => [name, `${name}?.of`, `${name}?.[0]`]), ...places].join();
      const { program = "" } = compile(
        using(
          `const [n, setN] = useState(0), kept = useRef({}).current
kept.of = null
const box = { x: 1 }, all = [box], rows = [], used = [], size = used.length
let last = null
const get = ${hidden}
const keep = (() => { let own; return x => (own ??= x) })()
const put = x => { rows.push(x); return x }, set = x => (last = x)
const tools = { get: () => late }, others = [tools]
used.push(1)
const read = () => used
kept.now = kept.next
kept.next = read
const early = [box.x, rows.length]
${lines.join("\n")}
const late = { x: 1 }
const same = [${found}].map((it, _, all) => it && typeof it === "object" ? all.indexOf(it) : typeof it).join()
if (!Object.isFrozen(box)) for (const name of ["run", "of", "at"]) delete box[name]
rows.length = 0`,
          "{same}\n\n<button onClick={() => setN(n + 1)}>Again</button>",
        ),
      );
      const without = program.replaceAll("$.o(", "((_, value) => value)(");
      assert.notEqual(program, without);
      assert.equal(texts(kept, program), texts(made, without), lines.join("\n"));
    }
});

test("a state that a function of the script makes is no constant", () => {
  const device = open(
    using(
      "const start = () => useState({ x: 0 }), [row, setRow] = start()",
      "{row.x}\n\n<button onClick={() => { row.x++; setRow(r => ({ ...r })) }}>More</button>",
    ),
  );
  for (const count of [1, 2, 3]) assert.equal(device.press("More").text, String(count));
});

/** A function of a program, where the names that it uses stand at its end. */
const code = (text: string): object => runInThisContext(`(${text})`);

test("a value takes the place of another only where nobody could tell them apart", () => {
  const one = { x: 1 };
  const circle = () => {
    const own: { x: number; self?: unknown } = { x: 1 };
    own.self = own;
    return own;
  };
  const isSteady = (name: string) => name !== "moving";
  for (const make of [
    () => [{ x: 1, y: Object.assign([2], { 2: Number.NaN }) }, new Set([1]), new Date(5), /a/g],
    () => new Map([[{ x: 1 }, new Intl.NumberFormat("en")]]),
    circle,
    () => [one, one],
    () => [code("() => (1/**/)"), code("function add() { return one + more;/*one,more*/}")],
    () => Object.assign(code("() => (1/**/)"), { x: [1] }),
  ])
    assert.ok(alike(make(), make(), isSteady, new Pairs()), String(make));
  for (const [left, right] of [
    // The same words in other places, or as another object.
    [
      [{ x: 1 }, { x: 1 }],
      [one, one],
    ],
    [circle(), { x: 1, self: circle() }],
    // What looks almost the same.
    [
      { x: 1, y: 2 },
      { y: 2, x: 1 },
    ],
    [new Set([1, 2]), new Set([2, 1])],
    [[undefined], new Array(1)],
    [{ x: undefined }, {}],
    [[1], { 0: 1 }],
    [{ x: 1 }, Object.assign(Object.create(null), { x: 1 })],
    [{ x: 1 }, Object.freeze({ x: 1 })],
    [Object.freeze({}), missing],
    [0, -0],
    [new Intl.NumberFormat("en"), new Intl.NumberFormat("de")],
    // What can hold more than it shows.
    [new WeakMap(), new WeakMap()],
    [new (class A {})(), new (class A {})()],
    [code("() => 1"), code("() => 1")],
    [code("() => (moving/*moving*/)"), code("() => (moving/*moving*/)")],
    // Other code, or something else on it.
    [code("() => (1/**/)"), code("() => (2/**/)")],
    [code("() => (1/**/)"), {}],
    [Object.assign(code("() => (1/**/)"), { x: 1 }), Object.assign(code("() => (1/**/)"), { x: 2 })],
  ])
    assert.ok(!alike(left, right, isSteady, new Pairs()));
  // What was one object before these values is one in them.
  const [before, now, pairs] = [{ x: 1 }, { x: 1 }, new Pairs()];
  assert.ok(alike([before], [now], isSteady, pairs));
  assert.ok(!alike({ of: before }, { of: { x: 1 } }, isSteady, pairs));
  // From now on it stands in both pictures, and in no other place.
  assert.ok(!alike([{ x: 1 }], [before], isSteady, pairs));
  assert.ok(alike({ of: before }, { of: before }, isSteady, pairs));
  // A function that came out of sight can be one of any picture.
  const foreign = code("() => (1/**/)");
  settle([foreign], new Pairs(), true);
  assert.ok(!alike(foreign, code("() => (1/**/)"), isSteady, new Pairs()));
});

test("the runtime knows what can keep an object out of sight", () => {
  const all = new Map<string, unknown>([
    ["rate", 2],
    ["get", code("() => own")],
  ]);
  for (const open of [[1, { x: new Set([[1]]) }], code("() => (rate/*rate*/)"), Math.max])
    assert.equal(areOpaque([open], all), open === Math.max);
  for (const closed of [
    code("() => own"),
    [{ run: code("() => own") }],
    new WeakMap(),
    // It leads to such a function, or to a constant that nobody knows yet.
    code("() => (get()/*get*/)"),
    code("() => (later/*later*/)"),
  ])
    assert.ok(areOpaque([closed], all));
});

test("every picture starts anew, whatever ran in the last one", () => {
  const draw = (work: () => unknown = () => {}) => {
    beginDrawing();
    work();
    const rows = constant("rows", [{ x: 1 }]);
    endDrawing((error) => assert.fail(String(error)));
    return rows;
  };
  const first = draw();
  assert.equal(draw(), first);
  assert.equal(draw(), first);
  // Nobody knows which objects a function got that was not expected.
  const second = draw(() => ran(1));
  assert.notEqual(second, first);
  assert.equal(
    draw(() => expect(1)),
    second,
  );
  assert.notEqual(
    draw(() => ran(1)),
    second,
  );
});

test("another version of a reply brings functions of its own, and the same ones stay", () => {
  const version = (value: number, words = "") =>
    compile(
      using(
        `const [runs, setRuns] = useState(0), tools = [{ run: () => ${value} }]\nuseEffect(() => setRuns(n => n + 1), [tools])`,
        `{tools[0].run()} {runs}${words}`,
      ),
    ).program ?? assert.fail();
  const device = new Device().open(version(1));
  assert.equal(device.text, "1 1");
  assert.equal(device.open(version(1, " and more")).text, "1 1 and more");
  assert.equal(device.open(version(2)).text, "2 2");
});
