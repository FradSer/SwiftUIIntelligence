import { gap } from "./format.ts";
import type { Body, Node, Span } from "./nodes.ts";

// The same answer without its interface: as Markdown for readers, logs and voices, and as plain lines for a small
// display. Both say what the parts say at the moment.

type Nodes = ReadonlyMap<string, Node>;
type Kind<Name extends Node["kind"]> = Extract<Node, { kind: Name }>;

const mostPoints = 12;

function sentence(spans: Span[], isPlain = false) {
  // Neighbors that differ only in what Markdown has no marks for read as one.
  const all: { text: string; mark: string; isCode?: boolean; link?: string }[] = [];
  for (const { text, isBold, isItalic, isStruck, isCode, link } of spans) {
    const mark = isPlain ? "" : (isStruck ? "~~" : "") + (isBold ? "**" : "") + (isItalic ? "*" : "");
    const last = all.at(-1);
    if (last && last.mark === mark && !(last.isCode || isCode) && last.link === link) last.text += text;
    else all.push({ text, mark, ...(isCode && { isCode }), ...(link && { link }) });
  }
  return all
    .map(({ text, mark, isCode, link }) => {
      if (isPlain || !text.trim()) return text;
      const [, before = "", words = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
      const marked = mark + (isCode ? `\`${words}\`` : words) + [...mark].reverse().join("");
      return before + (link ? `[${marked}](${link})` : marked) + after;
    })
    .join("");
}

/** Markdown without its marks, for a display that cannot show them. */
export const plain = (markdown: string) =>
  markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, "$1$2");

/** Some points of a long series, with the last one even where the series ends in gaps. */
function sampled({ labels, series }: Kind<"chart">, most: number) {
  const points = [...labels.keys()].filter((index) =>
    series.some(({ values }) => typeof values[index] === "number"),
  );
  const every = Math.max(1, Math.ceil(points.length / most));
  return points.filter((_, offset) => !(offset % every) || offset === points.length - 1);
}

/** Whether the values of a chart need the name of their series, which a title or a single plain list makes clear. */
const isNamed = ({ title, series }: Kind<"chart">) =>
  series.length > 1 || (!title && series[0]?.name !== "value");

/** What a drawing says when it has no description of its own. */
const drawingWords = ({ label, shapes }: Kind<"drawing">) =>
  label ||
  shapes
    .flatMap(({ text }) => text ?? [])
    .join(", ")
    .slice(0, 200);

