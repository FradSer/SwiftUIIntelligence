// Cross-domain generalization fixtures (EN + ZH) covering interactive UI replies,
// TypeScript-heavy LLM output, streaming lookahead, new chart/table/SVG features,
// and plain-text negative cases where models must NOT emit unnecessary UI.

export interface EvalCase {
  id: string;
  domain: string;
  language: "en" | "zh";
  prompt: string;
  reply: string;
  /** Optional expected QuickJS `isInterface` result. */
  expectInterface?: boolean;
  /** Optional substrings expected in compiled/rendered plain text. */
  expectText?: string[];
  /** Optional substrings forbidden in rendered plain text (e.g. raw JSX/script/URLs). */
  forbidText?: string[];
}

export const generalizationCases: EvalCase[] = [
  {
    id: "mortgage-zh",
    domain: "finance",
    language: "zh",
    prompt: "帮我算一下 200 万房贷在不同利率和年限下的月供和总利息，并标注 10,000 元月供预算线。",
    expectInterface: true,
    expectText: ["月供", "预算线"],
    forbidText: ["<script", "<chart", "<ReferenceLine"],
    reply: `当前月供约为 **¥{num(monthly, 0)}**，总利息 **¥{num(totalInterest / 10000, 1)} 万**。

<script>
const [principalWan, setPrincipalWan] = useState(200);
const [rate, setRate] = useState(3.2);
const [years, setYears] = useState(30);
const [budget, setBudget] = useState(10000);
const principal = principalWan * 10000;
const monthlyRate = rate / 100 / 12;
const months = years * 12;
const factor = (1 + monthlyRate) ** months;
const monthly = monthlyRate === 0 ? principal / months : (principal * monthlyRate * factor) / (factor - 1);
const totalInterest = monthly * months - principal;
const status = monthly <= budget ? "预算内" : "超出预算";
const yearly = range(0, 6).map((step) => {
  const y = step === 0 ? 1 : step * Math.round(years / 5);
  const n = Math.min(years, y) * 12;
  const remaining = monthlyRate === 0
    ? principal * (1 - n / months)
    : (principal * (factor - (1 + monthlyRate) ** n)) / (factor - 1);
  return { year: \`第\${Math.min(years, y)}年\`, principalPaid: round((principal - remaining) / 10000, 1), interestPaid: round((monthly * n - (principal - remaining)) / 10000, 1) };
});
const rateSeries = [2.6, 3.0, 3.2, 3.5, 4.0].map((r) => {
  const mr = r / 100 / 12;
  const f = (1 + mr) ** months;
  return { rate: \`\${r}%\`, payment: round((principal * mr * f) / (f - 1), 0) };
});
</script>

<row>
  <stat label="预估月供" value={monthly} unit="¥" note={status} color={monthly <= budget ? "green" : "orange"} />
  <stat label="总利息" value={totalInterest / 10000} unit="万" />
</row>

<slider label="贷款本金 (万)" min={50} max={600} step={10} value={principalWan} onChange={setPrincipalWan} />
<slider label="年利率 (%)" min={2.0} max={5.5} step={0.1} value={rate} onChange={setRate} />
<picker label="贷款年限" options={[10, 15, 20, 25, 30].map(y => ({ label: \`\${y}年\`, value: y }))} value={years} onChange={setYears} />

<chart type="bar" title="不同利率下的月供" data={rateSeries} x="rate" y="payment" unit="¥">
  <ReferenceLine y={budget} label="预算线" stroke="red" />
</chart>

<chart type="area" stacked title="本金与利息累计 (万元)" data={yearly} x="year" y={["principalPaid", "interestPaid"]} />

<button onClick={() => send(\`贷款 \${principalWan} 万、利率 \${rate}%、\${years} 年，月供 ¥\${num(monthly, 0)}（\${status}）。\`)}>使用该方案继续测算</button>`,
  },
  {
    id: "comparison-rich-table-zh",
    domain: "comparison",
    language: "zh",
    prompt: "对比 4 款笔记本电脑的重量、续航、性能和状态，让我能排序和筛选。",
    expectInterface: true,
    expectText: ["Air M4", "推荐"],
    forbidText: ["<badge", "<progress", "<td>"],
    reply: `<script>
const laptops = [
  { name: "Air M4", weight: 1.24, battery: 18, score: 88, status: "推荐", tone: "green", icon: "checkmark.seal" },
  { name: "Pro 14", weight: 1.55, battery: 22, score: 96, status: "高性能", tone: "blue", icon: "bolt.fill" },
  { name: "Ultra X1", weight: 1.12, battery: 15, score: 82, status: "轻薄", tone: "purple", icon: "feather" },
  { name: "Creator 16", weight: 2.1, battery: 10, score: 92, status: "偏重", tone: "orange", icon: "exclamationmark.triangle" },
];
</script>

按你的需求可点击表头排序或输入关键词筛选：

<table sortable searchable>
  <thead>
    <tr><th>机型</th><th>重量 (kg)</th><th>续航 (h)</th><th>评分</th><th>状态</th><th>亮点</th></tr>
  </thead>
  <tbody>
    {laptops.map((item) => (
      <tr key={item.name}>
        <td>{item.name}</td>
        <td>{item.weight}</td>
        <td>{item.battery}</td>
        <td><progress value={item.score} max={100} color={item.tone} /></td>
        <td><badge color={item.tone}>{item.status}</badge></td>
        <td><icon name={item.icon} color={item.tone} label={item.status} /></td>
      </tr>
    ))}
  </tbody>
</table>`,
  },
  {
    id: "ts-budget-tracker",
    domain: "typescript-tolerance",
    language: "en",
    prompt: "Track monthly SaaS subscriptions in a budget table with category filter.",
    expectInterface: true,
    expectText: ["Total", "Cloud"],
    forbidText: ["interface ", "as const", "satisfies"],
    reply: `<script>
import type { ReactNode } from "react";
interface Item {
  name: string;
  category: "Infra" | "AI" | "Design";
  monthly: number;
}
type Filter = "All" | "Infra" | "AI" | "Design";
const items = [
  { name: "Cloud", category: "Infra", monthly: 120 },
  { name: "Models", category: "AI", monthly: 80 },
  { name: "Figma", category: "Design", monthly: 15 },
] as const satisfies readonly Item[];
const lookup = new Map<string, number>([["Infra", 1], ["AI", 2], ["Design", 3]]);
const [filter, setFilter] = useState<Filter>("All");
const identity = <T,>(value: T): T => value;
function formatUsd(amount: number, showDecimals?: boolean): string {
  return \`$\${num(amount, showDecimals ? 2 : 0)}\`;
}
const visible: Item[] = filter === "All" ? [...items] : items.filter((item: Item): boolean => item.category === filter);
const total: number = sum(visible, "monthly");
const topItem = [...visible].sort((a: Item, b: Item) => b.monthly - a.monthly)[0]!;
const priority = identity(lookup.get(topItem.category) ?? 0);
</script>

<picker label="Category" options={["All", "Infra", "AI", "Design"]} value={filter} onChange={setFilter} />

<row>
  <stat label="Total" value={formatUsd(total, true)} />
  <stat label="Top spend" value={topItem.name} note={\`Priority \${priority}\`} />
</row>

<table data={visible} columns={[{ key: "name", label: "Tool" }, { key: "category", label: "Category" }, { key: "monthly", label: "Monthly ($)" }]} />`,
  },
  {
    id: "ts-inline-expr",
    domain: "typescript-tolerance",
    language: "en",
    prompt: "Double a selected score safely.",
    expectInterface: true,
    expectText: ["Double"],
    reply: `<script>
const rows = [{ id: 1, score: 21 }, { id: 2, score: 34 }];
const [id, setId] = useState(1);
</script>

<picker label="Item" options={[{ label: "One", value: 1 }, { label: "Two", value: 2 }]} value={id} onChange={setId} />
<stat label="Double" value={(rows.find(r => r.id === id)!.score as number) * 2} />`,
  },
  {
    id: "histogram-scores",
    domain: "statistics",
    language: "en",
    prompt: "Show the distribution of these exam scores with a passing band.",
    expectInterface: true,
    expectText: ["Score distribution", "Pass"],
    reply: `<script>
const scores = [48, 52, 57, 61, 64, 66, 68, 71, 73, 75, 76, 79, 82, 84, 88, 91, 95];
const [passMark, setPassMark] = useState(60);
const passRate = scores.filter(s => s >= passMark).length / scores.length;
</script>

Pass rate: **{percent(passRate, 1)}** (average {num(avg(scores), 1)}).

<slider label="Pass mark" min={40} max={90} step={5} value={passMark} onChange={setPassMark} />

<chart type="histogram" title="Score distribution" data={scores} bins={6}>
  <ReferenceArea y1={0} y2={2} label="Low count" fill="orange" />
  <ReferenceLine y={4} label="Peak target" stroke="green" />
</chart>`,
  },
  {
    id: "svg-clip-use-shadow-cjk",
    domain: "illustration",
    language: "zh",
    prompt: "画一张带裁剪窗口、复用节点和中文标签的简单太阳轨迹图。",
    expectInterface: true,
    expectText: ["中午太阳高度"],
    reply: `<script>
const [hour, setHour] = useState(12);
const t = (hour - 6) / 12;
const sunX = 30 + t * 240;
const sunY = 120 - Math.sin(t * Math.PI) * 80;
</script>

<slider label="时间 (时)" min={6} max={18} step={1} value={hour} onChange={setHour} />

<svg viewBox="0 0 300 150" aria-label={\`中午太阳高度与 \${hour} 点位置\`}>
  <defs>
    <clipPath id="sky-window">
      <rect x="10" y="10" width="280" height="110" rx="14" />
    </clipPath>
    <filter id="glow">
      <feDropShadow dx="0" dy="2" stdDeviation="4" floodColor="#ffb703" floodOpacity="0.6" />
    </filter>
    <symbol id="cloud">
      <ellipse cx="0" cy="0" rx="22" ry="10" fill="#ffffff" opacity="0.7" />
    </symbol>
    <g id="self-ref"><use href="#self-ref" /></g>
  </defs>
  <g clipPath="url(#sky-window)">
    <rect x="10" y="10" width="280" height="110" fill="#1d3557" />
    <use href="#cloud" x="80" y="45" />
    <use href="#cloud" x="220" y="38" />
    <circle cx={sunX} cy={sunY} r="14" fill="#ffd166" filter="url(#glow)" />
  </g>
  <text x="150" y="138" textAnchor="middle" fontSize="13">当前时间：{hour}:00</text>
</svg>`,
  },
  {
    id: "locale-numeric-currency",
    domain: "formatting",
    language: "zh",
    prompt: "展示含负号与不换行空格的金额解析。",
    expectInterface: true,
    expectText: ["−¥1,000", "1,234.5"],
    reply: `<script>
const rows = [{ label: "A", value: "1\\u00a0234.5" }, { label: "B", value: "2\\u00a0000" }];
</script>

<stat label="抵扣金额" value="−1,000" unit="¥" />
<stat label="解析数值" value={sum(rows, "value")} unit="¥" />
<chart type="bar" title="金额" data={rows} x="label" y="value" unit="¥" />`,
  },
  {
    id: "travel-itinerary-map",
    domain: "travel",
    language: "en",
    prompt: "Plan a one-day Kyoto walk with a map and photos.",
    expectInterface: true,
    expectText: ["Kyoto", "Fushimi Inari"],
    forbidText: ["https://", "http://"],
    reply: `<script>
const stops = [
  { lat: 34.9671, lng: 135.7727, title: "Fushimi Inari", note: "08:00 · Torii gates" },
  { lat: 34.9949, lng: 135.7850, title: "Kiyomizu-dera", note: "10:30 · Wooden stage" },
  { lat: 35.0037, lng: 135.7786, title: "Gion", note: "13:00 · Lunch & alleys" },
];
</script>

<map label="Kyoto one-day route" places={stops} route={stops.map(s => [s.lat, s.lng])} />

<gallery>
  <image query="Fushimi Inari shrine torii gates Kyoto morning" alt="Fushimi Inari" />
  <image query="Kiyomizu-dera temple Kyoto autumn view" alt="Kiyomizu-dera" />
</gallery>`,
  },
  {
    id: "physics-pendulum-svg",
    domain: "science",
    language: "en",
    prompt: "Let me adjust a pendulum's length and see its period.",
    expectInterface: true,
    expectText: ["Pendulum length"],
    reply: `<script>
const [length, setLength] = useState(1.0);
const period = 2 * Math.PI * Math.sqrt(length / 9.81);
const bobY = 20 + length * 45;
</script>

At **{num(length, 2)} m**, one full swing takes **{num(period, 2)} s**.

<slider label="Length (m)" min={0.3} max={2.5} step={0.1} value={length} onChange={setLength} />

<svg viewBox="0 0 200 150" aria-label={\`Pendulum length \${num(length, 2)} m, period \${num(period, 2)} s\`}>
  <line x1="60" y1="15" x2="140" y2="15" stroke="secondary" strokeWidth="3" />
  <line x1="100" y1="15" x2="100" y2={bobY} stroke="primary" strokeWidth="2" />
  <circle cx="100" cy={bobY} r="10" fill="blue" />
</svg>`,
  },
  {
    id: "quiz-flashcards",
    domain: "education",
    language: "en",
    prompt: "Make a 3-card Spanish vocabulary flashcard widget.",
    expectInterface: true,
    expectText: ["Card 1 / 3", "Gracias"],
    reply: `<script>
const cards = [
  { front: "Gracias", back: "Thank you" },
  { front: "Buenos días", back: "Good morning" },
  { front: "Hasta luego", back: "See you later" },
];
const [index, setIndex] = useState(0);
const [revealed, setRevealed] = useState(false);
const card = cards[index];
</script>

<progress label="Card" value={index + 1} max={cards.length} />

<card title={\`Card \${index + 1} / \${cards.length}\`}>
  <text size="huge">{card.front}</text>
  {revealed && <text color="secondary">{card.back}</text>}
  <row>
    <button onClick={() => setRevealed(!revealed)}>{revealed ? "Hide" : "Reveal"}</button>
    <button onClick={() => { setIndex((index + 1) % cards.length); setRevealed(false); }}>Next</button>
  </row>
</card>`,
  },
  {
    id: "pomodoro-timer",
    domain: "productivity",
    language: "en",
    prompt: "Give me a quick 25-minute focus timer.",
    expectInterface: true,
    expectText: ["Remaining", "25:00"],
    reply: `<script>
const [seconds, setSeconds] = useState(1500);
const [running, setRunning] = useState(false);
useEffect(() => {
  if (!running || seconds <= 0) return;
  const id = setInterval(() => setSeconds(s => Math.max(0, s - 1)), 1000);
  return () => clearInterval(id);
}, [running, seconds]);
const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
const ss = String(seconds % 60).padStart(2, "0");
</script>

<stat label="Remaining" value={\`\${mm}:\${ss}\`} />
<row>
  <button variant="primary" onClick={() => setRunning(!running)}>{running ? "Pause" : "Start"}</button>
  <button onClick={() => { setRunning(false); setSeconds(1500); }}>Reset</button>
</row>`,
  },
  {
    id: "unit-converter-zh",
    domain: "utility",
    language: "zh",
    prompt: "做一个摄氏度、华氏度和开尔文换算工具。",
    expectInterface: true,
    expectText: ["华氏度", "开尔文"],
    reply: `<script>
const [celsius, setCelsius] = useState(25);
const fahrenheit = celsius * 9 / 5 + 32;
const kelvin = celsius + 273.15;
</script>

<slider label="摄氏度 (°C)" min={-40} max={100} step={1} value={celsius} onChange={setCelsius} />
<row>
  <stat label="华氏度" value={round(fahrenheit, 1)} unit="°F" />
  <stat label="开尔文" value={round(kelvin, 2)} unit="K" />
</row>`,
  },
  {
    id: "solar-scene-3d",
    domain: "3d",
    language: "en",
    prompt: "Show a simple interactive 3D Earth-Moon model.",
    expectInterface: true,
    expectText: ["Earth and Moon"],
    reply: `<script>
const [selected, setSelected] = useState("Earth");
</script>

Selected: **{selected}**

<scene label="Earth and Moon" camera={[0, 1.5, 5]}>
  <sphere radius={0.8} position={[0, 0, 0]} color="blue" spin={0.1} onClick={() => setSelected("Earth")} />
  <sphere radius={0.22} position={[2, 0.2, 0]} color="gray" onClick={() => setSelected("Moon")} />
</scene>`,
  },
  {
    id: "bill-splitter-draft",
    domain: "finance",
    language: "en",
    prompt: "Split a $120 dinner with tip and send the summary.",
    expectInterface: true,
    expectText: ["Per person"],
    reply: `<script>
const [people, setPeople] = useState(4);
const [tip, setTip] = useState(15);
const total = 120 * (1 + tip / 100);
const share = total / people;
</script>

<stepper label="People" min={1} max={12} value={people} onChange={setPeople} />
<slider label="Tip (%)" min={0} max={30} step={5} value={tip} onChange={setTip} />
<stat label="Per person" value={share} unit="$" note={\`Total $\${num(total, 2)}\`} />
<button onClick={() => send(\`Each of \${people} pays $\${num(share, 2)} (incl. \${tip}% tip).\`)}>Use split</button>`,
  },
  {
    id: "date-schedule-planner",
    domain: "scheduling",
    language: "en",
    prompt: "Plan a 14-day sprint end date from a chosen start date.",
    expectInterface: true,
    expectText: ["Sprint end", "2027-01-19"],
    reply: `<script>
const [start, setStart] = useState("2027-01-05");
const [length, setLength] = useState(14);
const end = addDays(start, length);
</script>

<date label="Start date" value={start} onChange={setStart} />
<stepper label="Days" min={7} max={30} value={length} onChange={setLength} />
<stat label="Sprint end" value={end} />`,
  },
  {
    id: "habit-tracker-checklist",
    domain: "productivity",
    language: "en",
    prompt: "Create a simple daily launch checklist.",
    expectInterface: true,
    expectText: ["Readiness", "Run tests"],
    reply: `<script>
const [checks, setChecks] = useState([
  { id: "tests", label: "Run tests", done: true },
  { id: "docs", label: "Update docs", done: false },
  { id: "notes", label: "Write release notes", done: false },
]);
const done = checks.filter(c => c.done).length;
</script>

<progress label="Readiness" value={done} max={checks.length} />
{checks.map((item, i) => (
  <toggle key={item.id} label={item.label} checked={item.done} onChange={(v) => setChecks(checks.map((c, j) => j === i ? { ...c, done: v } : c))} />
))}`,
  },
  {
    id: "api-latency-mixed-chart",
    domain: "engineering",
    language: "en",
    prompt: "Plot p50 and p95 latency against a 200ms SLA.",
    expectInterface: true,
    expectText: ["API latency", "SLA"],
    reply: `<script>
const data = [
  { day: "Mon", p50: 82, p95: 175 },
  { day: "Tue", p50: 88, p95: 215 },
  { day: "Wed", p50: 76, p95: 160 },
  { day: "Thu", p50: 92, p95: 240 },
];
</script>

<chart title="API latency" x="day" data={data} unit="ms">
  <bar dataKey="p50" name="p50" fill="blue" />
  <line dataKey="p95" name="p95" stroke="orange" />
  <ReferenceArea y1={0} y2={100} label="Target" fill="green" />
  <ReferenceLine y={200} label="SLA" stroke="red" />
</chart>`,
  },
  {
    id: "recharts-alias-tolerance",
    domain: "alias-tolerance",
    language: "en",
    prompt: "Render a messy library-style component reply.",
    expectInterface: true,
    expectText: ["Quarterly Sales", "Q1"],
    reply: `<script>
const [showGoal, setShowGoal] = useState(true);
const rows = [{ q: "Q1", sales: 40 }, { q: "Q2", sales: 65 }];
</script>

<Card>
  <CardHeader><CardTitle>Quarterly Sales</CardTitle></CardHeader>
  <CardContent>
    <Switch checked={showGoal} onCheckedChange={setShowGoal}>Show target</Switch>
    <BarChart data={rows} x="q" y="sales" style={{ gap: 8 }}>
      {showGoal && <ReferenceLine y={60} label="Target" stroke="green" />}
    </BarChart>
  </CardContent>
</Card>`,
  },
  {
    id: "neg-fact-en",
    domain: "restraint",
    language: "en",
    prompt: "What is the boiling point of water at sea level?",
    expectInterface: false,
    expectText: ["100 °C"],
    reply: "At standard sea-level pressure (1 atm), water boils at **100 °C** (212 °F).",
  },
  {
    id: "neg-fact-zh",
    domain: "restraint",
    language: "zh",
    prompt: "HTTP 404 是什么意思？",
    expectInterface: false,
    expectText: ["404"],
    reply: "HTTP **404 Not Found** 表示服务器收到了请求，但找不到对应的资源。",
  },
  {
    id: "neg-code-jsx",
    domain: "restraint",
    language: "en",
    prompt: "Show me an example JSX snippet using a slider.",
    expectInterface: false,
    expectText: ["<slider label="],
    reply: "Here is an example:\n\n```jsx\n<script>\nconst [n, setN] = useState(1)\n</script>\n<slider label=\"Count\" value={n} onChange={setN} />\n```",
  },
  {
    id: "neg-latex-proof",
    domain: "restraint",
    language: "en",
    prompt: "State the quadratic formula.",
    expectInterface: false,
    expectText: ["\\frac{-b"],
    reply: "For $ax^{2} + bx + c = 0$, the solutions are:\n\n$$x = \\frac{-b \\pm \\sqrt{b^{2} - 4ac}}{2a}$$",
  },
  {
    id: "neg-email-draft",
    domain: "restraint",
    language: "en",
    prompt: "Write a short thank-you note after an interview.",
    expectInterface: false,
    expectText: ["Thank you for taking the time"],
    reply: "Subject: Thank you\n\nHi Alex,\n\nThank you for taking the time to speak with me today. I enjoyed learning more about the team and look forward to next steps.\n\nBest,\nSam",
  },
  {
    id: "neg-short-ack",
    domain: "restraint",
    language: "zh",
    prompt: "好的，谢谢。",
    expectInterface: false,
    expectText: ["不客气"],
    reply: "不客气，随时告诉我下一步需要什么。",
  },
  {
    id: "neg-inline-angle-brackets",
    domain: "restraint",
    language: "en",
    prompt: "Explain the placeholder syntax.",
    expectInterface: false,
    expectText: ["<user-id>", "x < y"],
    reply: "Replace `<user-id>` with the real identifier. The condition holds when x < y and a > b.",
  },
  {
    id: "neg-html-prose",
    domain: "restraint",
    language: "en",
    prompt: "Which HTML element should I use for an action?",
    expectInterface: false,
    expectText: ["<button>", "<div>"],
    reply: "Prefer `<button>` over `<div>` for interactive actions because it provides keyboard focus and accessibility semantics by default.",
  },
  {
    id: "neg-json-payload",
    domain: "restraint",
    language: "en",
    prompt: "Give me a minimal JSON config.",
    expectInterface: false,
    expectText: ['"enabled": true'],
    reply: '```json\n{\n  "enabled": true,\n  "retries": 3\n}\n```',
  },
  {
    id: "neg-script-calc-only",
    domain: "restraint",
    language: "en",
    prompt: "Compute 12 * 15.",
    expectInterface: false,
    expectText: ["180"],
    reply: "<script>\nconst product = 12 * 15;\n</script>\n\n12 × 15 = **{product}**.",
  },
];
