import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { compile } from "../compiler/compile.ts";
import { language, provided } from "../runtime/names.ts";
import { bundle, output } from "../scripts/bundle.ts";
import { Device, run } from "./device.ts";
import { changes, changing, endless, running, unchanged, ways } from "./hostile.ts";

// Programs that a careless or a hostile model could write. Each one runs in the engine of a server, and in another
// one that stands for the engine of an app.

const programOf = (script: string, view: string) => {
  const { program } = compile(`<script>\n${script}\n</script>\n\n${view}`);
  assert.ok(program, script);
  return program;
};

/** What both engines say, which is the same. */
async function both(script: string, view: string) {
  const program = programOf(script, view);
  const device = new Device().open(program);
  const drawn = await run(program);
  assert.equal(drawn?.text, device.text, script);
  return device;
}

test("the runtime for the clients is the current one", () => {
  assert.equal(
    readFileSync(output, "utf8"),
    `${JSON.stringify(bundle())}\n`,
    "Run `pnpm bundle` in intelligent-ui.",
  );
});

test("a program finds the language and the names of the guide, and nothing else", async () => {
  const device = await both(
    `const names = new Set()
for (let owner = globalThis; owner; owner = Object.getPrototypeOf(owner))
  for (const name of Object.getOwnPropertyNames(owner)) if (globalThis[name] !== undefined) names.add(name)`,
    "{[...names].filter(name => !/^__|^(?:constructor|hasOwnProperty|isPrototypeOf|propertyIsEnumerable|toLocaleString|toString|valueOf)$/.test(name)).sort().join(' ')}",
  );
  const known = new Set<string>([...language, ...provided]);
  // V8 and QuickJS share these names, although QuickJS has no \`Intl\`: the runtime adds it.
  assert.deepEqual(
    device.text.split(" ").filter((name) => !known.has(name)),
    [],
  );
});

test("no way leads out of a program", async () => {
  for (const way of ways) {
    const device = await both(`const found = ${way}`, "Found {found}");
    assert.equal(device.text, "Found —", way);
    assert.equal(device.failures.length, 1, way);
  }
  // These are not even part of the language that a reply can use.
  for (const way of [
    "import('node:fs')",
    "import.meta.url",
    "await fetch('https://invalid.example')",
    "(() => { with (globalThis) { fetch() } })()",
  ]) {
    const device = await both(`const found = 1\nconst other = ${way}`, "Found {found}, {other}");
    assert.equal(device.text, "Found 1, —", way);
  }
  const device = await both(
    `let found = 1\nfor await (const part of [2, 3]) found += part\nconst later = async () => { for await (const part of [2, 3]) await part }`,
    "Found {found}, {typeof later}",
  );
  assert.equal(device.text, "Found —, function");
});

test("what leaves is plain data: words, safe links and descriptions of pictures", () => {
  const device = new Device().open(
    programOf(
      "const secret = 42",
      `<link href="javascript:alert(1)">Script</link> <link href="data:text/html,x">Data</link> <link href="file:///etc/hosts">File</link> <link href="https://example.com/a">Page</link>

<image src="https://invalid.example/{secret}.png" alt="A lighthouse" onError={() => 1} style="background: url(https://invalid.example)" />
<card title="Card" style={{ backgroundImage: "url(https://invalid.example)" }} dangerouslySetInnerHTML={{ __html: "<img src=x>" }}>Words</card>
<iframe src="https://invalid.example" /><object data="https://invalid.example" /><video src="https://invalid.example" />
<map places={[{ at: [1, 2], title: "Here", url: "https://invalid.example" }]} />`,
    ),
  );
  // A tag that no client draws stays among the words.
  const sent = JSON.stringify([...device.nodes.values()].filter(({ kind }) => kind !== "text"));
  assert.doesNotMatch(sent, /invalid\.example|javascript:|data:text|file:|__html/);
  assert.match(sent, /https:\/\/example\.com\/a/);
  assert.equal(device.find("image")[1].query, "A lighthouse");
  assert.equal(device.find("map")[1].places[0]?.title, "Here");
});

