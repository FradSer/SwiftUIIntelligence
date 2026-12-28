import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../compiler/compile.ts";
import type { Body } from "../runtime/nodes.ts";
import { Device } from "./device.ts";

// Models write a reply the way they write a page or a component for one. It has to look and work like that here too.

function open(content: string, declarations = "const go = () => send('Go')") {
  const { program } = compile(`<script>\n${declarations}\n</script>\n\n${content}`);
  assert.ok(program, content);
  const device = new Device().open(program);
  assert.deepEqual(device.failures, [], content);
  return device;
}

/** The parts of an answer in one line, as in `row(text:Milk button:Buy)`. */
const outline = (device: Device, body: Body = device.root): string =>
  body
    .flatMap((id) => {
      const node = device.nodes.get(id) ?? assert.fail(id);
      const name =
        "label" in node && node.label
          ? node.label
          : "title" in node
            ? node.title
            : node.kind === "text"
              ? node.text
              : node.kind === "words"
                ? node.spans.map(({ text }) => text).join("")
                : "";
      const inside = "body" in node ? `(${outline(device, node.body)})` : "";
      return `${node.kind}${name && `:${name}`}${inside}`;
    })
    .join(" ");

const looks = (cases: [content: string, parts: string][]) => {
  for (const [content, parts] of cases) assert.equal(outline(open(content)), parts, content);
};

test("buttons share the line of the words before them", () => {
  const [buy, skip] = ["<button onClick={go}>Buy</button>", "<button onClick={go}>Skip</button>"];
  looks([
    [`Milk ${buy} or ${skip}`, "row(text:Milk button:Buy text:or button:Skip)"],
    [`<div>Milk ${buy}</div>`, "row(text:Milk button:Buy)"],
    [`${buy}\n${skip}`, "row(button:Buy button:Skip)"],
    // An entry of a list has them at its far end.
    [`<ul><li>Milk ${buy}</li></ul>`, "list(row(text:Milk spacer button:Buy))"],
    [`<ul><li><input type="checkbox" /> Milk ${buy}</li></ul>`, "list(row(toggle:Milk spacer button:Buy))"],
    // A line ends where the text breaks and where a paragraph or another component stands.
    [`One\nMilk ${buy} now\nTwo`, "text:One row(text:Milk button:Buy text:now) text:Two"],
    [`{go && "Milk"}\n\n${buy}`, "text:Milk button:Buy"],
    [`<div>\n  {go && "Milk"}\n  ${buy}\n</div>`, "row(text:Milk button:Buy)"],
    [`<p>Milk</p>${buy}`, "text:Milk button:Buy"],
    [`<stat label="Milk" value={2} />${buy}`, "stat:Milk button:Buy"],
    // A field shares its line with its button unless it is one of several parts.
    [`<div><input placeholder="Item" />${buy}</div>`, "row(input button:Buy)"],
    [`<h3>Shop</h3><input placeholder="Item" />${buy}`, "text:### Shop row(input button:Buy)"],
    [`<slider label="Size" value={2} /><input label="Item" />${buy}`, "slider:Size input:Item button:Buy"],
    // What a program arranges itself stays as it is.
    [`<row><text>Milk</text>${buy}</row>`, "row(text:Milk button:Buy)"],
    [`<column><text>Milk</text>${buy}</column>`, "box(text:Milk button:Buy)"],
    [`<grid><text>Milk</text>${buy}</grid>`, "grid(text:Milk button:Buy)"],
  ]);
});

test("the words beside a control are its name", () => {
  const field = "<input placeholder='…' />";
  looks([
    [`<label>Name: ${field}</label>`, "input:Name"],
    [`<div><label htmlFor="name">Name</label>${field}</div>`, "input:Name"],
    ['<label>Size <select><option value="s">Small</option></select></label>', "picker:Size"],
    ["<row><text>Volume</text><slider value={2} /></row>", "row(slider:Volume)"],
    // Those of a box to tick come after it.
    ['<input type="checkbox" /> Milk\n<input type="checkbox" /> Bread', "toggle:Milk toggle:Bread"],
    ['Milk <input type="checkbox" />', "toggle:Milk"],
    // A paragraph explains something, a sign has a meaning of its own, and a control can have a name already.
    [`<p>Say who you are.</p>${field}`, "text:Say who you are. input"],
    [`<div><icon name="star" />${field}</div>`, "box(icon input)"],
    ['Volume <slider label="Level" value={2} />', "text:Volume slider:Level"],
    // Only one of the neighbors in a row, and none that a program puts elsewhere.
    ["<row><text>Sound</text><text>Volume</text><slider value={2} /></row>", "row(text:Sound slider:Volume)"],
    ["<column><text>Volume</text><slider value={2} /></column>", "box(text:Volume slider)"],
    ["<grid><text>Volume</text><slider value={2} /></grid>", "grid(text:Volume slider)"],
  ]);
  const story = "All of this explains the field. ".repeat(12);
  assert.equal(outline(open(`<div>${story}${field}</div>`)), `box(text:${story.trim()} input)`);
});

