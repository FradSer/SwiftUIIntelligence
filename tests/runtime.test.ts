import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../compiler/compile.ts";
import { Device } from "./device.ts";
import { counters, interfaceReplies } from "./replies.ts";

const reply = (name: string) => interfaceReplies[name] ?? assert.fail(name);

function open(source: string, saved?: string) {
  const { program } = compile(source);
  assert.ok(program, source);
  const device = new Device().open(program, saved);
  assert.deepEqual(device.failures, [], source);
  return device;
}
const read = (source: string) => open(source).text;
const using = (declarations: string, content: string) => `<script>\n${declarations}\n</script>\n\n${content}`;
const cells = (text: string) =>
  text
    .split("\n")
    .slice(2)
    .map((row) => row.slice(2, -2));

test("charts, tables and numbers read the same without the interface", () => {
  assert.equal(
    read(reply("figures")),
    "**每月开支**\n\n- 房租: 4,500元\n- 餐饮: 2,200元\n- Q1: 收入 12万, 支出 9万\n- Q2: 收入 15万, 支出 11万\n- Q3: 收入 9万\n\n" +
      "| 年份 | 销量 | 单价 |\n| --- | --- | --- |\n| 2025 | 120,000.5 | 6.67 |\n| 2026 |  | 6.875 |\n\n- 剂量: 0.0032 g",
  );
  const loan = read(reply("loan"));
  assert.match(loan, /每月大约还 \*\*¥11,702\*\*/);
  assert.match(loan, /- 1: 1,930,432\.84元\n- 3: .*\n(?:- \d+: .*\n)+- 20: 0元$/);
  for (const [unit, shown] of [
    ["$", "-$1,234.5"],
    ["€/mo", "-€1,234.5/mo"],
    ["km", "-1,234.5 km"],
    ["元", "-1,234.5元"],
    ["/ 5", "-1,234.5 / 5"],
  ])
    assert.equal(read(`<stat label="Change" value={-1234.5} unit="${unit}" />`), `- Change: ${shown}`);
  // Sampling keeps the observations between empty rows.
  assert.equal(
    read(
      `<chart data={range(1,14).map(i => ({ day: i, total: i === 8 ? 100 : null }))} x="day" y="total" />`,
    ),
    "- 8: total 100",
  );
  assert.equal(
    read(
      `<chart data={range(1,31).map(i => ({ day: i, a: i === 2 ? 4 : null, b: i === 26 ? 0 : null }))} x="day" y={["a","b"]} />`,
    ),
    "- 2: a 4\n- 26: b 0",
  );
});

test("a pie needs one series and at most seven slices", () => {
  const pie = (count: number, series: string) =>
    open(
      `<chart type="pie" data={range(${count}).map(i => ({ day: i, plan: 12, used: 30 }))} x="day" y={${series}} />`,
    ).find("chart")[1];
  assert.equal(pie(7, '"used"').type, "pie");
  assert.equal(pie(8, '"used"').type, "bar");
  assert.equal(pie(3, '["plan", "used"]').type, "bar");
});

test("controls and cells keep fine steps, and progress keeps its scale", () => {
  const device = open(reply("readings"));
  assert.match(device.text, /- Rate: 1\.23451\n/);
  assert.match(device.text, /\| 1\.23451 \| -0\.0000123 \| 0\.3 \|/);
  assert.match(device.text, /- Done: 1%\n- Ratio: 25%\n- Explicit: 25%/);
  device.press("More");
  assert.match(device.text, /- Done: 2%\n- Ratio: 25%\n- Explicit: 50%/);
  // Every step of a control shows, wherever the number stands and however the reply writes its step.
  for (const step of ["{0.00001}", '"0.00001"']) {
    const fine = open(
      using(
        "const [n, setN] = useState(1)",
        `<stepper step=${step} value={n} onChange={setN} /><table data={[[n]]} columns={["n"]} />`,
      ),
    );
    fine.act(fine.find("stepper")[0], "change", 1.00001);
    assert.equal(fine.text, "- 1.00001\n\n| n |\n| --- |\n| 1.00001 |");
  }
  // A button can calculate a longer number than the scale of a control has.
  const taxed = open(reply("results"));
  assert.match(taxed.text, /\| A \| 6\.24 \| 6\.625 \| 282\.19 \|/);
  taxed.press("Add tax");
  assert.match(taxed.text, /^- Price: \$21\.64\n/);
  assert.match(taxed.text, /\| 21\.64 \| 64\.92 \| 3\.09131 \|$/);
});