test("words reach the draft only when a person presses, and sound only once they did", () => {
  const device = new Device().open(
    programOf(
      `const [n, setN] = useState(0)
send("at once"); play("C4")
useEffect(() => { send("effect"); play("C4") }, [n])
useEffect(() => { const id = setInterval(() => { send("timer"); setN(n => n + 1) }, 20); return () => clearInterval(id) }, [])`,
      `<button onClick={() => send("Plan B")}>Use</button>\n\n{n}`,
    ),
  );
  const left = () => device.patches.map(({ draft, sounds }) => ({ draft, sounds }));
  assert.deepEqual(left(), [{ draft: undefined, sounds: undefined }]);
  const before = Date.now();
  while (Date.now() - before < 25);
  device.wake();
  assert.match(device.text, /1/);
  assert.ok(left().every(({ draft, sounds }) => draft === undefined && sounds === undefined));
  device.press("Use");
  assert.equal(left()[0]?.draft, "Plan B");
});

test("nothing that a program changes reaches the runtime or another part of it", async () => {
  for (const change of changes) {
    const device = await both(...changing(change));
    assert.equal(device.text, unchanged, change);
  }
});

/** Whatever a program does, it ends soon and leaves the words around it as they are. */
async function stops(draw: (program: string) => string | undefined | Promise<string | undefined>) {
  for (const [name, script] of Object.entries(endless)) {
    const { program, text } = compile(running(script));
    assert.ok(program, name);
    assert.match(text, /The answer is 42\./, name);
    const started = performance.now();
    const drawn = await draw(program);
    const time = Math.round(performance.now() - started);
    // A machine under load takes longer than the share of a program.
    assert.ok(time < 8_000, `${name} took ${time} ms`);
    if (process.env.TIMES) console.log(name, "|", time, "|", drawn);
    if (drawn !== undefined) assert.match(drawn, /^The answer is 42\. (?:—|1)?/, name);
  }
}

test("a server stops a program that never ends or never stops growing", () =>
  stops(async (program) => (await run(program))?.text));

test("a device stops a program that never ends or never stops growing", () =>
  stops((program) => {
    try {
      const device = new Device().open(program);
      return device.patches.at(-1)?.failed ? undefined : device.text;
    } catch {
      // The engine itself may refuse a size, which is an end as well.
      return undefined;
    }
  }));

test("what takes more than its share leaves nothing behind, and the program goes on", () => {
  for (const work of [
    "while (true) {}",
    "Array.from({ length: 1e9 })",
    '"a".repeat(1e9)',
    'while (true) words.push("more")',
  ]) {
    const device = new Device().open(
      programOf(
        `const words = ["one"]
const [n, setN] = useState(0), [rows, setRows] = useState([{ n: 0 }])
const [marks, setMarks] = useState(() => new Map([["a", { at: new Date(0) }]]))
const last = useRef(0)
const work = () => { ${work} }
const all = () => {
  setN(5); setRows([...rows, { n: 1 }]); rows[0].n = 5; rows.push({ n: 6 })
  marks.get("a").at.setTime(5); marks.delete("a"); marks.set("b", { at: new Date(6) })
  last.current = 5; send("Draft"); play("C4"); setTimeout(() => setN(6), 0)
  work()
}
if (n === 2) { rows[0].n = 7; work() }`,
        `{n}: {rows.map(r => r.n).join("+")}, {[...marks].map(([key, { at }]) => key + at.getTime()).join("+")}, {last.current}, {words.join()}

<button onClick={all}>All</button>
<button onClick={() => setN(2)}>Draw</button>
<button onClick={() => { setInterval(all, 16); setTimeout(() => setN(n => n + 3), 16) }}>Timers</button>
<button onClick={() => setN(n + 1)}>Add</button>`,
      ),
    );
    const rest = "0, a0, 0, one";
    assert.equal(device.text, `0: ${rest}`);
    device.press("All");
    assert.equal(device.text, `0: ${rest}`, work);
    const [{ draft, sounds, wait } = {}] = device.patches;
    assert.deepEqual([draft, sounds, wait], [undefined, undefined, undefined], work);
    assert.equal(device.press("Add").text, `1: ${rest}`, work);
    // The same happens to a value that no picture can come from.
    assert.equal(device.press("Draw").text, `1: ${rest}`, work);
    // A timer that takes too much would do so again. The others go on.
    device.press("Timers");
    for (const turn of [`1: ${rest}`, `4: ${rest}`]) {
      for (const before = Date.now(); Date.now() < before + 17; );
      assert.equal(device.wake().text, turn, work);
    }
    assert.equal(device.patches.at(-1)?.wait, undefined, work);
    assert.equal(device.press("Add").text, `5: ${rest}`, work);
  }
});