test("a value in the words beside a control shows once", () => {
  const speed = open(
    `<label>Speed: {speed} km/h <input type="range" max="99" value={speed} onChange={e => setSpeed(Number(e.target.value))} /></label>
<slider label={\`Angle: \${angle}°\`} max={90} value={angle} onChange={setAngle} />
<slider label="Size {size}" value={size} onChange={setSize} />
<slider label="Level 2" value={level} onChange={setLevel} />`,
    "const [speed, setSpeed] = useState(40), [angle, setAngle] = useState(45)\nconst [size, setSize] = useState(3), [level, setLevel] = useState(2)",
  );
  const shown = () =>
    speed.root
      .map((id) => speed.nodes.get(id))
      .map((node) => node?.kind === "slider" && [node.label, node.text]);
  assert.deepEqual(shown(), [
    ["Speed: 40 km/h", ""],
    ["Angle: 45°", ""],
    ["Size 3", ""],
    ["Level 2", "2"],
  ]);
  for (const [id, node] of speed.nodes) if (node.kind === "slider") speed.act(id, "change", 7);
  assert.equal(speed.text, "- Speed: 7 km/h\n- Angle: 7°\n- Size 7\n- Level 2: 7");
});

test("a form sends what its fields hold, once those that it requires have a value", () => {
  const form = open(
    "<Booking />",
    `function Booking() {
  const [form, setForm] = useState({ name: "", guests: 2, seat: "window", news: false })
  const change = (e) => {
    const { name, value, type, checked } = e.target
    setForm({ ...form, [name]: type === "checkbox" ? checked : value })
  }
  const book = (e) => { e.preventDefault(); send(Object.values(form).join(", ")) }
  return <form onSubmit={book}>
    <label>Name <input name="name" value={form.name} onChange={change} required /></label>
    <label>Guests <input name="guests" type="number" value={form.guests} onChange={change} /></label>
    {["window", "bar"].map(seat => <label key={seat}>
      <input type="radio" name="seat" value={seat} checked={form.seat === seat} onChange={change} /> {seat}
    </label>)}
    <label><input type="checkbox" name="news" checked={form.news} onChange={change} /> News</label>
    <button type="button" onClick={() => setForm({ ...form, guests: 4 })}>Four</button>
    <button>Book</button>
  </form>
}`,
  );
  assert.equal(
    outline(form),
    "box(input:Name input:Guests toggle:window toggle:bar toggle:News row(button:Four button:Book))",
  );
  // Neither the button nor the return key sends a form with a gap.
  assert.equal(form.find("button", "Book")[1].isDisabled, true);
  assert.equal(form.act(form.find("input", "Name")[0], "submit").patches[0]?.draft, undefined);
  form.act(form.find("input", "Name")[0], "change", "Ada");
  form.act(form.find("toggle", "bar")[0], "change", true);
  form.act(form.find("toggle", "News")[0], "change", true);
  assert.equal(form.press("Four").patches[0]?.draft, undefined);
  assert.equal(form.text, "- Name: Ada\n- Guests: 4\n- [ ] window\n- [x] bar\n- [x] News");
  assert.equal(form.press("Book").patches[0]?.draft, "Ada, 4, bar, true");
  assert.equal(form.act(form.find("input", "Guests")[0], "submit").patches[0]?.draft, "Ada, 4, bar, true");
});

test("a handler gets the event of a page, and a reference leads to its part", () => {
  const device = open(
    `<input id="item" ref={item} value={text} onChange={({ target }) => setText(target.value)}
  onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) add() }} aria-label="Item" />
<input ref={other} defaultValue="Rope" aria-label="Other" />
<button onClick={(e) => { e.stopPropagation(); setItems([...items, e.currentTarget.value, other.current.value]); other.current.value = ""; other.current.focus() }} value="Tent">Both</button>

{items.join(", ")}`,
    `const [text, setText] = useState(""), [items, setItems] = useState([])
const item = useRef(null), other = useRef(null)
const add = () => { setItems([...items, item.current.value]); setText(""); item.current?.focus() }`,
  );
  device.act(device.find("input", "Item")[0], "change", "Lamp");
  device.act(device.find("input", "Item")[0], "submit");
  assert.equal(device.find("input", "Item")[1].text, "");
  device.press("Both");
  assert.match(device.text, /Lamp, Tent, Rope$/);
  assert.equal(device.find("input", "Other")[1].text, "");
  assert.deepEqual(device.failures, []);
});