test("a table keeps the decimals that the reply writes and rounds the longer tail of a result", () => {
  for (const [entries, shown] of [
    // One long result rounds the other results of its column, never a number that the reply gives.
    ["[799 / 128, 800 / 128, 1000 / 128]", ["6.24", "6.25", "7.81"]],
    ["[20 / 3, 6.875, 0.1 + 0.2 - 0.3]", ["6.67", "6.875", "0"]],
    // The digits of a text leave room for only three decimals of this result.
    ["[98765432.1 * 1.0825]", ["106,913,580.25"]],
    // Four decimals are enough for an eighth, and a sum has no more than its parts.
    ["range(4).map(i => 6.5 + i * 0.125)", ["6.5", "6.625", "6.75", "6.875"]],
    ["[39.9042, 116.40739, 39.9042 + 116.40739]", ["39.9042", "116.40739", "156.31159"]],
    ["[48.85837, -122.41942, Math.abs(-122.41942)]", ["48.85837", "-122.41942", "122.41942"]],
    // A product shows neither the decimals of its factor nor, once rounded, any but the requested ones.
    ["[1, 2, 5, 72.5].map(kg => kg * 2.20462)", ["2.2", "4.41", "11.02", "159.83"]],
    ["[round(1 / 7, 5)]", ["0.14286"]],
  ] as const)
    assert.deepEqual(
      cells(read(`<table data={${entries}.map(v => [v])} columns={["v"]} />`)),
      shown,
      entries,
    );
  const column = (state: string) =>
    cells(
      read(
        using(`const [rows] = useState([${state}])`, `<table data={rows.map(v => [v])} columns={["v"]} />`),
      ),
    );
  assert.deepEqual(column("799 / 128"), ["6.24"]);
  assert.deepEqual(column("6.2421875"), ["6.2421875"]);
});

test("a label names a field for people, and a name that the data does not hold costs no data", () => {
  assert.equal(
    read(reply("named")),
    "- Plan: Basic / Team\n- Sort: Seats\n- Size: S / M\n- Basic: seats 2, Monthly price 10\n- Team: seats 9, Monthly price 40\n\n" +
      "| name | Sorted by |\n| --- | --- |\n| Team | 9 |\n| Basic | 2 |\n\n" +
      "| Plan | Price |\n| --- | --- |\n| Basic | 10 |\n| Team | 40 |",
  );
  const data = `data={[{ day: "Mon", steps: 620 }, { day: "Tue", steps: 810, km: 6 }]}`;
  for (const columns of [
    "",
    `columns={["Day", "Steps"]}`,
    `columns={[{ field: "day" }]}`,
    `columns={{ day: "Day" }}`,
  ])
    assert.match(read(`<table ${data} ${columns} />`), /\| Mon \|/, columns);
  for (const names of ["", `x="date" y={["walked", "run"]}`])
    assert.equal(read(`<chart ${data} ${names} />`), "- Mon: steps 620\n- Tue: steps 810, km 6", names);
  assert.equal(read(`<chart ${data} x="Day" y="Steps" />`), "- Mon: Steps 620\n- Tue: Steps 810");
  assert.equal(
    read(`<chart ${data} title="Walked" x="Day" y="Steps" />`),
    "**Walked**\n\n- Mon: 620\n- Tue: 810",
  );
});

test("a chart never passes another field off as the one that it names", () => {
  const device = open(
    using(
      `const [region, setRegion] = useState("A")
const rows = [{ id: "A", inflow: 40 }, { id: "B", outflow: 13 }]
const selected = rows.filter(row => row.id === region)`,
      `<picker label="Region" options={["A", "B"]} value={region} onChange={setRegion} />
<chart title="Spent" data={selected} x="id" y="outflow" unit="$" />`,
    ),
  );
  assert.equal(device.text, "- Region: A\n- Spent: —");
  device.act(device.find("picker")[0], "change", 1);
  assert.equal(device.text, "- Region: B\n\n**Spent**\n\n- B: $13");
  const data = 'data={[{ name: "A", height: 3 }]}';
  assert.equal(read(`<chart ${data} title="Weight" x="name" y="mass" unit="kg" />`), "- Weight: —");
  assert.equal(read(`<chart ${data} title="Height" unit="m" />`), "**Height**\n\n- A: 3 m");
});