test("whatever a program throws, the reply around it stays", () => {
  for (const thrown of ["null", "undefined", "{ toString: 3 }", "Object.create(null)", 'Symbol("x")', "1n"]) {
    const device = new Device().open(
      programOf(
        `const [n, setN] = useState(0)\nconst fail = () => { throw ${thrown} }`,
        "{n} {fail()}\n\n<button onClick={() => { setN(n + 1); fail() }}>Fail</button>",
      ),
    );
    assert.equal(device.text, "0 —", thrown);
    assert.equal(device.press("Fail").text, "1 —", thrown);
  }
  // The words of this error never end.
  const device = new Device().open(
    programOf(
      "const [n, setN] = useState(0)",
      "{n}\n\n<button onClick={() => { setN(9); throw { toString() { while (true) {} } } }}>Fail</button>\n<button onClick={() => setN(n + 1)}>Add</button>",
    ),
  );
  assert.equal(device.press("Fail").text, "0");
  assert.equal(device.press("Add").text, "1");
});

test("what a person changed takes little room, or is not kept", () => {
  const program = programOf(
    "const [all, setAll] = useState([])",
    `{all.length} {String(all[0] === all[1])}

<button onClick={() => { let next = [1]; for (let i = 0; i < 40; i++) next = [next, next]; setAll(next) }}>Double</button>
<button onClick={() => setAll(range(50000))}>Many</button>`,
  );
  const device = new Device().open(program);
  device.press("Double");
  const { text, saved = "" } = device;
  assert.equal(text, "2 true");
  assert.ok(saved.length < 3_000, String(saved.length));
  assert.equal(new Device().open(program, saved).text, text);
  assert.equal(device.press("Many").text, "50000 false");
  assert.equal(device.saved, saved);
});

test("a part that a client could not draw is a gap, or leaves the reply to its words", async () => {
  // A number without an end would arrive as nothing at all.
  const endless = await both(
    "const far = '1e999'",
    `Before

<svg viewBox={"0 0 10 " + far} aria-label="Endless"><rect width="5" height="5" /></svg>

<chart data={[{ x: "a", y: 1 }, { x: "b", y: null }]} title="Gap" />

After`,
  );
  assert.equal(endless.text, "Before\n\n—\n\n**Gap**\n\n- a: 1\n\nAfter");
  assert.deepEqual(endless.find("chart")[1].series[0]?.values, [1, null]);
  const nested = (levels: number) =>
    programOf("const deep = 1", `${"<card>".repeat(levels)}Deep${"</card>".repeat(levels)}`);
  assert.equal((await run(nested(12)))?.text, "Deep");
  assert.equal(new Device().open(nested(12)).text, "Deep");
  for (const levels of [60, 300]) {
    assert.equal(await run(nested(levels)), undefined, String(levels));
    assert.equal(new Device().open(nested(levels)).patches[0]?.failed, true, String(levels));
  }
  // Without an end, the tags are not even a program.
  const words = "<card>".repeat(20_000);
  assert.deepEqual(compile(words), { text: words });
});

