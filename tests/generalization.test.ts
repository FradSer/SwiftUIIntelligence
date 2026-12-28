import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Code, compile, createStreamCompiler, engine } from "../compiler/index.ts";
import { engineFile } from "../compiler/engine.ts";
import { Device, run } from "./device.ts";
import { generalizationCases } from "./generalization.ts";

test("TypeScript annotations in scripts and braces compile without losing JS semantics", () => {
  const tsReply = `<script>
import type { Foo } from "foo";
export type Bar = string | number;
interface Entry {
  label: string;
  amount: number;
  note?: string;
}
declare const ambient: string;
type Summary = { total: number; maxItem: string };
const entries = [
  { label: "Rent", amount: 1200 },
  { label: "Food", amount: 450, note: "weekly" },
] as const satisfies readonly Entry[];
const pickTop = <T extends Entry>(list: readonly T[]): T => [...list].sort((a, b) => b.amount - a.amount)[0]!;
function formatLabel(item: Entry, prefix?: string): string {
  return prefix ? \`\${prefix}: \${item.label}\` : item.label;
}
const summary: Summary = { total: sum(entries, "amount"), maxItem: formatLabel(pickTop(entries), "Top") };
</script>

**{summary.maxItem}** — \${num(summary.total as number, 0)}

<stat label="Total" value={summary.total!} unit="$" />`;

  const { program } = compile(tsReply);
  assert.ok(program);
  const device = new Device().open(program);
  assert.deepEqual(device.failures, []);
  assert.equal(device.text, "**Top: Rent** — $1,650\n\n- Total: $1,650");

  // Ensure plain JS edge cases stay untouched.
  const jsReply = `<script>
const flag = true;
const as = 3;
const obj = { type: "demo", note: flag ? "a: b" : "c: d" };
const out = !flag ? 0 : as !== 2 ? obj.note.length : 1;
const cond = 1 < 2 && 3 > 1;
</script>

<stat label="Out" value={cond ? out : 0} />`;
  const jsDevice = new Device().open(compile(jsReply).program ?? "");
  assert.deepEqual(jsDevice.failures, []);
  assert.equal(jsDevice.text, "- Out: 4");
});

test("leading prose waits cleanly for an open script longer than 1,000 characters", () => {
  const padding = Array.from({ length: 40 }, (_, i) => `{ name: "Item ${i}", value: ${i + 10} }`).join(",\n  ");
  const full = `Total value is **{total}**.\n\n<script>\nconst rows = [\n  ${padding}\n];\nconst total = sum(rows, "value");\n</script>\n\n<stat label="Total" value={total} />`;
  const cut = full.indexOf("</script>") - 5;
  assert.ok(cut > 1_000);
  const partial = compile(full.slice(0, cut), true, new Code());
  assert.doesNotMatch(partial.text, /—/);
  const finished = compile(full, false, new Code());
  const device = new Device().open(finished.program ?? "");
  assert.deepEqual(device.failures, []);
  assert.match(device.text, /^Total value is \*\*1180\*\*/);
});

test("stream compiler deduplicates frames, drops oversized programs, and gates plain replies", async () => {
  const wasm = await WebAssembly.compile(readFileSync(engineFile));
  const pages = await engine(wasm);

  const stream = createStreamCompiler(pages({ locale: "en-US", timeZone: "UTC" }));
  const first = await stream.push("Hello world", false);
  assert.ok(first);
  assert.equal(first.isInterface, false);
  assert.equal(first.document, undefined);
  assert.equal(await stream.push("Hello world", false), undefined);
  const done = await stream.push("Hello world", true);
  assert.equal(done?.isComplete, true);
  stream.close();

  const capped = createStreamCompiler(pages(), { maxProgramLength: 10 });
  const fallback = await capped.push(`<stat label="Price" value={42} unit="$" />`, true);
  assert.ok(fallback);
  assert.equal(fallback.isInterface, false);
  assert.equal(fallback.document, undefined);
  capped.close();
});

