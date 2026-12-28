import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../compiler/compile.ts";
import { Code } from "../compiler/syntax.ts";
import { Device } from "./device.ts";
import { interfaceReplies, plainReplies } from "./replies.ts";

const reply = (name: string) => interfaceReplies[name] ?? assert.fail(name);

/** A whole reply on a client. */
function open(source: string) {
  const { program } = compile(source);
  assert.ok(program, source);
  const device = new Device().open(program);
  assert.ok(!device.patches.some(({ failed }) => failed), source);
  return device;
}
const read = (source: string) => {
  const { text, program } = compile(source);
  return program ? open(source).text : text;
};
/** The words so far, without the ends that marks of Markdown have only for the moment. */
const withoutEnds = (text: string) => text.replace(/(?:[*_~`]|\]?\(\))+$/, "").trimEnd();
/** A reply about these values. */
const using = (declarations: string, content: string) => `<script>\n${declarations}\n</script>\n\n${content}`;

test("the JavaScript of a reply works between its Markdown and its tags", () => {
  const { text, program = "" } = compile(reply("bakeSale"));
  assert.equal(
    program,
    '($)=>{"use strict";let n,setN;[n,setN]=useState(10,"n");return["## Bake sale\\n\\n$",$.x(n*2)," raised\\n\\n",' +
      '$.h("button",{onClick:()=>($.t(),setN(n + 1))},"Sell a cookie")]}',
  );
  // Without its program, the reply claims nothing about the value.
  assert.equal(text, "## Bake sale\n\n$— raised\n\nSell a cookie");
  const device = open(reply("bakeSale"));
  assert.equal(device.text, "## Bake sale\n\n$20 raised");
  assert.equal(device.press("Sell a cookie").text, "## Bake sale\n\n$22 raised");
});

test("ordinary replies keep every character and never gain an interface", () => {
  for (const plain of plainReplies) {
    assert.deepEqual(compile(plain), { text: plain });
    for (let end = 1; end < plain.length; end++)
      assert.ok(plain.startsWith(withoutEnds(compile(plain.slice(0, end), true).text)), plain.slice(0, end));
  }
  // A name that nothing declares holds back a stream only for so long.
  const letter = `Dear {name},\n\n${"we look forward to it. ".repeat(60)}`;
  assert.deepEqual(compile(letter.slice(0, 600), true), { text: "Dear" });
  assert.deepEqual(compile(letter, true), { text: letter });
  assert.deepEqual(compile("Ready <row/", true), { text: "Ready" });
});

test("indented Markdown code keeps tags, values and tables literal", () => {
  for (const indent of ["    ", "\t", "  \t"]) {
    const sample = ['<button type="submit">Save</button>', "{n}", "", "| a |", "| --- |", "| 7 |"]
      .map((line) => (line ? indent + line : ""))
      .join("\n");
    const plain = `Example:\n\n${sample}\n\nEnd`;
    assert.deepEqual(compile(plain), { text: plain });
    for (let end = 1; end <= plain.length; end++)
      assert.deepEqual(compile(plain.slice(0, end), true), { text: plain.slice(0, end) });
    assert.equal(
      read(using("const n = 3", `${sample}\n\n<stat label="Count" value={n} />`)),
      `${sample}\n\n- Count: 3`,
    );
    assert.equal(read(`${sample}\n\n{n}\n\n<script>\nconst n = 5\n</script>`), `${sample}\n\n5`);
  }
  // The continuation of a paragraph and the layout inside a tag are no code.
  assert.equal(read("Count\n    <stat value={2} />"), "Count\n\n- 2");
  assert.equal(read('<card title="Box">\n\n    <stat value={2} />\n</card>'), "**Box**\n\n- 2");
});

test("a Markdown table becomes columns of its own, and its cells protect code", () => {
  const { text, program } = compile(reply("table"));
  assert.equal(text, reply("table"));
  assert.ok(program);
  assert.deepEqual(new Device().open(program).find("table")[1], {
    kind: "table",
    head: ["型号", "续航", "价格"],
    rows: [
      ["**甲**", "30 小时", "¥1,299"],
      ["乙", "24 小时\n含盒 60", "¥899"],
    ],
    sides: ["start", "end", "end"],
  });
  const mixed = open(
    using(
      "const n = 4",
      "| `{n}` | Result |\n| --- | --- |\n| ``<br> `{n}` x`` | `{n}`<br>{n} |\n" +
        `| \`a|b\` | {n > 0 ? \`n=\${n}\` : ""} |\n| <table_name> | <select@example.org> |`,
    ),
  );
  assert.deepEqual(mixed.find("table")[1].rows, [
    ["``<br> `{n}` x``", "`{n}`\n4"],
    ["`a|b`", "n=4"],
    ["<table_name>", "<select@example.org>"],
  ]);
});