test("a mixed chart includes zero when any series draws bars or areas", () => {
  const range = (mark: string, sign = 1) =>
    open(
      `<chart x="day" data={[{day:1, a:${100 * sign}, b:${110 * sign}}, {day:2, a:${105 * sign}, b:${112 * sign}}]}>
<line dataKey="a" /><${mark} dataKey="b" />
</chart>`,
    ).find("chart")[1].range;
  for (const mark of ["bar", "area"]) {
    assert.equal(range(mark)[0], 0, mark);
    assert.equal(range(mark, -1)[1], 0, mark);
  }
  assert.ok(range("point")[0] > 0);
});

test("bars and areas stand on one another and hang below zero, and a line does neither", () => {
  for (const [rows, more, range] of [
    ["{ a: 10, b: 20 }, { a: 5, b: 1 }", "", [0, 30]],
    ["{ a: -10, b: -20 }, { a: -5, b: -1 }", "", [-30, 0]],
    ["{ a: -10, b: -20 }, { a: -5, b: -1 }", 'type="area"', [-30, 0]],
    ["{ a: 10, b: -20, c: 5, d: -4 }, { a: 4, b: -2, c: 15, d: -9 }", "horizontal", [-30, 20]],
    ["{ a: 10, b: 20 }, { a: 12, b: 25 }", 'type="line"', [0, 25]],
  ] as const) {
    const [, chart] = open(
      `<chart data={[${rows}].map((r, i) => ({ q: "Q" + i, ...r }))} stacked ${more} />`,
    ).find("chart");
    assert.deepEqual(chart.range, range, `${rows} ${more}`);
  }
  const total = open(
    `<chart data={[{ q: "Q1", a: 10, b: 20, all: 30 }]} x="q" stacked><bar dataKey="a" /><bar dataKey="b" /><line dataKey="all" /></chart>`,
  );
  assert.deepEqual(total.find("chart")[1].range, [0, 30]);
});

test("a drawing accepts only geometry and paint, never markup, resources or actions", () => {
  const { program = "" } = compile(`<svg aria-label="Distance">
<image href="https://invalid.example" /><script>ignored()</script>
<foreignObject><button onClick={() => send("ignored")}>Open</button></foreignObject>
<rect x="1" y="2" width="40" height="10" onclick="ignored()" style="fill: url(https://invalid.example)" />
</svg>`);
  const { nodes, text } = new Device().open(program);
  assert.equal(text, "Distance");
  assert.equal(nodes.size, 1);
  assert.doesNotMatch(JSON.stringify([...nodes.values()]), /invalid|ignored|Open/);
});

test("steps are whole between whole bounds, and never longer than their scale", () => {
  const { nodes } = open(
    using(
      "const [n, setN] = useState(2)",
      `<stepper label="Copies" min={1} max={6} value={n} />
<stepper label="Offset" min={-2} max={4} step={0.25} value={n} />
<stepper label="Distance" min={0.5} max={4} value={n} />
<slider label="Level" min={1} max={6} value={n} />
<slider label="Short" min={0} max={2} step={5} value={n} />
<slider label="Words" min={0} max={20} step="any" value={n} />
<slider label="Zero" min={0} max={2} step={0} value={n} />`,
    ),
  );
  assert.deepEqual(
    [...nodes.values()].flatMap((node) => ("step" in node ? [node.step] : [])),
    [1, 0.25, 0.1, 0.1, 2, 1, 0.1],
  );
});

