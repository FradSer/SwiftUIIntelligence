import assert from "node:assert/strict";
import test from "node:test";
import { compile, interfaceGuide } from "../compiler/index.ts";
import { meaning, plainName } from "../runtime/elements.ts";
import { components, provided } from "../runtime/names.ts";
import { Device, run } from "./device.ts";
import { interfaceReplies } from "./replies.ts";

const drawn = (reply: string, reader?: Parameters<typeof run>[1]) =>
  run(compile(reply).program ?? "", reader);

test("a server says what a client shows", async () => {
  for (const [name, reply] of Object.entries(interfaceReplies)) {
    const { program = "" } = compile(reply);
    const device = new Device().open(program);
    const found = await run(program);
    assert.equal(found?.text, device.text, name);
    assert.deepEqual(found?.failures, device.failures, name);
    assert.equal(found?.isInterface, true, name);
  }
});

test("a server tells which pictures to look for, and when words are all there is", async () => {
  const pictures = `<gallery>{["cliffs of Moher", "Giant's Causeway"].map(name => <image key={name} query={name} />)}</gallery>\n\n<image query="cliffs of Moher" alt="Again" />`;
  assert.deepEqual((await drawn(pictures))?.queries, ["cliffs of Moher", "Giant's Causeway"]);
  const words = await drawn("<script>\nconst total = 3 * 4\n</script>\n\nThat makes **{total}**.");
  assert.deepEqual(words, { text: "That makes **12**.", queries: [], isInterface: false, failures: [] });
  // A program that has yet to do something shows more than its words.
  const later = await drawn(
    "<script>\nconst [n, setN] = useState(3)\nuseEffect(() => { const id = setTimeout(() => setN(n - 1), 1000); return () => clearTimeout(id) }, [n])\n</script>\n\n{n}",
  );
  assert.equal(later?.isInterface, true);
  // A list on a server is only as long as what it shows.
  assert.equal(await run("this is no program"), undefined);
});

test("numbers and dates follow the reader, not the server", async () => {
  const reply = `<script>
const start = new Date(0)
const parts = [
  (1234.5).toLocaleString(),
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(1234.5),
  start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  start.getHours(),
  start.toLocaleDateString("en-US", { month: "long", day: "numeric", weekday: "short" }),
  new Intl.PluralRules("en").select(1),
  ["z", "ä", "a"].sort((left, right) => left.localeCompare(right, "de")).join(""),
  new Date("2027-07-01T12:00:00Z").getHours(),
]
</script>

{parts.join(" | ")}`;
  const read = async (locale: string, timeZone: string) =>
    (await drawn(reply, { locale, timeZone }))?.text.replace(/\s/g, " ");
  assert.equal(
    await read("zh-CN", "Asia/Shanghai"),
    "1,234.5 | 1.234,50 € | 08:00 | 8 | Thu, January 1 | one | aäz | 20",
  );
  assert.equal(
    await read("de-DE", "America/New_York"),
    "1.234,5 | 1.234,50 € | 19:00 | 19 | Wed, December 31 | one | aäz | 8",
  );
  assert.equal(
    (await drawn(`{(1).toLocaleString("no such language")}\n\n<stat label="A" value={1} />`))?.text,
    "—\n\n- A: 1",
  );
});

test("a reply that is too much for a device keeps its words", async () => {
  const reply = `The plan needs **three** steps.

<script>
const rows = range(1, 4000).map(i => ({ i, square: i * i }))
</script>

<table data={rows} columns={["i", "square"]} />`;
  assert.equal(await drawn(reply), undefined);
  assert.equal(compile(reply).text, "The plan needs **three** steps.");
});

test("a function that calls itself for ever costs a reply only its value", async () => {
  const reply = `<script>
const down = (n) => down(n + 1) + 1
</script>

<stat label="Depth" value={down(0)} />

<toggle label="On" />`;
  const { program = "" } = compile(reply);
  const text = "- Depth: —\n- [ ] On";
  assert.equal((await run(program))?.text, text);
  assert.equal(new Device().open(program).text, text);
});

test("the guide names only what exists, and its example works", async () => {
  const [, example = ""] = interfaceGuide.split("Example:\n");
  const { program = "" } = compile(example);
  const device = new Device().open(program);
  assert.equal(device.text, "**Need 3 more**\n\n- Count: 2");
  device.act(device.find("stepper")[0], "change", 5);
  device.press("Use result");
  assert.equal(device.patches[0]?.draft, "Ready");

  const known = new Set<string>(components);
  const solid = "sphere cylinder cone ring plane text3d";
  for (const [, tag = ""] of interfaceGuide.matchAll(/<([a-z]\w*)/g))
    assert.ok(tag === "script" || known.has(meaning(tag)) || solid.split(" ").includes(plainName(tag)), tag);
  const [, functions = ""] = /Short functions: (.*)\./.exec(interfaceGuide) ?? [];
  assert.ok(functions.length > 100);
  for (const [, name = ""] of functions.replace(/\([^)]*\)(?: excluding end)?/g, "").matchAll(/(\w+)/g))
    assert.ok((provided as readonly string[]).includes(name), name);
  for (const [, name = ""] of interfaceGuide.matchAll(/\b(play|send|use[A-Z]\w+)\b/g))
    assert.ok((provided as readonly string[]).includes(name), name);
});
