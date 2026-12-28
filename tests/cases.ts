// Writes what the runtime makes of many replies, for the Swift checks to compare with what the system's engine makes
// of them. Each case also does with the parts what a person could do, at random but the same in every run.
// Usage: node tests/cases.ts OUTPUT.json
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { compile } from "../compiler/compile.ts";
import { language, provided } from "../runtime/names.ts";
import type { Node } from "../runtime/nodes.ts";
import { Device } from "./device.ts";
import { changes, changing, endless, running, ways } from "./hostile.ts";
import { generalizationCases } from "./generalization.ts";
import { interfaceReplies } from "./replies.ts";

/** The names of the events in Swift. */
interface Event {
  id: string;
  kind: "click" | "tap" | "drag" | "shape" | "select" | "submit" | "number" | "text" | "flag" | "choice";
  value?: unknown;
}

let seed = 1;
function random() {
  seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff;
  return seed / 0x7fffffff;
}
const below = (count: number) => Math.floor(random() * count);
const pick = <Value>(list: readonly Value[]) => list[below(list.length)] as Value;

/** Everything that a person can do with a part. */
function events(id: string, node: Node): Event[] {
  if ("isDisabled" in node && node.isDisabled) return [];
  switch (node.kind) {
    case "button":
      return [{ id, kind: "click" }];
    case "box":
    case "row":
    case "grid":
    case "card":
      return node.canTap ? [{ id, kind: "click" }] : [];
    case "slider":
    case "stepper":
      return [{ id, kind: "number", value: node.low + random() * (node.high - node.low) }];
    case "toggle":
      return [{ id, kind: "flag", value: !node.isOn }];
    case "details":
    case "sheet":
      return [{ id, kind: "flag", value: !node.isOpen }];
    case "picker":
    case "tabs":
      return [{ id, kind: "choice", value: below(node.options.length) }];
    case "menu":
      return [{ id, kind: "choice", value: below(node.items.length) }];
    case "input":
      return [
        {
          id,
          kind: "text",
          value: node.isNumber ? pick(["12.5", "1.", "", "x"]) : pick(['茶 & "tea"', "", "a\nb"]),
        },
        ...(node.canSubmit ? [{ id, kind: "submit" as const }] : []),
      ];
    case "date":
      return [
        {
          id,
          kind: "text",
          value: { date: "2027-03-04", time: "09:30", both: "2027-03-04T09:30" }[node.has],
        },
      ];
    case "chart":
      return node.canSelect ? [{ id, kind: "select", value: below(node.labels.length) }] : [];
    case "table":
      return node.canSelect ? [{ id, kind: "select", value: below(node.rows.length) }] : [];
    case "drawing": {
      const [left = 0, top = 0, width = 0, height = 0] = node.view;
      const value = [left + random() * width, top + random() * height];
      return [
        ...(node.canTap ? [{ id, kind: "tap" as const, value }] : []),
        ...(node.canDrag ? [{ id, kind: "drag" as const, value }] : []),
        ...node.shapes.flatMap((shape) =>
          shape.canTap ? [{ id, kind: "shape" as const, value: shape.id }] : [],
        ),
      ];
    }
    case "map":
      return node.places.flatMap((place, index) =>
        place.canTap ? [{ id, kind: "shape" as const, value: String(index) }] : [],
      );
    case "scene":
      return node.solids.flatMap((solid) =>
        solid.canTap ? [{ id, kind: "shape" as const, value: solid.id }] : [],
      );
    default:
      return [];
  }
}

const names = {
  click: "click",
  tap: "click",
  drag: "drag",
  shape: "shape",
  select: "select",
  submit: "submit",
};

const seen = (device: Device) => ({
  text: device.text,
  lines: device.lines,
  root: device.root,
  nodes: Object.fromEntries(device.nodes),
  // Later patches of one event say what the values are in the end.
  state: device.patches.map(({ state }) => state).findLast((state) => state !== undefined),
  draft: device.patches.find(({ draft }) => draft !== undefined)?.draft,
});

function caseOf(name: string, source: string, steps = 12) {
  const { program } = compile(source);
  if (!program) throw new Error(`${name} has no program.`);
  const device = new Device().open(program);
  const start = seen(device);
  return {
    name,
    program,
    start,
    steps: Array.from({ length: steps }).flatMap(() => {
      const all = [...device.nodes].flatMap(([id, node]) => events(id, node));
      if (!all.length) return [];
      const event = pick(all);
      const { id, kind, value } = event;
      device.act(id, kind in names ? names[kind as keyof typeof names] : "change", value);
      return [{ event, after: seen(device) }];
    }),
  };
}

const [path] = process.argv.slice(2);
if (!path) throw new Error("Name the file to write.");
const demos = new URL("demos/", import.meta.url);
const inScript = (script: string, view: string) => `<script>\n${script}\n</script>\n\n${view}`;
const replies = Object.entries(interfaceReplies);
for (const name of readdirSync(demos))
  replies.push([name.replace(".md", ""), readFileSync(new URL(name, demos), "utf8")]);
for (const item of generalizationCases)
  if (item.expectInterface) replies.push([`eval:${item.id}`, item.reply]);
replies.push([
  "names",
  inScript(
    `const names = new Set()
for (let owner = globalThis; owner; owner = Object.getPrototypeOf(owner))
  for (const name of Object.getOwnPropertyNames(owner)) if (globalThis[name] !== undefined) names.add(name)
const known = new Set(${JSON.stringify([...language, ...provided])})
const usual = /^__|^(?:constructor|hasOwnProperty|isPrototypeOf|propertyIsEnumerable|toLocaleString|toString|valueOf)$/`,
    'Extra names: {[...names].filter(name => !usual.test(name) && !known.has(name)).join(" ") || "none"}',
  ),
]);
for (const [index, way] of ways.entries())
  replies.push([`way ${index + 1}: ${way}`, inScript(`const found = ${way}`, "Found {found}")]);
for (const change of changes) replies.push([`change: ${change}`, inScript(...changing(change))]);
writeFileSync(
  path,
  JSON.stringify({
    cases: replies.map(([name, source]) => caseOf(name, source)),
    endless: Object.entries(endless).map(([name, script]) => ({
      name,
      program: compile(running(script)).program,
    })),
  }),
);
