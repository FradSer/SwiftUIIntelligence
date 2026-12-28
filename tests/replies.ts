export const counters = (keys: (string | number)[]) => `<script>
const keys = ${JSON.stringify(keys)}
const [order, setOrder] = useState([0, 1])
function Counter({i}) {
  const [n, setN] = useState(0)
  return <row><text>{i}: {n}</text><button onClick={() => setN(n + 1)}>Add {i}</button></row>
}
</script>

{order.map(i => <Counter key={keys[i]} i={i} />)}
<button onClick={() => setOrder([1, 0])}>Reverse</button>`;

// Replies as a model writes them. The tests compile them, and cases.ts hands their programs to Swift.
export const interfaceReplies: Record<string, string> = {
  // Swift considers these two strings equal. JavaScript uses them as distinct keys.
  keyed: counters(["é", "e\u0301"]),
  bakeSale: `## Bake sale

<script>
const [n, setN] = useState(10)
</script>

$\{n * 2} raised

<button onClick={() => setN(n + 1)}>Sell a cookie</button>`,
  activity: `<script>
const [done, setDone] = useState(3)
const [task, setTask] = useState("")
const total = 8
const share = done / total
const verdict = done * 2 >= total ? "On track" : "Behind"
</script>

{verdict} at {percent(share)}.

<stepper label="Done" min={0} max={total} value={done} onChange={setDone} />
<svg viewBox="0 0 100 30" aria-label="{done} of {total} complete">
  <rect width={share * 100} height="12" fill="accent" />
  {range(0, total).map(i => <circle key={i} cx={i * 12 + 6} cy="20" r="3" fill={i < done ? "green" : "secondary"} />)}
  {done === total && <path d="M 0 0 L 100 0" stroke="primary" />}
  <text x="1" y="10">{percent(share)}</text>
</svg>
<details title="Notes">
  <input label="Task" placeholder="Optional title" value={task} onChange={setTask} />
</details>
<button onClick={() => send(\`\${task} \${verdict} at \${percent(share)}\`)}>Draft</button>`,
  checklist: `<script>
const [items, setItems] = useState([
  { name: "护照", done: false },
  { name: "充电器", done: true },
  { name: "雨伞", done: false },
])
const left = items.filter(i => !i.done).length
</script>

还差 {left} 件。

{items.map((t, i) => (
  <checkbox key={t.name} checked={t.done} onChange={done => setItems(items.map((x, j) => (j === i ? { ...x, done } : x)))}>
    {t.name}
  </checkbox>
))}

<progress label="已收拾" value={items.length - left} max={items.length} unit="件" />
<button onClick={() => setItems(items.map(t => ({ ...t, done: true })))}>全部收好</button>
<button onClick={() => send(\`把还缺的 \${left} 件列成购物清单\`)}>列购物清单</button>`,
  choice: `<script>
const [budget, setBudget] = useState(9000)
const [need, setNeed] = useState("便携")
const rows = [
  { 型号: "A14", 价格: 7999, 便携: 5, 性能: 3 },
  { 型号: "P16", 价格: 9499, 便携: 2, 性能: 5 },
  { 型号: "Air 13", 价格: 8999, 便携: 5, 性能: 4 },
]
const ok = rows.filter(r => r.价格 <= budget).sort((a, b) => b[need] - a[need])
</script>

<picker label="更看重" options={["便携", "性能"]} value={need} onChange={setNeed} />
<stepper label="预算" min={5000} max={15000} step={500} unit="元" value={budget} onChange={setBudget} />

{ok.length ? \`推荐 **\${ok[0].型号}**。\` : "这个预算内没有合适的型号。"}

{ok.map((r, i) => <card key={r.型号} title={\`\${i + 1}. \${r.型号}\`}>价格 {num(r.价格)} 元</card>)}`,
  loan: `<script>
const [amount, setAmount] = useState(200)
const [rate, setRate] = useState(3.6)
const years = 20
const n = years * 12
const m = rate / 1200
const pay = (amount * 10000 * m * (1 + m) ** n) / ((1 + m) ** n - 1)
const rest = Array.from({ length: years }, (_, y) => ({
  年: y + 1,
  本金: (amount * 10000 * ((1 + m) ** n - (1 + m) ** ((y + 1) * 12))) / ((1 + m) ** n - 1),
}))
</script>

每月大约还 **¥{num(pay, 0)}**，拖动滑块可以试不同方案。

<slider label="贷款金额" min={50} max={500} step={10} unit="万元" value={amount} onChange={setAmount} />
<slider label="年利率" min={2} max={6} step={0.05} unit="%" value={rate} onChange={setRate} />

<row>
  <stat label="月供" value={pay} unit="元" />
  <stat label="总利息" value={pay * n - amount * 10000} unit="元" note="等额本息" />
</row>

<chart type="line" title="剩余本金" unit="元" data={rest} x="年" y="本金" />`,
  figures: `<chart type="pie" title="每月开支" data={[{ name: "房租", v: 4500 }, { name: "餐饮", v: 2200 }]} unit="元" />

<chart data={[{ q: "Q1", 收入: 12, 支出: 9 }, { q: "Q2", 收入: 15, 支出: 11 }, { q: "Q3", 收入: 9 }]} x="q" y={["收入", "支出"]} unit="万" />

<table data={[{ 年份: 2025, 销量: 120000.5, 单价: 20 / 3 }, { 年份: 2026, 销量: null, 单价: 6.875 }]} />

<stat label="剂量" value={0.0032} unit="g" />`,
  readings: `<script>
const [n, setN] = useState(1.23451)
const [p, setP] = useState(1)
</script>

<stepper label="Rate" min={1} max={2} step={0.00001} value={n} onChange={setN} />
<table data={[[n, -0.0000123, 0.1 + 0.2]]} columns={["Rate", "Delta", "Total"]} />
<progress label="Done" unit="%" value={p} />
<progress label="Ratio" value={0.25} />
<progress label="Explicit" unit="%" value={p} max={4} />
<button onClick={() => setP(p + 1)}>More</button>`,
  results: `<script>
const [price, setPrice] = useState(19.99)
const plans = [{ name: "A", cost: 799, gb: 128 }, { name: "B", cost: 1000, gb: 128 }]
</script>

<stepper label="Price" max={100} step={0.01} unit="$" value={price} onChange={setPrice} />
<table data={plans.map(p => ({ ...p, each: p.cost / p.gb, rate: 6.5 + p.gb / 1024, lb: p.gb * 2.20462 }))} columns={["name", "each", "rate", "lb"]} />
<button onClick={() => setPrice(price * 1.0825)}>Add tax</button>
<table data={[[price, price * 3, round(price / 7, 5)]]} columns={["One", "Three", "Share"]} />`,
  named: `<script>
const [plan, setPlan] = useState(null)
const [by, setBy] = useState("seats")
const [size, setSize] = useState(null)
const plans = [{ name: "Basic", price: 10, seats: 2 }, { name: "Team", price: 40, seats: 9 }]
</script>

<picker label="Plan" options={plans} value={plan} onChange={setPlan} />
<picker label="Sort" options={[{ label: "Price", value: "price" }, { key: "seats", title: "Seats" }]} value={by} onChange={setBy} />
<picker label="Size" options={[{ label: "Choose…", value: null }, "S", "M"]} value={size} onChange={setSize} />
<chart data={plans} x={{ key: "name" }} y={["seats", { key: "price", label: "Monthly price" }]} />
<table data={sortBy(plans, by, true)} columns={["name", { key: by, label: "Sorted by" }]} />
<table data={plans.map(p => [p.name, p.price])} columns={["Plan", { label: "Price" }]} />`,
  ahead: `Together you spent **{num(total, 2)}**{people > 2 && \`, shared by \${people}\`}.

{rows.map(r => <text key={r.name}>{r.name} gets {num(r.paid - share, 2)}.</text>)}

<card title="Share of {people}">
  <stat label="Each" value={share} unit="$" />
</card>
<chart data={rows} title="Paid" />
<stepper label="People" min={1} max={9} value={people} onChange={setPeople} />

<script>
const [people, setPeople] = useState(4)
const rows = [{ name: "Ana", paid: 420 }, { name: "Ben", paid: 130 }]
const total = sum(rows, r => r.paid)
const share = total / people
</script>

The figures follow the stepper.`,
  component: `<script>
export default function Timer({ start = 3 }) {
  const [left, setLeft] = useState(start)
  useEffect(() => {
    if (!left) return
    const id = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(id)
  }, [left])
  return (
    <card title="Tea">
      <stat label="Left" value={left} unit="min" />
      {left === 0 ? <text>Ready!</text> : <button onClick={() => setLeft(start)}>Again</button>}
    </card>
  )
}
</script>

The timer runs by itself.`,
  shopping: `Tick off what you have.

<script>
function ShoppingList() {
  const [items, setItems] = useState([
    { id: 1, text: "Milk", done: false },
    { id: 2, text: "Bread", done: true },
  ]);
  const [text, setText] = useState("");
  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setItems([...items, { id: items.length + 1, text, done: false }]);
    setText("");
  };
  return (
    <div>
      <h3>Shopping</h3>
      <form onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an item" />
        <button type="submit">Add</button>
      </form>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <input type="checkbox" checked={item.done} onChange={(e) => setItems(items.map((i) => (i === item ? { ...i, done: e.target.checked } : i)))} />
            <span>{item.text}</span>
            <button onClick={() => setItems(items.filter((i) => i !== item))}>Delete</button>
          </li>
        ))}
      </ul>
      <p>{items.filter((item) => !item.done).length} left</p>
    </div>
  );
}
</script>

<ShoppingList />`,
  booking: `<script>
const [form, setForm] = useState({ name: "", guests: 2, seat: "window", news: false })
const change = ({ target: { name, value, type, checked } }) =>
  setForm({ ...form, [name]: type === "checkbox" ? checked : value })
</script>

A table for {form.guests}{form.name && \` under \${form.name}\`}, by the {form.seat}.

<form onSubmit={() => send(\`Book for \${form.guests}: \${form.name}\`)}>
  <label>Name <input name="name" value={form.name} onChange={change} required /></label>
  <label>Guests <input name="guests" type="number" value={form.guests} onChange={change} /></label>
  <fieldset>
    <legend>Seat</legend>
    <label><input type="radio" name="seat" value="window" checked={form.seat === "window"} onChange={change} /> window</label>
    <label><input type="radio" name="seat" value="bar" checked={form.seat === "bar"} onChange={change} /> bar</label>
  </fieldset>
  <label><input type="checkbox" name="news" checked={form.news} onChange={change} /> Send me news</label>
  <button type="submit">Book</button>
</form>`,
  packing: `<script>
const [rows, setRows] = useState([
  { name: "Tent", count: 1, packed: false },
  { name: "Rope", count: 2, packed: true },
])
const update = (index, change) => setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
</script>

<table>
  <thead><tr><th>Item</th><th>Count</th><th>Packed</th></tr></thead>
  <tbody>
    {rows.map((row, i) => (
      <tr key={row.name}>
        <td>{row.name}</td>
        <td><button onClick={() => update(i, { count: row.count - 1 })}>-</button> {row.count} <button onClick={() => update(i, { count: row.count + 1 })}>+</button></td>
        <td><input type="checkbox" checked={row.packed} onChange={(e) => update(i, { packed: e.target.checked })} /></td>
      </tr>
    ))}
  </tbody>
</table>`,
  board: `<script>
const [cells, setCells] = useState(Array(9).fill(null))
const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const winner = lines.map(([a, b, c]) => (cells[a] === cells[b] && cells[a] === cells[c] ? cells[a] : null)).find(Boolean)
const next = cells.filter(Boolean).length % 2 ? "O" : "X"
</script>

<p>{winner ? \`\${winner} wins!\` : \`Next: \${next}\`}</p>
<div style={{ display: "grid", gridTemplateColumns: "repeat(3, 64px)", gap: 8 }}>
  {cells.map((cell, i) => (
    <button key={i} disabled={!!cell || !!winner} style={{ width: 64, height: 64 }}
      onClick={() => setCells(cells.map((old, at) => (at === i ? next : old)))}>{cell}</button>
  ))}
</div>
<button onClick={() => setCells(Array(9).fill(null))}>New game</button>`,
  pictures: `Three ways to see the coast.

<gallery>
  <image query="harbor at dawn" caption="Morning" />
  <image query="harbor at noon" caption="Noon" />
  <image query="harbor at night" caption="Night" />
</gallery>

<map label="Where to stand">
  <pin lat={60.39} lng={5.32} title="Pier" note="Best before 9" />
  <pin lat={60.40} lng={5.31} title="Tower" />
</map>`,
  table: `三款耳机的差别：

| 型号 | 续航 | 价格 |
| :--- | ---: | ---: |
| **甲** | 30 小时 | ¥1,299 |
| 乙 | 24 小时<br>含盒 60 | ¥899 |

如果常出差，选**甲**。`,
};