export function readable(root: Body, nodes: Nodes): string {
  const blocks: { text: string; isItem: boolean }[] = [];
  const add = (text: string, isItem = false) => text.trim() && blocks.push({ text, isItem });
  const item = (label: string, text: string) =>
    (label || text) && add(`- ${[label, text].filter(Boolean).join(": ")}`, true);
  const heading = (title: string) => title && add(`**${title}**`);
  const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");
  const row = (entries: string[]) => `| ${entries.map(cell).join(" | ")} |`;
  const all = (body: Body) => {
    for (const id of body) visit(id);
  };
  /** Short things that stand side by side read as one line. */
  const line = (body: Body): string | undefined => {
    const words: string[] = [];
    for (const id of body) {
      const node = nodes.get(id);
      if (!node) continue;
      if (node.kind === "text" && !node.text.includes("\n") && !/^\s*(?:[-#>|]|\d+\.) /.test(node.text))
        words.push(node.text);
      else if (node.kind === "words") words.push(sentence(node.spans));
      else if (node.kind === "badge") words.push(node.text);
      else if (node.kind === "link") words.push(`[${node.text}](${node.url})`);
      else if (node.kind === "toggle") words.push(`[${node.isOn ? "x" : " "}] ${node.label}`);
      else if (node.kind === "icon" || node.kind === "spacer" || node.kind === "button")
        words.push(node.kind === "icon" ? (node.label ?? "") : "");
      else if ((node.kind === "box" || node.kind === "row") && node.body.length) {
        const inner = line(node.body);
        if (inner === undefined) return;
        words.push(inner);
      } else return;
    }
    return words.filter((word) => word.trim()).join(" · ");
  };
  const visit = (id: string) => {
    const node = nodes.get(id);
    switch (node?.kind) {
      case "text":
        add(node.text);
        break;
      case "words":
        add(sentence(node.spans));
        break;
      case "box":
      case "grid":
      case "gallery":
        all(node.body);
        break;
      case "row": {
        const words = line(node.body);
        if (words === undefined) all(node.body);
        else if (/^\[[ x]\] /.test(words)) add(`- ${words}`, true);
        else add(words);
        break;
      }
      case "list":
        for (const [index, entry] of node.body.entries()) {
          const words = line([entry]);
          if (words) add(`${node.isNumbered ? `${index + 1}.` : "-"} ${words}`, true);
          else visit(entry);
        }
        break;
      case "card":
        heading(node.title);
        all(node.body);
        add(node.note ?? "");
        break;
      case "details":
        heading(node.title);
        all(node.body);
        break;
      case "sheet":
        heading(node.title);
        all(node.body);
        break;
      case "tabs":
        for (const [index, page] of node.pages.entries()) {
          if (page.length) heading(node.options[index]?.label ?? "");
          all(page);
        }
        break;
      case "divider":
        add("---");
        break;
      case "badge":
        add(node.text);
        break;
      case "icon":
        add(node.label ?? "");
        break;
      case "link":
        add(`[${node.text}](${node.url})`);
        break;
      case "stat":
        item(node.label, node.note ? `${node.value} (${node.note})` : node.value);
        break;
      case "progress":
        item(node.label, node.value);
        break;
      case "chart":
        heading(node.title);
        for (const index of sampled(node, mostPoints))
          item(
            node.labels[index] ?? "",
            node.series
              .flatMap(({ name, texts, values }) =>
                values[index] === null ? [] : [`${isNamed(node) ? `${name} ` : ""}${texts[index]}`],
              )
              .join(", "),
          );
        for (const guide of node.guides ?? []) {
          const range = guide.to === undefined ? String(guide.value) : `${guide.value}–${guide.to}`;
          item(guide.label ?? (guide.axis === "x" ? "Marker" : "Reference"), range);
        }
        break;
      case "table":
        add([row(node.head), row(node.head.map(() => "---")), ...node.rows.map(row)].join("\n"));
        break;
      case "drawing":
        add(drawingWords(node));
        break;
      case "image":
        add(node.caption ?? node.label);
        break;
      case "map":
        heading(node.label);
        for (const { title, note } of node.places) if (title) item(title, note ?? "");
        break;
      case "scene":
        add(node.label);
        break;
      case "slider":
      case "stepper":
      case "picker":
      case "input":
      case "date":
        item(node.label, node.text === gap ? "" : node.text);
        break;
      case "toggle":
        add(`- [${node.isOn ? "x" : " "}] ${node.label}`, true);
        break;
      default:
        break;
    }
  };
  all(root);
  while (blocks.at(-1)?.text === "---") blocks.pop();
  while (blocks[0]?.text === "---") blocks.shift();
  return blocks
    .map(
      ({ text, isItem }, index) => (!index ? "" : isItem && blocks[index - 1]?.isItem ? "\n" : "\n\n") + text,
    )
    .join("");
}

/** One line of a small display that shows text and bars alone, such as glasses. */
export type Line =
  /** Markdown, which can take several lines of the display. */
  | { line: "text"; text: string }
  | { line: "heading"; text: string }
  /** Plain cells in columns: a row of a table, or a label with its value. */
  | { line: "cells"; cells: string[]; isHeading?: boolean }
  /** Following values no longer belong to the columns of the table. */
  | { line: "end" }
  /** A share from 0 to 1 of a whole, such as progress, a control on its scale or a bar of a chart. */
  | { line: "meter"; label: string; value: string; share: number }
  | { line: "mark"; label: string; isOn: boolean };

/** What the parts say now. A button has nothing to show where nobody can press it. */
export function lines(root: Body, nodes: Nodes): Line[] {
  const heading = (text: string): Line[] => (text ? [{ line: "heading", text }] : []);
  const cells = (...entries: string[]): Line[] => [{ line: "cells", cells: entries.filter(Boolean) }];
  const all = (body: Body): Line[] => body.flatMap(visit);
  const visit = (id: string): Line[] => {
    const node = nodes.get(id);
    switch (node?.kind) {
      case "text":
        return [{ line: "text", text: node.text }];
      case "words":
        return [{ line: "text", text: sentence(node.spans) }];
      case "row": {
        const words = node.body
          .map((part) => nodes.get(part))
          .filter((part) => part && part.kind !== "button" && part.kind !== "icon" && part.kind !== "spacer");
        const isShort = words.every(
          (part) =>
            part?.kind === "badge" ||
            part?.kind === "link" ||
            part?.kind === "words" ||
            (part?.kind === "text" && !part.text.includes("\n")),
        );
        if (words.length < 2 || !isShort) return all(node.body);
        return cells(
          ...words.map((part) =>
            plain(
              part && "spans" in part ? sentence(part.spans, true) : part && "text" in part ? part.text : "",
            ),
          ),
        );
      }
      case "box":
      case "grid":
      case "gallery":
      case "list":
        return all(node.body);
      case "card":
        return [
          ...heading(node.title),
          ...all(node.body),
          ...(node.note ? [{ line: "text", text: node.note } as const] : []),
        ];
      case "details":
        return [...heading(node.title), ...all(node.body)];
      case "sheet":
        return node.isOpen ? [...heading(node.title), ...all(node.body)] : [];
      case "tabs":
        return [
          ...heading(node.options[node.selected]?.label ?? ""),
          ...all(node.pages[node.selected] ?? []),
        ];
      case "badge":
        return [{ line: "text", text: node.text }];
      case "link":
        return [{ line: "text", text: node.text }];
      case "stat":
        return cells(node.label, node.value, node.note ?? "");
      case "progress":
        return [{ line: "meter", label: node.label, value: node.value, share: node.share }];
      case "chart": {
        const values = node.series.flatMap((entry) => entry.values.filter((value) => value !== null));
        const whole =
          node.type === "pie"
            ? values.reduce((total, value) => total + Math.max(0, value), 0)
            : Math.max(0, ...values.map(Math.abs));
        // A line keeps its shape on its own scale, as on the larger screen.
        const [low, high] =
          node.type === "bar" || node.type === "area" || node.type === "pie" ? [0, whole] : node.range;
        const share = (value: number) =>
          high > low ? Math.min(1, Math.max(0, (value - low) / (high - low))) : 0;
        return [
          ...heading(node.title),
          ...sampled(node, Math.max(1, Math.floor(mostPoints / node.series.length))).flatMap((index) =>
            node.series.flatMap(({ name, values: entries, texts }): Line[] => {
              const value = entries[index];
              const label = node.labels[index] ?? "";
              return typeof value === "number"
                ? [
                    {
                      line: "meter",
                      label: isNamed(node) ? `${label} ${name}` : label,
                      value: texts[index] ?? "",
                      share: share(value),
                    },
                  ]
                : [];
            }),
          ),
        ];
      }
      case "table":
        return [
          { line: "cells", cells: node.head.map(plain), isHeading: true },
          ...node.rows.map((row): Line => ({ line: "cells", cells: row.map(plain) })),
          { line: "end" },
        ];
      case "drawing": {
        const words = drawingWords(node);
        return words ? [{ line: "text", text: words }] : [];
      }
      case "image":
        return [{ line: "text", text: node.caption ?? node.label }];
      case "map":
        return [
          ...heading(node.label),
          ...node.places.flatMap(({ title, note }) => (title ? cells(title, note ?? "") : [])),
        ];
      case "scene":
        return node.label ? [{ line: "text", text: node.label }] : [];
      case "slider":
      case "stepper":
        return [
          {
            line: "meter",
            label: node.label,
            value: node.text,
            share: Math.min(1, Math.max(0, (node.value - node.low) / (node.high - node.low))),
          },
        ];
      case "picker":
      case "date":
        return cells(node.label, node.text);
      case "input":
        return cells(node.label, node.text);
      case "toggle":
        return [{ line: "mark", label: node.label, isOn: node.isOn }];
      default:
        return [];
    }
  };
  return all(root);
}

/** What to look for before the answer can show its pictures. */
export const queries = (nodes: Nodes) => [
  ...new Set([...nodes.values()].flatMap((node) => (node.kind === "image" ? [node.query] : []))),
];