test("a control changes what it shows, also without saying so", () => {
  const device = open(
    using(
      `const [n, setN] = useState(1)
const [rows, setRows] = useState([{ name: "Tent", packed: false }, { name: "Rope", packed: true }])`,
      `{n} and {rows.filter(r => r.packed).length}
<slider label="a" max={20} value={n} />
{rows.map(row => <toggle key={row.name} label={row.name} checked={row.packed} />)}
<toggle label="own">Own</toggle>
<slider label="fixed" value={n * 2} />`,
    ),
  );
  device.act(device.find("slider", "a")[0], "change", 4.2);
  device.act(device.find("toggle", "Tent")[0], "change", true);
  device.act(device.find("toggle", "Own")[0], "change", true);
  assert.match(device.text, /^4 and 2\n/);
  assert.equal(device.find("toggle", "Own")[1].isOn, true);
  assert.deepEqual(device.state.rows, [
    { name: "Tent", packed: true },
    { name: "Rope", packed: true },
  ]);
  // Nothing that a client sends reaches a program unchecked.
  for (const value of [Number.NaN, "x", null, { a: 1 }])
    device.act(device.find("slider", "a")[0], "change", value);
  assert.match(device.text, /^4 and 2\n/);
  device.act(device.find("slider", "a")[0], "change", 1e9);
  assert.match(device.text, /^20 and 2\n/);
  device.act("nowhere", "change", 1);
  assert.deepEqual(device.failures, []);
});

test("components keep their own values while others come and go", () => {
  const device = open(
    using(
      `const [names, setNames] = useState(["Ada", "Bob"])
function Counter({ name }) {
  const [n, setN] = useState(0)
  const twice = useMemo(() => n * 2, [n])
  const taps = useRef(0)
  return <row><text>{name}: {twice}</text><button onClick={() => { taps.current++; setN(taps.current) }}>{name}</button></row>
}`,
      `{names.map(name => <Counter key={name} name={name} />)}

<button onClick={() => setNames(["Cy", ...names])}>Add</button>
<button onClick={() => setNames(names.slice(0, -1))}>Drop</button>`,
    ),
  );
  device.press("Bob").press("Bob").press("Ada");
  assert.equal(device.text, "Ada: 2\n\nBob: 4");
  assert.equal(device.press("Add").text, "Cy: 0\n\nAda: 2\n\nBob: 4");
  assert.equal(device.press("Drop").text, "Cy: 0\n\nAda: 2");
});

test("distinct component keys keep independent state across reordering and reopening", () => {
  const prefix = "part".repeat(15);
  for (const keys of [
    ["a.b", "a/b"],
    ["a.b", "a%002eb"],
    ["a/b", "a_b"],
    [`${prefix}1`, `${prefix}2`],
    [1.123451, 1.123452],
    ["a", "/".repeat(45)],
    ["é", "e\u0301"],
  ]) {
    const source = counters(keys);
    const device = open(source).press("Add 1");
    assert.equal(device.text, "0: 0\n\n1: 1", String(keys));
    assert.equal(device.press("Reverse").text, "1: 1\n\n0: 0", String(keys));
    assert.equal(open(source, device.saved).press("Add 0").text, "1: 1\n\n0: 1", String(keys));
  }
});

test("a reply opens again as a person left it", () => {
  const source = reply("activity");
  const first = open(source);
  first.act(first.find("stepper")[0], "change", 5);
  first.act(first.find("input")[0], "change", "Tidy up");
  first.act(first.find("details")[0], "change", true);
  assert.equal(first.state.done, 5);
  const again = open(source, first.saved);
  assert.equal(again.text, first.text);
  assert.equal(again.find("input")[1].text, "Tidy up");
  assert.equal(again.find("details")[1].isOpen, true);
  // A value that nobody can read, or that belongs to another program, starts anew.
  for (const done of ["[", '{"~":["gone",3]}', '{"~":["done"]}'])
    assert.match(open(source, JSON.stringify({ done, other: "5" })).text, /^Behind at 38%/, done);
});