/** Replies that only look like an interface. They keep every character. */
export const plainReplies = [
  "明天 9 点有晨会。",
  '如果 a < b 而且 c > d，结果是 {"ok": true}，占位符 {name} 不变。',
  "用法：\n\n```jsx\nconst [n, setN] = useState(1)\nreturn <slider value={n} onChange={setN} />\n```\n\n行内 `<button onClick={x}>` 也一样。",
  "List<String> 和 Map<K, V> 都行，`a || b` 也行。",
  '网页里 <div class="x">内容</div> 是一块，<br> 换行。',
  "用 <button> 元素，或者 <progress> 和 <table> 元素。",
  "It's {fine} and don't {worry}, 3 < 4",
  "a | b\n---\nc",
  "模板写 {#if user}你好{:else}请登录{/if}，列表写 {#each items as item}{item}{/each}。",
  "{{#each rows}}{{name}}{{/each}} and {{#if ok}}yes{{else}}no{{/if}}",
  "In JSX you write <Button onClick={save}>Save</Button> for a button, and <div>{count}</div> shows a value.",
  "Contact <progress@example.org> or <select+help@example.org>.",
  "SELECT * FROM <table_name> WHERE id = 42",
  "A vector<state_t>, a <row:header> and a <card-box>.",
  "Read from <table.txt",
  "a <row of seats\n\nb",
  "R² = 0.9 {see note}, f(x) = {x if x>0 else 0}, and \\frac{a}{b} with x_{i} and 2^{10}",
  "The set {x | x > 0} is not {1, 2, 3}. Set x = {a: 1}; then y = {b: 2}.",
  'Put your code between <script> and </script>, or load it with <script src="app.js"></script>.',
  'printf("%d\\n", x); }',
];
