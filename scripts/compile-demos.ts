// Compiles the demo replies in tests/demos into the documents that the example app draws.
// Usage: node scripts/compile-demos.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Code, compile } from "../compiler/index.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sourceDirectory = at("../tests/demos/");
const output = at("../Example/SwiftUIIntelligenceDemo/demos.json");

interface Info {
  title: string;
  prompt: string;
  blurb: string;
  symbol: string;
}

const info: Record<string, Info> = {
  upgrade: {
    title: "Upgrade cost",
    prompt: "把 M2 iPad 升级到 M4，实际要多花多少钱？",
    blurb: "Chinese comparison with a Markdown table, source chip and a horizontal bar cost card.",
    symbol: "ipad.and.iphone",
  },
  mortgage: {
    title: "Mortgage planner",
    prompt: "帮我测算 200 万房贷在不同利率和年限下的月供，并标出 1 万元预算线。",
    blurb: "Interactive sliders, stats, a Swift Charts ReferenceLine guide and send() draft.",
    symbol: "house.fill",
  },
  laptops: {
    title: "Laptop comparison",
    prompt: "对比 4 款笔记本电脑的重量、续航、评分与状态，支持排序和筛选。",
    blurb: "Sortable, searchable native table with rich badge and progress cell marks.",
    symbol: "laptopcomputer",
  },
  kyoto: {
    title: "Kyoto walk",
    prompt: "帮我规划一条顺路的京都一日步行路线，带地图、时间轴和景点图集。",
    blurb: "MapKit route, Liquid Glass note pill, timeline list, gallery placeholders and send() draft.",
    symbol: "map.fill",
  },
  scores: {
    title: "Score distribution",
    prompt: "画出这组考试分数的分布直方图，支持拖动及格线看通过率。",
    blurb: "Auto-binned histogram with ReferenceArea, ReferenceLine and ring progress gauge.",
    symbol: "chart.bar.xaxis",
  },
  solar: {
    title: "Solar arc",
    prompt: "画一张带裁剪窗口、阴影和中文标签的太阳轨迹图。",
    blurb: "Bound SVG with root-space clipPath, reused symbol, drop shadow and CJK labels.",
    symbol: "sun.horizon.fill",
  },
  flashcards: {
    title: "Flashcards",
    prompt: "给我一组可以翻面和记录掌握进度的西语高频词卡片。",
    blurb: "Stateful Liquid Glass study cards with deck picker and mastery progress.",
    symbol: "rectangle.stack.fill",
  },
  latency: {
    title: "API latency",
    prompt: "展示本周接口 p50/p95 延迟与 SLA 参考线，并给出排查步骤。",
    blurb: "Mixed bar/line chart, ReferenceArea, KPI cards and numbered steps.",
    symbol: "waveform.path.ecg",
  },
  bagels: {
    title: "Bagel batch",
    prompt: "How much of each ingredient do I need for 7 bagels?",
    blurb: "Stepper, live Markdown table and an expandable ingredient list.",
    symbol: "fork.knife",
  },
  clap: {
    title: "Three against two",
    prompt: "Show me a 3-against-2 rhythm I can clap along to.",
    blurb: "Polyrhythm grid with tappable playback and sound.",
    symbol: "music.note",
  },
  diff: {
    title: "Text diff",
    prompt: "What changed between these two sentences?",
    blurb: "Word-level diff you can toggle inline.",
    symbol: "arrow.left.arrow.right",
  },
  launch: {
    title: "Launch checklist",
    prompt: "Track my release checklist.",
    blurb: "Checkboxes, a computed progress bar and native controls.",
    symbol: "checklist",
  },
  runs: {
    title: "5K progress",
    prompt: "How has my 5K time changed over eight runs?",
    blurb: "Selectable Swift Charts line chart with live stats.",
    symbol: "figure.run",
  },
  stars: {
    title: "Star trails",
    prompt: "Draw star trails for a 30-minute exposure.",
    blurb: "Bound SVG illustration driven by a slider.",
    symbol: "sparkles",
  },
  sunset: {
    title: "Sunset",
    prompt: "Show how the sunset time changes across the year.",
    blurb: "Slider and a live SVG sunset, also used for the streaming preview.",
    symbol: "sun.max.fill",
  },
  watch: {
    title: "Watch size",
    prompt: "Compare the 41 mm and 45 mm watch cases.",
    blurb: "Picker, measured drawing, data table and image gallery.",
    symbol: "applewatch",
  },
  weather: {
    title: "Lisbon or Bergen",
    prompt: "Should I go to Lisbon or Bergen this winter?",
    blurb: "Tabs with line and bar Swift Charts.",
    symbol: "cloud.rain.fill",
  },
  zones: {
    title: "Office hours",
    prompt: "Find the best overlap for our three offices.",
    blurb: "Time slider with Liquid Glass cards for each city.",
    symbol: "globe",
  },
};

const order = [
  "upgrade",
  "mortgage",
  "laptops",
  "kyoto",
  "scores",
  "solar",
  "flashcards",
  "latency",
  "bagels",
  "zones",
  "weather",
  "runs",
  "sunset",
  "stars",
  "watch",
  "launch",
  "diff",
  "clap",
];
const rank = (id: string) => {
  const index = order.indexOf(id);
  return index === -1 ? order.length : index;
};

const demos = readdirSync(sourceDirectory)
  .filter((name) => name.endsWith(".md"))
  .sort()
  .map((name) => {
    const id = name.replace(/\.md$/, "");
    const meta = info[id];
    if (!meta) throw new Error(`Add a title, prompt, blurb and symbol for ${name}.`);
    const source = readFileSync(join(sourceDirectory, name), "utf8");
    const { text, program } = compile(source);
    if (!program) throw new Error(`${name} has no program.`);
    return { id, ...meta, source, text, program };
  })
  .sort((a, b) => rank(a.id) - rank(b.id));

// One reply compiled again and again as its characters arrive. The app feeds these versions to one
// InterfaceSession to show the progressive preview and that a changed value survives longer versions.
const streamSource = readFileSync(join(sourceDirectory, "sunset.md"), "utf8");
const code = new Code();
const frames: { text: string; program: string }[] = [];
for (let end = 1; end < streamSource.length; end += 48) {
  const { text, program } = compile(streamSource.slice(0, end), true, code);
  if (program) frames.push({ text, program });
}
const whole = compile(streamSource, false, code);
if (!whole.program) throw new Error("The streamed reply has no complete program.");
frames.push({ text: whole.text, program: whole.program });

mkdirSync(at("../Example/SwiftUIIntelligenceDemo/"), { recursive: true });
const text = `${JSON.stringify(
  {
    demos,
    stream: {
      id: "sunset",
      title: info.sunset.title,
      prompt: "Draw a sunset and let me scrub through the year.",
      blurb: `${frames.length} compiled previews replayed into one growing session.`,
      symbol: "play.circle.fill",
      frames,
    },
  },
  null,
  2,
)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== text) throw new Error("Run `npm run demos` to refresh demos.json.");
  console.log(`demos.json is current: ${demos.length} demos, ${frames.length} stream frames`);
} else {
  writeFileSync(output, text);
  console.log(`Wrote ${demos.length} demos and ${frames.length} stream frames to ${output}`);
}