test("chart supports reference lines, reference areas, and histogram auto-binning", () => {
  const ref = `<chart title="Spend" x="m" y="v" data={[{ m: "Jan", v: 40 }, { m: "Feb", v: 85 }]}>
  <ReferenceLine y={100} label="Budget" stroke="red" />
  <ReferenceArea y1={20} y2={60} label="Comfort" fill="green" />
</chart>`;
  const refDevice = new Device().open(compile(ref).program ?? "");
  assert.deepEqual(refDevice.failures, []);
  const [, chartNode] = refDevice.find("chart");
  assert.equal(chartNode.guides?.length, 2);
  assert.ok(chartNode.range[1] >= 100);
  assert.match(refDevice.text, /Budget: 100/);

  const hist = `<chart type="histogram" title="Latency" data={[12, 18, 22, 24, 29, 31, 35, 42, 47, 55]} bins={5} />`;
  const histDevice = new Device().open(compile(hist).program ?? "");
  assert.deepEqual(histDevice.failures, []);
  const [, histNode] = histDevice.find("chart");
  assert.equal(histNode.type, "bar");
  assert.ok(histNode.labels.length >= 4);
  assert.equal(
    histNode.series[0]?.values.reduce((total: number, value: number | null) => total + (value ?? 0), 0),
    10,
  );
});

test("table preserves non-interactive rich marks and sortable/searchable flags", () => {
  const reply = `<table sortable searchable>
  <thead><tr><th>Item</th><th>Status</th><th>Done</th></tr></thead>
  <tbody>
    <tr><td>Build</td><td><badge color="green">Pass</badge></td><td><progress value={100} unit="%" /></td></tr>
    <tr><td>Docs</td><td><badge color="orange">WIP</badge></td><td><progress value={40} max={100} /></td></tr>
  </tbody>
</table>`;
  const device = new Device().open(compile(reply).program ?? "");
  assert.deepEqual(device.failures, []);
  const [, tableNode] = device.find("table");
  assert.equal(tableNode.sortable, true);
  assert.equal(tableNode.searchable, true);
  assert.deepEqual(tableNode.marks?.[0]?.[1], { kind: "badge", text: "Pass", color: "green" });
  assert.deepEqual(tableNode.marks?.[0]?.[2], { kind: "progress", value: "100%", share: 1 });
  assert.equal(tableNode.rows[0]?.[1], "Pass");
  assert.equal(tableNode.rows[0]?.[2], "100%");
});

test("SVG supports clipPath, use (cycle-safe), and feDropShadow filters", () => {
  const reply = `<svg viewBox="0 0 200 100" aria-label="Clipped badge">
  <defs>
    <clipPath id="win"><rect x="0" y="0" width="120" height="80" rx="8" /></clipPath>
    <filter id="sh"><feDropShadow dx="1" dy="2" stdDeviation="3" floodColor="#000000" floodOpacity="0.4" /></filter>
    <circle id="dot" cx="0" cy="0" r="10" fill="red" />
    <g id="loop"><use href="#loop" /></g>
  </defs>
  <g clipPath="url(#win)">
    <use href="#dot" x="40" y="40" filter="url(#sh)" />
    <use href="#loop" />
  </g>
</svg>`;
  const device = new Device().open(compile(reply).program ?? "");
  assert.deepEqual(device.failures, []);
  const [, svgNode] = device.find("drawing");
  assert.equal(svgNode.shapes.length, 1);
  assert.equal(svgNode.shapes[0]?.clip?.shape, "rect");
  assert.deepEqual(svgNode.shapes[0]?.clip?.matrix, [1, 0, 0, 1, 0, 0]);
  assert.equal(svgNode.shapes[0]?.shadow?.blur, 3);
  assert.deepEqual(svgNode.shapes[0]?.matrix, [1, 0, 0, 1, 40, 40]);
});