test("attributes allow whitespace on either side of the equals sign", () => {
  const written = (equals: string) =>
    using(
      "const price = 9, items = 4",
      `<stat label${equals}"Cost" value${equals}{price * items} unit${equals}$ />`,
    );
  for (const equals of ["=", " =", "= ", " = ", "\t=\n "])
    assert.equal(read(written(equals)), "- Cost: $36", equals);
});

test("a reply may use a name before the script that declares it", () => {
  assert.equal(
    read(reply("ahead")),
    "Together you spent **550.00**, shared by 4.\n\nAna gets 282.50.\n\nBen gets -7.50.\n\n" +
      "**Share of 4**\n\n- Each: $137.5\n\n**Paid**\n\n- Ana: 420\n- Ben: 130\n- People: 4\n\n" +
      "The figures follow the stepper.",
  );
  // The text before the figure shows at once, and the figure once its name has a value.
  const arriving = "It costs {price * 2}, so buy it.\n\n<script>\nconst price = 3";
  assert.deepEqual(compile(arriving, true), { text: "It costs" });
  assert.equal(read(`${arriving}\n</script>`), "It costs 6, so buy it.");
});

test("a streamed reply shows only finished parts, and what stands there stays", () => {
  const markup = /<\/?[a-z][^>\n]*>|\{[^}\n]*\}|=>|\bconst\b|useState/i;
  for (const [name, source] of Object.entries(interfaceReplies)) {
    const device = new Device();
    const code = new Code();
    const kinds = new Map<string, string>();
    let before = "";
    for (let end = 1; end <= source.length; end++) {
      const [version, isPartial] = [source.slice(0, end), end < source.length];
      const { text, program } = compile(version, isPartial, code);
      // What earlier versions have told changes nothing but the time.
      if (end % 40 === 0)
        assert.deepEqual({ text, program }, { program: undefined, ...compile(version, isPartial) });
      if (program) device.open(program);
      const shown = (program ? device.text : text).replaceAll("<br>", "");
      assert.doesNotMatch(shown, markup, `${name} at ${end}`);
      assert.ok(
        shown.startsWith(withoutEnds(before)),
        `${name} at ${end}: ${JSON.stringify(shown)} after ${JSON.stringify(before)}`,
      );
      before = shown;
      for (const [id, { kind }] of program ? device.nodes : []) {
        assert.equal(kind, kinds.get(id) ?? kind, `${name} at ${end}: ${id}`);
        kinds.set(id, kind);
      }
    }
    assert.deepEqual(device.failures, [], name);
  }
});

test("marks of Markdown have an end before it arrives, and show nothing without words", () => {
  const ends = {
    "Take **the 9:40": "Take **the 9:40**",
    "Take **the 9:40*": "Take **the 9:40**",
    "Take **": "Take ",
    "***Both* of": "***Both* of**",
    "**Take *it***, then": "**Take *it***, then",
    "价格是**30 元": "价格是**30 元**",
    "~~old": "~~old~~",
    "`a ||": "`a ||`",
    "See [the si": "See [the si]()",
    "See [the site]": "See [the site]()",
    // Nobody can follow half an address.
    "See [the site](https://example.com/a_b": "See [the site]()",
    "See [Mercury](https://example.com/Mercury_(pla": "See [Mercury]()",
    "**See [the *big* si": "**See [the *big* si]()**",
    "Two:\n\n1": "Two:\n\n",
    "- One\n- [": "- One\n",
    "```\nlet a = 1\n``": "```\nlet a = 1\n",
  };
  for (const [source, text] of Object.entries(ends))
    assert.deepEqual(compile(source, true), { text }, source);
  // Other characters keep their meaning.
  for (const source of [
    "3 * 4 = 12 and 2*3",
    "snake_case and list[0]",
    "3~5 days",
    "At https://example.com/_next for",
    "- **One\n- Two",
    "```\nlet a = **b\n\nlet c = [d",
  ])
    assert.deepEqual(compile(source, true), { text: source });
  const { program } = compile(using("const n = 3", "It costs **{n}"), true);
  assert.ok(program);
  assert.equal(new Device().open(program).text, "It costs **3**");
});

