import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../compiler/compile.ts";
import { Device } from "./device.ts";

test("a state that changed a memo in place keeps the change when the reply opens again", () => {
  for (const [start, edit, result] of [
    ["[{ n: 0 }]", "items[0].n++", "items[0].n"],
    ['new Map([["a", new Set()]])', 'items.get("a").add(1)', 'items.get("a").size'],
    ["new Date(0)", "items.setTime(1)", "items.getTime()"],
  ]) {
    const { program } = compile(`<script>
const rows = useMemo(() => ${start}, [])
const [items, setItems] = useState(rows), [other] = useState(rows)
</script>

{${result}} {String(items === other)}

<button onClick={() => { ${edit}; setItems(items) }}>Change</button>`);
    assert.ok(program);
    const device = new Device().open(program).press("Change");
    assert.equal(device.text, "1 true", start);
    assert.equal(new Device().open(program, device.saved).text, device.text, start);
  }
});

test("a moved memo item keeps its original identity and a changed one keeps its new contents", () => {
  const { program } = compile(`<script>
const rows = useMemo(() => [{ name: "A" }, { name: "B" }], [])
const [items, setItems] = useState(rows)
</script>

{items.map(item => item.name).join()} {String(rows.includes(items[0]))}

<button onClick={() => { items.reverse(); items[1].name = "C"; setItems(items) }}>Swap</button>`);
  assert.ok(program);
  const device = new Device().open(program).press("Swap");
  assert.equal(device.text, "B,C true");
  assert.equal(new Device().open(program, device.saved).text, device.text);
});

test("remembering a memo does not read its getters", () => {
  const { program } = compile(`<script>
let reads = 0
const rows = useMemo(() => [{ get count() { return ++reads } }], [])
</script>

{reads}`);
  assert.ok(program);
  const device = new Device().open(program);
  assert.equal(device.text, "0");
  assert.deepEqual(device.failures, []);
});