test("messy real-LLM TypeScript and Recharts wrapper patterns compile cleanly", () => {
  const cases: [string, string, string][] = [
    [
      "destructured-param",
      `<script>\nconst fn = ({ a, b }: { a: number; b?: string }): number => a + (b?.length ?? 0);\n</script>\n<stat label="R" value={fn({ a: 2, b: "hi" })} />`,
      "- R: 4",
    ],
    [
      "default-param",
      `<script>\nfunction foo(x: number = 1, y: string = "ab"): string { return y.repeat(x); }\n</script>\n<stat label="R" value={foo(2, "x")} />`,
      "- R: xx",
    ],
    [
      "type-predicate",
      `<script>\ninterface Row { v?: number }\nconst rows: Row[] = [{ v: 1 }, {}, { v: 3 }];\nconst ok = rows.filter((r): r is { v: number } => typeof r.v === "number");\n</script>\n<stat label="R" value={sum(ok, "v")} />`,
      "- R: 4",
    ],
    [
      "const-var-comma",
      `<script>\nconst a: number = 1, b: number = 2;\n</script>\n<stat label="R" value={a + b} />`,
      "- R: 3",
    ],
    [
      "class-field-types",
      `<script>\nclass Box { public value: number = 5; private label: string = "ok"; }\nconst b = new Box();\n</script>\n<stat label="R" value={b.value} />`,
      "- R: 5",
    ],
    [
      "as-chain-and-nonnull",
      `<script>\nconst rows = [{ meta: { score: 9 } }];\nconst x: unknown = rows[0]!.meta!.score;\nconst y = x as unknown as number;\n</script>\n<stat label="R" value={y} />`,
      "- R: 9",
    ],
    [
      "jsx-typed-handler",
      `<script>\nconst [n, setN] = useState<Array<{ id: string }>>([{ id: "a" }]);\n</script>\n<slider label="N" min={0} max={10} value={n.length} onChange={(v: number) => setN(range(v).map((i: number) => ({ id: String(i) })))} />\n<stat label="R" value={n.length} />`,
      "- N: 1\n- R: 1",
    ],
    [
      "recharts-wrapper",
      `<script>\nconst data = [{ m: "Jan", v: 10 }, { m: "Feb", v: 25 }];\n</script>\n<ResponsiveContainer width="100%" height={200}><BarChart data={data}><CartesianGrid /><XAxis dataKey="m" /><YAxis /><Tooltip /><Legend /><Bar dataKey="v" fill="blue" /><ReferenceLine y={20} label="Goal" stroke="green" /></BarChart></ResponsiveContainer>`,
      "- Jan: v 10\n- Feb: v 25\n- Goal: 20",
    ],
    [
      "timeline-and-steps",
      `<timeline><item title="Depart" description="08:00" /></timeline>\n<steps><step title="Pack" description="Done" /><step title="Go" description="Ready" /></steps>`,
      "- **Depart**: 08:00\n\n1. **Pack**: Done\n2. **Go**: Ready",
    ],
    [
      "statcard-and-callout",
      `<statcard><stat label="MRR" value={1200} unit="$" /></statcard>\n<callout variant="warning" title="Note">Check bounds.</callout>`,
      "- MRR: $1,200\n\n**Note**\n\nCheck bounds.",
    ],
  ];
  for (const [name, source, expected] of cases) {
    const { program } = compile(source);
    assert.ok(program, name);
    const device = new Device().open(program);
    assert.deepEqual(device.failures, [], name);
    assert.equal(device.text, expected, name);
  }
});