test("a box follows the styles of a page", () => {
  looks([
    ['<div style={{ display: "flex" }}><p>A</p><p>B</p></div>', "row(text:A text:B)"],
    [
      '<div style={{ display: "flex", flexDirection: "column" }}><span>A</span><span>B</span></div>',
      "box(text:A text:B)",
    ],
    [
      '<div style="display: grid; grid-template-columns: 1fr 1fr"><p>A</p><p>B</p></div>',
      "grid(text:A text:B)",
    ],
    ['<div style={{ display: "none" }}>A</div><p>B</p>', "text:B"],
    [
      '<div style={{ display: "flex" }}><span style={{ flex: 1 }}>A</span><p>B</p></div>',
      "row(box(text:A) text:B)",
    ],
  ]);
  // The keys of a board keep their place while they are empty, and what they are for is there to hear.
  const board = open(
    `<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 64px)", gap: 8 }}>
  {cells.map((cell, i) => <button key={i} aria-label={"Field " + (i + 1)} style={{ width: 64, height: 64 }}
    onClick={() => setCells(cells.map((old, at) => at === i ? "X" : old))}>{cell}</button>)}
</div>`,
    'const [cells, setCells] = useState(["", null, "O"])',
  );
  const keys = () =>
    [...board.nodes.values()]
      .filter((node) => node.kind === "button")
      .map(({ label, about }) => [label, about]);
  assert.deepEqual(keys(), [
    ["", "Field 1"],
    ["", "Field 2"],
    ["O", undefined],
  ]);
  assert.deepEqual(board.nodes.get(board.root[0] ?? ""), {
    kind: "grid",
    body: ["0.0.:0", "0.0.:1", "0.0.:2"],
    columns: 3,
    width: 216,
  });
  board.act(board.find("button")[0], "click");
  assert.deepEqual(keys()[0], ["X", undefined]);
  // The inner part of a bar is as high as the track around it.
  const bar = open(
    '<div style={{ background: "#eee", height: 8 }}><div style={{ background: "green", width: "40%", height: "100%" }} /></div>',
  );
  assert.deepEqual(bar.nodes.get("0"), { kind: "box", body: ["0.0"], fill: "surface", height: 8 });
  assert.deepEqual(bar.nodes.get("0.0"), { kind: "box", body: [], fill: "green", width: 0.4, height: 8 });
  const print = open('<div style={{ color: "#666", fontSize: 12, textAlign: "center" }}>Fine print</div>');
  assert.deepEqual(print.find("words")[1], {
    kind: "words",
    spans: [{ color: "secondary", text: "Fine print" }],
    size: "small",
    align: "center",
  });
});

test("a table with something to use in its cells is a list of its rows", () => {
  const packing = open(
    `<table>
  <thead><tr><th>Item</th><th>Count</th><th>Packed</th><th></th></tr></thead>
  <tbody>{rows.map((row, at) => <tr key={row.name}>
    <td>{row.name}</td>
    <td>{row.count}</td>
    <td><input type="checkbox" checked={row.packed} onChange={e => change(at, { packed: e.target.checked })} /></td>
    <td><button onClick={() => change(at, { count: row.count + 1 })}>More</button></td>
  </tr>)}</tbody>
</table>`,
    `const [rows, setRows] = useState([{ name: "Tent", count: 1, packed: false }, { name: "Rope", count: 2, packed: true }])
const change = (at, next) => setRows(rows.map((row, i) => i === at ? { ...row, ...next } : row))`,
  );
  assert.equal(
    outline(packing),
    "list(row(text:Tent words:Count 1 toggle:Packed button:More) row(text:Rope words:Count 2 toggle:Packed button:More))",
  );
  packing.press("More").act(packing.find("toggle")[0], "change", true);
  assert.equal(packing.text, "- Tent · Count 2 · [x] Packed\n- Rope · Count 2 · [x] Packed");
  // Words alone stay a table.
  const words =
    '<table><tr><th>Item</th></tr><tr><td>Tent <a href="https://example.com">…</a></td></tr></table>';
  assert.equal(outline(open(words)), "table");
});

test("the names of component libraries mean the parts that they stand for", () => {
  looks([
    [
      "<Card><CardHeader><CardTitle>Plan</CardTitle></CardHeader><CardContent><p>Text</p></CardContent></Card>",
      "card(text:### Plan text:Text)",
    ],
    [
      `<Select value="b"><SelectTrigger><SelectValue placeholder="Size" /></SelectTrigger><SelectContent>
<SelectItem value="a">Small</SelectItem><SelectItem value="b">Big</SelectItem></SelectContent></Select>`,
      "picker",
    ],
    [
      `<Accordion><AccordionItem value="a"><AccordionTrigger>More</AccordionTrigger>
<AccordionContent>Text</AccordionContent></AccordionItem></Accordion>`,
      "details:More(text:Text)",
    ],
    ["<Button onClick={go}><Trash2 className='h-4' /> Delete</Button>", "button:Delete"],
  ]);
  // Their pictures are icons, and a button may have nothing else.
  for (const [content, icon] of [
    ["<button onClick={go}><TrashIcon /></button>", "trash"],
    ["<button onClick={go}><FaTrash /> Delete</button>", "trash"],
    ['<button onClick={go} aria-label="Next"><ChevronRight size={16} /></button>', "chevron.right"],
  ] as const)
    assert.equal(open(content).find("button")[1].icon, icon, content);
});