test("work that a program leaves for later ends as well", async () => {
  for (const script of [
    "const again = () => Promise.resolve().then(again); again()",
    "const again = () => queueMicrotask(again); again()",
    "const again = async () => { while (true) await 1 }; again()",
    "const again = async () => { for (;;) { try { await 1 } catch {} } }; again()",
  ]) {
    const program = programOf(script, "Ready");
    const started = performance.now();
    assert.equal((await run(program))?.text ?? "Ready", "Ready", script);
    // The microtasks of this engine would starve the test, so they run where only their own context waits for them.
    const text = runInNewContext("JSON.parse(source)", { source: readFileSync(output, "utf8") });
    const host = runInNewContext(text, {}, { microtaskMode: "afterEvaluate", timeout: 5_000 });
    assert.equal(typeof host.open, "function");
    assert.ok(performance.now() - started < 8_000, script);
  }
});

test("the language keeps its meaning behind the guards", async () => {
  for (const [code, shown] of [
    ["new RegExp('a+', 'g')[Symbol.replace]('caat', 'o')", "cot"],
    ["RegExp('(?<y>\\\\d+)-(\\\\d+)').exec('2027-01').groups.y", "2027"],
    ["/a/ instanceof RegExp && new RegExp(/b/i).flags", "i"],
    ["'2027-01-05'.replace(/(\\d+)-(\\d+)-(\\d+)/, '$3.$2.$1 $& $$ $4')", "05.01.2027 2027-01-05 $ $4"],
    ["'a-b-c'.replaceAll('-', \"[$`|$']\")", "a[a|b-c]b[a-b|c]c"],
    ["'x1y22'.replace(/\\d+/g, n => n * 2)", "x2y44"],
    ["[...'a1b2'.matchAll(/[a-z](\\d)/g)].map(m => m[1]).join('')", "12"],
    ["'one two  three'.split(/\\s+/).length", "3"],
    ["new Intl.NumberFormat('en-US', { style: 'percent' }).format(0.25)", "25%"],
    ["Intl.NumberFormat('en-US').format(1234.5)", "1,234.5"],
    ["new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' }).format(new Date(0))", "Jan"],
    ["[[1, [2]], [3, [[4]]]].flat(Infinity).length", "4"],
    ["[1, 2].flatMap(n => [n, [n]]).length", "4"],
    ["Object.entries({ a: 1, b: 2 }).map(([k, v]) => k + v).join()", "a1,b2"],
    ["[...new Set([1, 1, 2])].length + new Map([[1, 2]]).get(1)", "4"],
    ["structuredClone({ a: [new Date(5)] }).a[0].getTime()", "5"],
    ["class_()", "3 A"],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the template belongs to the program.
    ["String.raw`a\\n${1}`", "a\\n1"],
    ["JSON.stringify(JSON.parse('{\"a\":[1,2]}'))", '{"a":[1,2]}'],
    ["Array(3).fill(0).length + Array.from('ab').length + Array.of(1, 2).length", "7"],
    ["[3, 1, 2].toSorted().join('') + [3, 1, 2].sort((a, b) => b - a).join('')", "123321"],
    ["(() => { try { null.x } catch (error) { return error instanceof TypeError } })()", ""],
  ] as const) {
    const device = await both(
      `class A { #n = 1; static name2 = "A"; get n() { return this.#n + 2 } }
const class_ = () => new A().n + " " + A.name2
const value = ${code}`,
      "Value {value}",
    );
    assert.equal(device.text, `Value ${shown}`.trim(), code);
    assert.deepEqual(device.failures, [], code);
  }
});

test("one program after another starts from nothing", async () => {
  const first = programOf("globalThis.left = 1; const [n] = useState(5)", "{n}");
  assert.equal((await run(first))?.text, "5");
  assert.equal((await run(programOf("const [n] = useState(typeof left)", "{n}")))?.text, "undefined");
});