test("all generalization corpus cases pass compile, QuickJS, wire limit, and restraint checks", async () => {
  for (const item of generalizationCases) {
    const compiled = compile(item.reply);
    if (compiled.program) {
      assert.ok(compiled.program.length <= 64_000, `${item.id}: program exceeds 64 KB`);
      const drawn = await run(compiled.program);
      assert.ok(drawn, `${item.id}: QuickJS draw failed`);
      assert.deepEqual(drawn.failures, [], `${item.id}: runtime failures`);
      assert.equal(drawn.isInterface, item.expectInterface, `${item.id}: isInterface mismatch`);
      for (const expected of item.expectText ?? [])
        assert.ok(drawn.text.includes(expected), `${item.id}: expected "${expected}" in "${drawn.text}"`);
      for (const forbidden of item.forbidText ?? [])
        assert.ok(!drawn.text.includes(forbidden), `${item.id}: forbidden "${forbidden}" in "${drawn.text}"`);
      for (const query of drawn.queries)
        assert.doesNotMatch(query, /^https?:\/\//i, `${item.id}: query leaked URL ${query}`);
    } else {
      assert.equal(item.expectInterface, false, `${item.id}: expected interface but no program emitted`);
      for (const expected of item.expectText ?? [])
        assert.ok(compiled.text.includes(expected), `${item.id}: expected "${expected}" in "${compiled.text}"`);
      for (const forbidden of item.forbidText ?? [])
        assert.ok(!compiled.text.includes(forbidden), `${item.id}: forbidden "${forbidden}" in "${compiled.text}"`);
    }
  }
});

test("timers pass timestamps only to requestAnimationFrame callbacks", async () => {
  const reply = `<script>
const [timeoutArgs, setTimeoutArgs] = useState(-1);
const [timeoutDefault, setTimeoutDefault] = useState(0);
const [intervalArgs, setIntervalArgs] = useState(-1);
const [frameType, setFrameType] = useState("pending");
useEffect(() => {
  const t1 = setTimeout((...args) => setTimeoutArgs(args.length), 0);
  const t2 = setTimeout((value = 7) => setTimeoutDefault(value), 0);
  const iv = setInterval((...args) => { setIntervalArgs(args.length); clearInterval(iv); }, 0);
  const raf = requestAnimationFrame((ts) => setFrameType(typeof ts));
  return () => { clearTimeout(t1); clearTimeout(t2); clearInterval(iv); cancelAnimationFrame(raf); };
}, []);
</script>
<stat label="TA" value={timeoutArgs} />
<stat label="TD" value={timeoutDefault} />
<stat label="IA" value={intervalArgs} />
<stat label="FT" value={frameType} />`;
  const { program } = compile(reply);
  assert.ok(program);
  const device = new Device().open(program);
  assert.deepEqual(device.failures, []);
  await new Promise((resolve) => setTimeout(resolve, 40));
  device.wake();
  assert.equal(device.text, "- TA: 0\n- TD: 7\n- IA: 0\n- FT: number");
});

test("stripTypeScript handles divisions, adjacent JSX closing tags, bare class fields, and Markdown table cells", () => {
  const reply = `<script>
const a: number = 10;
const b: number = 2;
const c: number = 6;
const d: number = 3;
const ratio = a / b + c / d;
const numRatio = 10 / 2 + 6 / 3;
const unit = "km/h";
class Counter {
  count: number
  label: string = "ok"
  opt?
  public pubOpt?
  public readonly tag: string = "v1"
  public readonly?: boolean = true
  public get?: string = "g"
  set: boolean = true
  async: boolean = false
  a = 1 as number
  b: number = 2
  re = /^[a-z]+$/i
  private static total: number = 9
  public static readonly factor: number = 2
  clamp = (v: number) => v > 0 ?
    v : 0
  constructor(n: number) { this.count = n }
}
const raw: unknown = 1
type Mode = "a" | "b"
const mode: Mode = "a"
const counter = new Counter(5);
const x: number = 3.6;
</script>

<badge>one</badge><badge>two</badge>

| Metric | Value |
| --- | --- |
| Ratio | {ratio} |
| Num | {numRatio} |
| Unit | {unit} |
| Count | {counter.count} |
| Label | {counter.label} |
| Tag | {counter.tag} |
| RO | {String(counter.readonly)} |
| Get | {counter.get} |
| Set | {String(counter.set)} |
| Async | {String(counter.async)} |
| AB | {counter.a + counter.b} |
| Total | {Counter.total} |
| Factor | {Counter.factor} |
| Clamp | {counter.clamp(5)} |
| Regex | {String(counter.re.test("abc"))} |
| Mode | {mode} |
| Rounded | {Math.round(x as number)} |`;

  const { program } = compile(reply);
  assert.ok(program);
  const device = new Device().open(program);
  assert.deepEqual(device.failures, []);
  assert.match(device.text, /one/);
  assert.match(device.text, /two/);
  assert.match(device.text, /\| Ratio \| 7 \|/);
  assert.match(device.text, /\| Num \| 7 \|/);
  assert.match(device.text, /\| Unit \| km\/h \|/);
  assert.match(device.text, /\| Count \| 5 \|/);
  assert.match(device.text, /\| Label \| ok \|/);
  assert.match(device.text, /\| Tag \| v1 \|/);
  assert.match(device.text, /\| RO \| true \|/);
  assert.match(device.text, /\| Get \| g \|/);
  assert.match(device.text, /\| Set \| true \|/);
  assert.match(device.text, /\| Async \| false \|/);
  assert.match(device.text, /\| AB \| 3 \|/);
  assert.match(device.text, /\| Total \| 9 \|/);
  assert.match(device.text, /\| Factor \| 2 \|/);
  assert.match(device.text, /\| Clamp \| 5 \|/);
  assert.match(device.text, /\| Regex \| true \|/);
  assert.match(device.text, /\| Mode \| a \|/);
  assert.match(device.text, /\| Rounded \| 4 \|/);
});

test("stream compiler evaluates plain text even when compiled program exceeds maxProgramLength", async () => {
  const wasm = await WebAssembly.compile(readFileSync(engineFile));
  const pages = await engine(wasm);
  const capped = createStreamCompiler(pages(), { maxProgramLength: 10 });
  const reply = `<script>const total = 19 + 23;</script>\n\nTotal: **{total}**`;
  const update = await capped.push(reply, true);
  assert.ok(update);
  assert.equal(update.isInterface, false);
  assert.equal(update.document, undefined);
  assert.equal(update.text, "Total: **42**");
  capped.close();
});

test("SVG <use> stops mutual cycles without duplicating shapes", () => {
  const reply = `<svg viewBox="0 0 100 100">
  <defs>
    <g id="a"><use href="#b" /><circle cx="20" cy="20" r="8" fill="blue" /></g>
    <g id="b"><use href="#a" /></g>
  </defs>
  <use href="#a" />
</svg>`;
  const device = new Device().open(compile(reply).program ?? "");
  assert.deepEqual(device.failures, []);
  const [, svgNode] = device.find("drawing");
  assert.equal(svgNode.shapes.length, 1);
});

test("histogram bins record arrays with string labels when y names a measured field", () => {
  const reply = `<chart type="histogram" title="Scores" y="score" bins={4} data={[
    { id: "s1", score: 52 },
    { id: "s2", score: 61 },
    { id: "s3", score: 68 },
    { id: "s4", score: 74 },
    { id: "s5", score: 85 },
    { id: "s6", score: 93 },
  ]} />`;
  const device = new Device().open(compile(reply).program ?? "");
  assert.deepEqual(device.failures, []);
  const [, chartNode] = device.find("chart");
  assert.equal(chartNode.type, "bar");
  assert.ok(chartNode.labels.length >= 4);
  assert.equal(
    chartNode.series[0]?.values.reduce((sum: number, v: number | null) => sum + (v ?? 0), 0),
    6,
  );
});

test("categorical charts drop out-of-range numeric X guides", () => {
  const reply = `<chart type="bar" x="m" y="v" data={[{ m: "Q1", v: 10 }, { m: "Q2", v: 20 }]}>
  <ReferenceLine x={1e20} label="Huge" />
  <ReferenceLine x={5} label="OutOfBounds" />
  <ReferenceLine x={-0.5} label="HalfZero" />
  <ReferenceLine x="Q2" label="Valid" />
</chart>`;
  const device = new Device().open(compile(reply).program ?? "");
  assert.deepEqual(device.failures, []);
  const [, chartNode] = device.find("chart");
  assert.equal(chartNode.guides?.length, 2);
  assert.equal(chartNode.guides?.[0]?.value, 0);
  assert.equal(chartNode.guides?.[0]?.label, "HalfZero");
  assert.equal(chartNode.guides?.[1]?.axis, "x");
  assert.equal(chartNode.guides?.[1]?.value, 1);
  assert.equal(chartNode.guides?.[1]?.label, "Valid");
});

test("sortable table preserves numeric sortValues across localized formatted cells", () => {
  const reply = `<table sortable data={[{ item: "Low", value: 1.5 }, { item: "High", value: 10 }]} columns={[
    { key: "item", label: "Item" },
    { key: "value", label: "Value", format: (v) => v.toLocaleString("de-DE") },
  ]} />`;
  const device = new Device().open(compile(reply).program ?? "");
  assert.deepEqual(device.failures, []);
  const [, tableNode] = device.find("table");
  assert.equal(tableNode.sortable, true);
  assert.deepEqual(tableNode.sortValues, [
    [null, 1.5],
    [null, 10],
  ]);
});

test("eval.ts --input honors optional expectInterface and rejects mismatches", () => {
  const dir = mkdtempSync(join(tmpdir(), "sui-eval-"));
  const file = join(dir, "rows.jsonl");
  try {
    writeFileSync(
      file,
      [
        JSON.stringify({ id: "unlabeled", reply: `<stat label="X" value={1} />` }),
        JSON.stringify({ id: "labeled-ok", reply: `<stat label="X" value={1} />`, expectInterface: true }),
      ].join("\n"),
    );
    const okOut = execFileSync(
      process.execPath,
      ["--experimental-strip-types", "scripts/eval.ts", "--input", file],
      { encoding: "utf8" },
    );
    const parsed = JSON.parse(okOut) as { total: number; passed: number; failed: number };
    assert.equal(parsed.total, 2);
    assert.equal(parsed.passed, 2);
    assert.equal(parsed.failed, 0);

    writeFileSync(
      file,
      JSON.stringify({ id: "mismatch", reply: `<stat label="X" value={1} />`, expectInterface: false }),
    );
    assert.throws(() =>
      execFileSync(process.execPath, ["--experimental-strip-types", "scripts/eval.ts", "--input", file], {
        encoding: "utf8",
      }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime persists timer state, preserves Date on time edits, allows required 0, and makes useId unique", async () => {
  // 1. Timer-driven state changes emit saved state.
  const timerReply = `<script>
const [n, setN] = useState(0);
const [armed, setArmed] = useState(false);
useEffect(() => {
  if (!armed) return;
  const id = setTimeout(() => setN(2), 0);
  return () => clearTimeout(id);
}, [armed]);
</script>
<button onClick={() => { setN(1); setArmed(true); }}>Go</button>
<stat label="N" value={n} />`;
  const timerDevice = new Device().open(compile(timerReply).program ?? "");
  timerDevice.press("Go");
  assert.equal(timerDevice.state.n, 1);
  await new Promise((resolve) => setTimeout(resolve, 25));
  timerDevice.wake();
  assert.equal(timerDevice.text, "- N: 2");
  assert.equal(timerDevice.state.n, 2);

  // 2. Time-only control backed by a Date keeps the calendar date.
  const dateReply = `<script>
const [when, setWhen] = useState(new Date(2026, 4, 10, 14, 20));
</script>
<input type="time" label="Meeting" value={when} onChange={setWhen} />
<stat label="Date" value={Number.isNaN(when.getTime()) ? "invalid" : \`\${when.getFullYear()}-\${when.getMonth() + 1}-\${when.getDate()} \${when.getHours()}:\${when.getMinutes()}\`} />`;
  const dateDevice = new Device().open(compile(dateReply).program ?? "");
  dateDevice.act(dateDevice.find("date")[0], "change", "09:30");
  assert.deepEqual(dateDevice.failures, []);
  assert.match(dateDevice.text, /- Date: 2026-5-10 9:30$/);

  // 3. Required numeric input accepts 0 as a valid value.
  const formReply = `<script>
const [count, setCount] = useState(0);
const [submitted, setSubmitted] = useState(-1);
</script>
<form onSubmit={() => setSubmitted(count)}>
  <input type="number" required label="Count" value={count} onChange={setCount} />
  <button type="submit">Send</button>
</form>
<stat label="Sent" value={submitted} />`;
  const formDevice = new Device().open(compile(formReply).program ?? "");
  assert.equal(formDevice.find("button", "Send")[1].isDisabled, undefined);
  formDevice.press("Send");
  assert.match(formDevice.text, /- Sent: 0$/);

  // 4. Multiple useId() calls in one component produce distinct stable identifiers.
  const idReply = `<script>
function Pair() {
  const a = useId();
  const b = useId();
  return <stat label={a === b ? "same" : "distinct"} value={\`\${a}|\${b}\`} />;
}
</script>
<Pair />`;
  const idDevice = new Device().open(compile(idReply).program ?? "");
  assert.deepEqual(idDevice.failures, []);
  assert.match(idDevice.text, /- distinct: /);
});