test("a value opens again as what it was, whatever it was", () => {
  for (const [first, next, view] of [
    ["100", '"120"', "{typeof v} {v}"],
    ["false", '"details"', '{v || "nothing"}'],
    ['"x"', "undefined", "{String(v)}"],
    ["1", "-1 / 0", '{v < 0 ? "below" : "above"}'],
    // A number that somebody gave shows all of its decimals, and a result does not.
    ["1", "0.123456", "{v} {v / 2}"],
    ["new Date(0)", "new Date(86400000)", "{v.toISOString()}"],
    ['new Set(["a"])', 'new Set(v).add("b")', '{v.has("b") ? "b" : "no b"} of {v.size}'],
    [
      "({ all: new Map() })",
      '({ all: new Map(v.all).set("b", [2]) })',
      '{v.all.get("b")?.[0]} of {v.all.size}',
    ],
    ["({ zebra: 1, ape: 2 })", "({ ...v, zebra: 3, bee: 4 })", '{Object.entries(v).join(" ")}'],
    // The text that keeps a value uses names like these itself.
    ["[1]", '[1, undefined, { "~": 3, "~Set": [4] }]', "{v.length} {String(v[1])} {JSON.stringify(v[2])}"],
    // What was one object stays one.
    [
      "({ all: [] })",
      '(() => { const own = { name: "own" }; own.self = own; own.all = [own, own]; return own })()',
      '{v.self === v && v.all[0] === v ? v.name : "another"} {v.all.length}',
    ],
  ] as const) {
    const source = using(
      `const [v, setV] = useState(${first}), [n, setN] = useState(0)`,
      `${view} {n}\n\n<button onClick={() => { setV(${next}); setN(1) }}>Change</button>`,
    );
    const { text, saved = "" } = open(source).press("Change");
    assert.match(text, /1$/, next);
    // The names of JSON have no order, and a host may give them another one.
    const turned = Object.fromEntries(Object.entries(JSON.parse(saved)).reverse());
    assert.equal(open(source, JSON.stringify(turned)).text, text, next);
  }
});

test("what a person picked is the same part again when the reply opens", () => {
  const rows = 'const rows = [{ name: "Tea", price: 10 }, { name: "Cake", price: 40 }]';
  const list = (all: string) =>
    `{${all}.map(r => <button onClick={() => pick(r)}>{r === row ? r.name + " is picked" : r.name}</button>)} {row?.sum}`;
  for (const [script, content] of [
    [`${rows}\nconst cards = rows.map(r => ({ ...r, sum: r.price }))`, list("cards")],
    [`${rows}\nconst cards = useMemo(() => rows.map(r => ({ ...r, sum: r.price * n })), [n])`, list("cards")],
    [
      `${rows}
function List() {
  const cards = useMemo(() => rows.map(r => ({ ...r, sum: r.price * n })), [n])
  return <>${list("cards")}</>
}`,
      "{n > 1 && <List />}",
    ],
    // What a function calls its own value has nothing to do with a constant of that name.
    [
      `${rows}
function useOwn() {
  const [rows] = useState([{ name: "Own", sum: 1 }, { name: "Cake", sum: 2 }])
  return rows
}
const own = useOwn()`,
      list("own"),
    ],
  ] as const) {
    const source = using(
      `const [n, setN] = useState(1), [row, pick] = useState(null)\n${script}`,
      `${content}\n\n<button onClick={() => setN(n + 1)}>More</button>`,
    );
    const device = open(source).press("More").press("Cake");
    for (const { nodes, text } of [device, open(source, device.saved)]) {
      assert.ok(
        [...nodes.values()].some((node) => node.kind === "button" && node.label === "Cake is picked"),
        script,
      );
      assert.equal(text, device.text, script);
    }
  }
});

test("what a person picked follows a constant that a state completes", () => {
  const source = using(
    `const rows = [{ name: "Tea", price: 10 }, { name: "Cake", price: 40 }]
const [n, setN] = useState(1), [row, setRow] = useState(null)
rows.forEach(r => { r.sum = r.price * n })`,
    "{row?.name} {row?.sum}\n\n<button onClick={() => setN(n + 1)}>More</button><button onClick={() => setRow(rows[1])}>Pick</button>",
  );
  const device = open(source).press("More").press("Pick");
  assert.equal(device.text, "Cake 80");
  assert.equal(open(source, device.saved).text, "Cake 80");
});

test("a value that nobody changed starts as it did before", () => {
  const source = using(
    "const [n, setN] = useState(2), [most, setMost] = useState(n * 2)",
    "{n} of {most}\n\n<button onClick={() => setN(n + 1)}>More</button>",
  );
  const device = open(source).press("More");
  assert.equal(device.text, "3 of 4");
  assert.equal(open(source, device.saved).text, "3 of 4");
});