test("what a person changed stays while the rest of the reply arrives", () => {
  const source = reply("activity");
  const device = new Device();
  const early = compile(source.slice(0, source.indexOf("<svg")), true);
  assert.ok(early.program);
  device.open(early.program);
  assert.match(device.text, /^Behind at 38%/);
  device.act(device.find("stepper")[0], "change", 6);
  for (let end = source.indexOf("<svg"); end <= source.length; end++) {
    const { program } = compile(source.slice(0, end), end < source.length);
    assert.ok(program);
    device.open(program);
    assert.match(device.text, /^On track at 75%/);
  }
  const drawing = () => device.find("drawing")[1];
  for (const done of [0, 4, 8]) {
    device.act(device.find("stepper")[0], "change", done);
    assert.ok(device.text.startsWith(done >= 4 ? "On track" : "Behind"));
    assert.equal(drawing().label, `${done} of 8 complete`);
    assert.equal(drawing().shapes.filter(({ fill }) => fill === "green").length, done);
    assert.equal(drawing().shapes.length, done === 8 ? 11 : 10);
  }
  device.act(device.find("input")[0], "change", "Tidy up");
  device.press("Draft");
  assert.equal(device.patches[0]?.draft, "Tidy up On track at 100%");
});

test("tags may stay open, and damaged markup never leaves a tag in the text", () => {
  const damaged = using(
    "const [n, setN] = useState(2)",
    `<card title="甲">
<stat label="数" value={n} />
<stat label="坏" value={n +} />
<slider label="空" min={5} max={1} value={n} />
<unknown>
</row>
文字 {n} 与 {missing}，\\sqrt{n} 与 x^{n}。`,
  );
  assert.equal(
    read(damaged),
    "**甲**\n\n- 数: 2\n- 坏: —\n\n<unknown>\n\n文字 2 与 {missing}，\\sqrt{n} 与 x^{n}。",
  );
  assert.deepEqual(compile("好的 <stat label='数' value={1", true), { text: "好的" });
  assert.deepEqual(compile("好的\n\n<stat label='数' value={1").text, "好的");
  // The braces after a lone letter or a command belong to a formula.
  assert.equal(
    read(using('const i = 2, month = "May"', "$x_{i} = \\sum_{i} a_{i}$ is in report_{month}.csv.")),
    "$x_{i} = \\sum_{i} a_{i}$ is in report_May.csv.",
  );
  // A value that cannot be worked out is a gap in the answer, never a zero.
  assert.equal(
    read(
      using(
        "const price = 3\nconst pay = price.unknown()\nconst later = missing + 1",
        `共 {pay} 元，单价 {price}，折后 {price.unknown() * 2}，合计 {later}，{pay.a > 9 ? "太贵" : "不贵"}。

<stat label="合计" value={pay} />
<progress label="进度" value={pay} />
<chart title="走势" data={pay.unknown()} x="a" y="b" />
<table data={pay} columns={["a"]} />`,
      ),
    ),
    "共 — 元，单价 3，折后 —，合计 —，—。\n\n- 合计: —\n- 进度: —\n- 走势: —\n- —",
  );
});