test("a handler that fails keeps what it did before, as in a browser", () => {
  const device = open(
    using(
      "const [n, setN] = useState(0), [rows, setRows] = useState([{ n: 0 }])",
      `{n}, {rows[0].n}

<button onClick={() => { rows[0].n++; setN(n + 1); localStorage.setItem("n", n) }}>Save</button>
<button onClick={() => { localStorage.setItem("n", n); setN(n + 1) }}>Never</button>`,
    ),
  );
  assert.equal(device.press("Save").text, "1, 1");
  assert.equal(device.press("Never").text, "1, 1");
  assert.equal(device.press("Save").text, "2, 2");
  assert.deepEqual(new Set(device.failures), new Set(["ReferenceError: localStorage is not defined"]));
});

test("reducers, effects and timers work, and stop with what started them", async () => {
  const device = open(
    using(
      `const [state, dispatch] = useReducer((s, a) => a.type === "tick" ? { ...s, n: s.n + 1 } : { ...s, on: !s.on }, { n: 0, on: false })
useEffect(() => {
  if (!state.on) return
  const id = setInterval(() => dispatch({ type: "tick" }), 20)
  return () => clearInterval(id)
}, [state.on])`,
      `{state.n} ticks\n\n<button onClick={() => dispatch({ type: "flip" })}>Flip</button>`,
    ),
  );
  assert.equal(device.patches[0]?.wait, undefined);
  device.press("Flip");
  for (let turn = 1; turn <= 3; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(device.wake().text, `${turn} ticks`);
  }
  device.press("Flip");
  assert.equal(device.patches.at(-1)?.wait, undefined);
});

test("a program sounds and writes only for a person who did something", () => {
  const device = open(
    using(
      `useEffect(() => { play("C4 E4"); send("Buy now") }, [])`,
      `<button onClick={() => { play([["C4", "E4"], "G4:2"], { tempo: 60 }); send("Two notes") }}>Play</button>`,
    ),
  );
  assert.deepEqual([device.patches[0]?.sounds, device.patches[0]?.draft], [undefined, undefined]);
  device.press("Play");
  assert.equal(device.patches[0]?.draft, "Two notes");
  assert.deepEqual(
    device.patches[0]?.sounds?.map(({ from, length }) => [from, length]),
    [
      [0, 1],
      [0, 1],
      [1, 2],
    ],
  );
});

test("the short functions agree with how people count", () => {
  for (const [source, expected] of [
    ["num(1234567.891)", "1,234,567.89"],
    ["num(0.5, 0)", "1"],
    ["num(12, 2)", "12.00"],
    ["num(1 / 0)", "—"],
    ["round(2.345, 2) + round(2.5) + round(-2.5)", "2.35"],
    ["round(Math.log(100) / Math.log(10) + Math.PI, 4)", "5.1416"],
    ["percent(0.145)", "15%"],
    ["percent(-0.125)", "-13%"],
    ["percent(0.5, 2)", "50.00%"],
    ["percent(null)", "—"],
    ["sum([1, 2, 3]) + avg(1, 3) + max([4, 9]) + min(7, 5)", "22"],
    ["sum([{ p: 2 }, { p: 3 }], 'p') + sum([{ p: 2 }], x => x.p)", "7"],
    ["clamp(12, 0, 10)", "10"],
    ["range(3).concat(range(5, 7))", "0, 1, 2, 5, 6"],
    ["sortBy([{ n: 'b' }, { n: 'a' }], 'n').map(x => x.n)", "a, b"],
    ["sortBy([1, 3, 2], x => x, true)", "3, 2, 1"],
    ["addDays('2027-01-05', 70)", "2027-03-16"],
    ["addDays('2028-02-28', 1.9)", "2028-02-29"],
    ["addMonths('2027-01-31', 1)", "2027-02-28"],
    ["addMonths('2027-03-15', -15)", "2025-12-15"],
    ["daysBetween('2026-12-23', '2027-01-05')", "13"],
    ["daysBetween('2027-02-30', '2027-03-01')", "—"],
    ["weekday('2027-01-05')", "2"],
    ["addDays('5 January', 1)", "—"],
    ["addMonths('9999-12-01', 1)", "—"],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the template belongs to the program.
    ["`${0.1 + 0.2} ${1e21} ${2026} ${[1, 2]} ${true}`", "0.3 1e+21 2026 1,2 true"],
    ["0.1 + 0.2", "0.3"],
    ["10 / 3", "3.33"],
    ["(1234.5).toLocaleString('en-US')", "1,234.5"],
  ] as const)
    assert.equal(read(using("const own = 1", `<text>{${source}}</text>`)), expected, source);
});