test("a script that cannot be read costs only its own statements", () => {
  assert.equal(
    read(
      using(
        "const a = 1\nconst b = = 2\nconst c = a + 2\nfunction d( { return 3 }\nconst e = 5",
        "{a}, {b}, {c}, {d}, {e}",
      ),
    ),
    "1, —, 3, —, 5",
  );
  // What a failing statement was meant to set is missing too, whatever the reply asks about it.
  assert.equal(
    read(
      using(
        "const a = null.x\nlet b = 0\nfor (const n of [1, 2, null]) b += n.valueOf()\nconst c = b > 1\nconst d = [1, 2]\nconst e = d.map(x => x * 2)",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the template belongs to the program.
        '{a}, {b}, {c ? "yes" : "no"}, {b === 3 ? "yes" : "no"}, {!a && "no"}, {`${b} in all`}, {b || 0}, {e.join("+")}',
      ),
    ),
    "—, —, —, —, —, —, —, 2+4",
  );
  assert.equal(
    read(using("let f = null, g = []\n;(f || g).push(null.x)\nconst h = [1]", "{g.length}, {h.length}")),
    "—, 1",
  );
});

test("text keeps its Markdown shape inside a tag and around a script", () => {
  const { nodes } = open(
    using("const n = 2", '<card title="甲">\n    {n} 项：\n\n    - 一\n      - 一之一\n    - 二\n</card>'),
  );
  assert.deepEqual(
    [...nodes.values()].find(({ kind }) => kind === "text"),
    { kind: "text", text: "2 项：\n\n- 一\n  - 一之一\n- 二" },
  );
  const code = "```\na\n\n\n\nb\n```";
  const spread =
    "甲。\n\n<script>\nconst n = 1\nconst m = n + 1\n</script>\n\n<script>\nconst k = m + 1\n</script>\n\n乙 {k}。\n\n";
  assert.equal(read(spread + code), `甲。\n\n乙 3。\n\n${code}`);
});

test("a component that a script exports stands where the script does", () => {
  const device = open(reply("component"));
  assert.equal(device.text, "**Tea**\n\n- Left: 3 min\n\nThe timer runs by itself.");
  assert.ok((device.patches.at(-1)?.wait ?? 0) > 900);
  // A reply that shows the component itself does not show it twice.
  const shown = `${reply("component")}\n\n<Timer start={5} />`;
  assert.equal(read(shown), "The timer runs by itself.\n\n**Tea**\n\n- Left: 5 min");
});

test("half characters and the null character never reach a reader", () => {
  const source = using(
    'const a = "\\ud83d", b = 1 / 0, c = "\\ud83d\\ude42"',
    '{a}·{b}·{c}·{`\\ud83d`} <stat label="\ud83d" value={b} />',
  );
  const { program = "" } = compile(source);
  assert.doesNotMatch(program, /[\ud800-\udfff]/u);
  assert.equal(read(source), "\ufffd·—·🙂·\ufffd\n\n- \ufffd: —");
});

test("a hook may name the kind of its value, and everything else keeps its meaning", () => {
  const device = open(
    using(
      `const [n, setN] = useState<number>(0)
const [all, setAll] = React.useState<{ id: number; tags: Array<string> }[]>([{ id: 1, tags: ["a"] }])
const last = useRef<HTMLInputElement | null>(null)
const useless = 5, limit = 3
const text = "useState<number>(0)", isLess = useless < limit
const both = [useless<limit, limit>(1)]`,
      "{n}, {all.length}, {last.current === null ? 1 : 2}, {text}, {isLess ? 1 : 2}, {both.map(b => b ? 1 : 2)}\n\n<button onClick={() => { setN(n + 1); setAll([...all, all[0]]) }}>More</button>",
    ),
  );
  assert.equal(device.text, "0, 1, 1, useState<number>(0), 2, 2, 1");
  // The values keep their names, under which a client stores them.
  device.press("More");
  assert.equal(device.state.n, 1);
  assert.match(device.text, /^1, 2, /);
});

test("a handler may take the event of a page apart", () => {
  const device = open(
    using(
      `const [text, setText] = useState(""), [keys, setKeys] = useState("")
const read = ({ target: { value } }) => setText(value)
function press({ key, currentTarget }) { setKeys(key + " " + currentTarget.value) }
const own = ({ value }) => value * 2`,
      `<input label="Item" value={text} onChange={read} onKeyDown={press} />

{text}: {keys}, {own({ value: 4 })}, {[{ target: 3 }].map(({ target }) => target)}`,
    ),
  );
  const [id] = device.find("input");
  device.act(id, "change", "Milk");
  device.act(id, "submit");
  assert.match(device.text, /Milk: Enter Milk, 8, 3$/);
  assert.deepEqual(device.failures, []);
});
