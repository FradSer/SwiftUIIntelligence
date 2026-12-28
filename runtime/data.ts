import { systemColor } from "./color.ts";
import { Element, flatten, meaning, type Placed, plainName } from "./elements.ts";
import {
  exact,
  fewPlaces,
  figure,
  gap,
  missing,
  numeric,
  places,
  placesGiven,
  usualPlaces,
} from "./format.ts";
import { charge } from "./limits.ts";
import { contentText, type Handler, Props, plainText } from "./props.ts";

// Charts and tables read the lists that a program has. Most of the time their fields need no naming.

type Row = Record<string, unknown>;

interface Field {
  key: string;
  label: string;
  color?: string;
  format?: Handler;
  shape?: string;
}

const isRecord = (value: unknown): value is Row =>
  typeof value === "object" &&
  value !== null &&
  value !== missing &&
  !Array.isArray(value) &&
  !(value instanceof Date) &&
  !(value instanceof Element);

/** The rows of any list, each as fields by name. A plain value gets its position for a name. */
function rowsOf(data: unknown): Row[] | undefined {
  if (data instanceof Map) return rowsOf(Object.fromEntries(data));
  if (isRecord(data))
    return Object.entries(data).map(([name, value]) =>
      isRecord(value) ? { name, ...value } : { name, value },
    );
  if (!Array.isArray(data)) return;
  charge(data.length);
  return data.map((row, index) =>
    isRecord(row) ? row : Array.isArray(row) ? { ...row } : { "": index + 1, value: row },
  );
}

/** Every field that some row has, in reading order. */
function keysOf(rows: Row[]) {
  const keys = new Set<string>();
  for (const row of rows.slice(0, 200)) for (const key of Object.keys(row)) keys.add(key);
  return [...keys];
}

const isMeasured = (rows: Row[], key: string) => {
  const values = rows
    .map((row) => row[key])
    .filter((value) => value !== null && value !== undefined && value !== "");
  return (
    values.length > 0 &&
    values.every(
      (value) => typeof value !== "boolean" && !(value instanceof Date) && Number.isFinite(numeric(value)),
    )
  );
};

/** A field by its name, or an object that also names it for people. */
function fieldOf(entry: unknown): Field {
  if (!isRecord(entry)) return { key: plainText(entry), label: plainText(entry) };
  const pick = (...names: string[]) =>
    names.map((name) => entry[name]).find((value) => value !== undefined && value !== null);
  const key = plainText(
    pick("key", "field", "dataKey", "datakey", "accessor", "value", "id", "name", "label", "title"),
  );
  const format = pick("format", "render", "formatter");
  return {
    key,
    label: plainText(pick("label", "title", "header", "name")) || key,
    color: systemColor(pick("color", "stroke", "fill")),
    ...(typeof format === "function" && { format: format as Handler }),
  };
}

const fieldsOf = (value: unknown): Field[] =>
  value === undefined
    ? []
    : isRecord(value) &&
        !["key", "field", "dataKey", "value", "label"].some((name) => Object.hasOwn(value, name))
      ? Object.entries(value).map(([key, label]) => ({
          ...fieldOf(isRecord(label) ? { key, ...label } : key),
          ...(typeof label === "string" && { label }),
        }))
      : (Array.isArray(value) ? value : [value]).map(fieldOf);

/** The field as the data spells it. */
function matching(field: Field, keys: string[]): Field | undefined {
  const key = keys.includes(field.key)
    ? field.key
    : keys.find((name) => plainName(name) === plainName(field.key));
  return key === undefined ? undefined : { ...field, key };
}

// Charts

export interface ChartGuide {
  axis: "x" | "y";
  value: number;
  /** Optional end of a shaded reference band (`ReferenceArea`). */
  to?: number;
  label?: string;
  color?: string;
}

export interface Chart {
  title: string;
  type: "bar" | "line" | "area" | "pie" | "point";
  labels: string[];
  /** Where the points stand, when that is a number itself. */
  at?: number[];
  series: {
    name: string;
    values: (number | null)[];
    texts: string[];
    color?: string;
    type?: "bar" | "line" | "area" | "point";
  }[];
  /** The ends of the value axis. */
  range: [number, number];
  ticks: { value: number; text: string }[];
  guides?: ChartGuide[];
  isStacked?: boolean;
  isHorizontal?: boolean;
  selected?: number;
}

const chartTypes: Record<string, Chart["type"]> = {
  area: "area",
  bar: "bar",
  bars: "bar",
  column: "bar",
  donut: "pie",
  doughnut: "pie",
  histogram: "bar",
  line: "line",
  pie: "pie",
  point: "point",
  points: "point",
  scatter: "point",
  spline: "line",
};
const mostPoints = 2_000;

/** Round steps between two values. Clock times step by seconds, minutes and hours. */
function scale(low: number, high: number, isClock: boolean) {
  const span = high - low || Math.abs(high) || 1;
  const wanted = span / 4;
  const power = 10 ** Math.floor(Math.log10(wanted));
  const clock = [
    1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1_800, 3_600, 7_200, 10_800, 21_600, 43_200, 86_400,
  ];
  const step =
    (isClock ? clock.find((entry) => entry >= wanted * 0.8) : undefined) ??
    [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((entry) => entry >= wanted * 0.8) ??
    wanted;
  const start = Math.floor(low / step + 1e-9) * step;
  const end = Math.ceil(high / step - 1e-9) * step;
  const count = Math.round((end - start) / step) || 1;
  return Array.from({ length: Math.min(count, 12) + 1 }, (_, index) =>
    Number((start + index * step).toPrecision(12)),
  );
}

/** The marks and reference guides inside a chart, as in `<Line dataKey="price" />` or `<ReferenceLine y={100} />`. */
function marksOf(props: Props, open: Parameters<typeof flatten>[2]) {
  const marks: { type: string; field: Field }[] = [];
  const rawGuides: {
    axis: "x" | "y";
    value: unknown;
    to?: unknown;
    label?: string;
    color?: string;
  }[] = [];
  let x: Field | undefined;
  for (const { value } of flatten(props.children, "", open)) {
    if (!(value instanceof Element) || typeof value.type !== "string") continue;
    const tag = plainName(value.type);
    if (tag === "referenceline" || tag === "threshold" || tag === "targetline" || tag === "goalline") {
      const label = plainText(value.props.label ?? value.props.title ?? value.props.name);
      const color = systemColor(value.props.stroke ?? value.props.color ?? value.props.fill);
      if (value.props.y !== undefined || value.props.value !== undefined)
        rawGuides.push({ axis: "y", value: value.props.y ?? value.props.value, label, color });
      else if (value.props.x !== undefined)
        rawGuides.push({ axis: "x", value: value.props.x, label, color });
      continue;
    }
    if (tag === "referencearea" || tag === "referenceband") {
      const label = plainText(value.props.label ?? value.props.title ?? value.props.name);
      const color = systemColor(value.props.fill ?? value.props.stroke ?? value.props.color);
      if (value.props.y1 !== undefined && value.props.y2 !== undefined)
        rawGuides.push({ axis: "y", value: value.props.y1, to: value.props.y2, label, color });
      else if (value.props.x1 !== undefined && value.props.x2 !== undefined)
        rawGuides.push({ axis: "x", value: value.props.x1, to: value.props.x2, label, color });
      continue;
    }
    const key = value.props.dataKey ?? value.props.y ?? value.props.field;
    if (key === undefined) continue;
    if (tag === "xaxis") x = fieldOf(key);
    else if (chartTypes[tag.replace(/mark$/, "")])
      marks.push({
        type: chartTypes[tag.replace(/mark$/, "")] ?? "bar",
        field: {
          ...fieldOf(key),
          label: plainText(value.props.name ?? key),
          color: systemColor(value.props.stroke ?? value.props.fill ?? value.props.color),
        },
      });
  }
  return { marks, x, rawGuides };
}

/** Auto-bin raw numeric samples into compact readable histogram buckets. */
function histogramBins(samples: number[], requestedBins?: number): { label: string; count: number }[] | undefined {
  const valid = samples.filter((value) => Number.isFinite(value));
  if (valid.length < 4) return;
  const low = Math.min(...valid);
  const high = Math.max(...valid);
  if (!(high > low)) return;
  const auto = Math.round(Math.log2(valid.length) + 1);
  const binCount = Math.min(12, Math.max(4, requestedBins && requestedBins > 1 ? Math.round(requestedBins) : auto));
  const rawStep = (high - low) / binCount;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const step =
    [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rawStep * 0.9) ?? rawStep;
  const start = Math.floor(low / step + 1e-9) * step;
  const end = Math.ceil(high / step - 1e-9) * step;
  const count = Math.max(1, Math.min(16, Math.round((end - start) / step)));
  const bins = Array.from({ length: count }, (_, index) => {
    const a = Number((start + index * step).toPrecision(10));
    const b = Number((start + (index + 1) * step).toPrecision(10));
    return { label: `${figure(a)}–${figure(b)}`, count: 0 };
  });
  for (const value of valid) {
    const index = Math.min(count - 1, Math.max(0, Math.floor((value - start) / step)));
    const bucket = bins[index];
    if (bucket) bucket.count++;
  }
  return bins;
}

export function chart(props: Props, open: Parameters<typeof flatten>[2]): Chart | undefined {
  const title = props.text("title", "label", "arialabel");
  const { marks, x: axis, rawGuides } = marksOf(props, open);
  let data = props.get("data", "rows", "values", "points", "series", "datasets");
  let fields = fieldsOf(props.get("y", "ykey", "ykeys", "value", "categories", "metric", "bars", "lines"));
  let position = props.has("x", "xkey", "index", "nameKey", "namekey", "category")
    ? fieldOf(props.get("x", "xkey", "index", "namekey", "category"))
    : axis;
  if (marks.length) fields = marks.map(({ field }) => field);
  const requestedType =
    props.word("type") || props.word("kind") || props.word("variant") || marks[0]?.type || "";
  const isHistogram = requestedType === "histogram" || props.tag.startsWith("histogram");
  if (isHistogram && Array.isArray(data) && data.length >= 4) {
    const rawNumbers = data.every((entry) => typeof entry === "number" && Number.isFinite(entry))
      ? (data as number[])
      : !position && fields.length <= 1 && data.every(isRecord)
        ? (() => {
            const sampleRows = data as Row[];
            const rowKeys = keysOf(sampleRows);
            const explicitField = fields[0] ? matching(fields[0], rowKeys) : undefined;
            const targetKey =
              explicitField?.key ??
              (!fields.length ? rowKeys.find((key) => isMeasured(sampleRows, key)) : undefined);
            if (!targetKey || !isMeasured(sampleRows, targetKey)) return undefined;
            return explicitField || !rowKeys.some((key) => key !== targetKey && !isMeasured(sampleRows, key))
              ? sampleRows.map((row) => numeric(row[targetKey]))
              : undefined;
          })()
        : undefined;
    const binned = rawNumbers && histogramBins(rawNumbers, props.number("bins", 0));
    if (binned) {
      data = binned;
      position = { key: "label", label: "Bin" };
      fields = [{ key: "count", label: title || "Count" }];
    }
  }
  // Lists of values that each belong to one series, with their labels on the side.
  const sets = [props.get("series", "datasets"), data].find(
    (list): list is Row[] =>
      Array.isArray(list) &&
      list.length > 0 &&
      list.every((entry) => isRecord(entry) && Array.isArray(entry.data ?? entry.values)),
  );
  const labels = props.get("labels", "categories");
  if (sets) {
    const lists = sets.map((entry) => (entry.data ?? entry.values) as unknown[]);
    const names = sets.map((entry, index) => plainText(entry.label ?? entry.name) || String(index + 1));
    const count = Math.max(...lists.map((list) => list.length));
    charge(count * sets.length);
    const nameOf = (index: number) => {
      const first = lists[0]?.[index];
      return Array.isArray(labels) ? labels[index] : isRecord(first) ? first.x : index + 1;
    };
    data = Array.from({ length: count }, (_, index) =>
      Object.fromEntries([
        ["x", nameOf(index)],
        ...lists.map((list, series) => [
          `y${series}`,
          isRecord(list[index]) ? (list[index] as Row).y : list[index],
        ]),
      ]),
    );
    position = { key: "x", label: "x" };
    fields = names.map((label, series) => ({
      key: `y${series}`,
      label,
      color: systemColor(sets[series]?.color ?? sets[series]?.borderColor),
    }));
  } else if (Array.isArray(labels) && Array.isArray(data) && !data.some(isRecord)) {
    data = data.map((value, index) => ({ x: labels[index], value }));
    position = { key: "x", label: "x" };
    fields = [];
  }
  const rows = rowsOf(data);
  if (!rows) return;
  if (rows.length > mostPoints) charge(Number.POSITIVE_INFINITY);
  const keys = keysOf(rows);
  const usual = keys.filter((key) => key !== "id" && key !== "key");
  const known = position && matching(position, keys);
  const wanted = fields.flatMap((field) => matching(field, keys) ?? []);
  const isGuess = !known && !wanted.length;
  const label =
    known?.key ??
    usual.find((key) => !wanted.some((field) => field.key === key) && !isMeasured(rows, key)) ??
    usual[0] ??
    "";
  let measured = wanted;
  if (!fields.length || isGuess)
    measured = usual
      .filter((key) => key !== label && isMeasured(rows, key))
      .map((key) => ({ key, label: key }));
  const colors = props.get("colors", "color");
  const palette = (Array.isArray(colors) ? colors : [colors]).map(systemColor);
  charge(rows.length * measured.length);
  const read = (value: number) => figure(value);
  const series = measured
    .map((field, index) => {
      const values = rows.map((row) => {
        const value = row[field.key];
        const amount = numeric(value);
        return value === null || value === undefined || !Number.isFinite(amount) ? null : amount;
      });
      const type = marks[index]?.type as Chart["type"] | undefined;
      return {
        name: field.label === "value" && field.key === "value" ? title || "value" : field.label,
        values,
        texts: values.map((value) => (value === null ? "" : props.amount(value, read))),
        color: field.color ?? palette[index],
        ...(type && type !== "pie" && { type }),
      };
    })
    .filter(({ values }) => values.some((value) => value !== null));
  const [tagged] = Object.entries(chartTypes).find(([name]) => props.tag.startsWith(name)) ?? [];
  let type =
    chartTypes[
      props.word("type") || props.word("kind") || props.word("variant") || marks[0]?.type || tagged || ""
    ] ?? (props.tag === "sparkline" ? "line" : "bar");
  // One pie can show a single series in the seven distinct system colors.
  if (type === "pie" && (series.length > 1 || rows.length > 7)) type = "bar";
  const positions = rows.map((row) => row[label]);
  const isContinuous =
    (type === "line" || type === "area" || type === "point") &&
    positions.length > 1 &&
    positions.every((value) => typeof value === "number" && Number.isFinite(value));
  const isStacked = props.flag("stacked", "stack") || props.word("mode") === "stacked";
  const all = series.flatMap(({ values }) => values.filter((value) => value !== null));
  // Bars and areas start at zero, even when the first series is a line.
  const barsAndAreas = series.filter((entry) => /^(?:bar|area)$/.test(entry.type ?? type));
  if (barsAndAreas.length) all.push(0);
  if (isStacked && barsAndAreas.length)
    for (const index of rows.keys())
      for (const side of [Math.max, Math.min])
        all.push(barsAndAreas.reduce((total, { values }) => total + side(0, values[index] ?? 0), 0));
  const formattedLabels = positions.map((value) =>
    plainText(props.handler("formatlabel", "formatx", "labelformatter")?.(value) ?? value),
  );
  const propGuides: typeof rawGuides = [];
  const singleRef = props.get("reference", "referenceline", "goal", "target", "threshold");
  if (singleRef !== undefined) {
    if (isRecord(singleRef))
      propGuides.push({
        axis: singleRef.axis === "x" ? "x" : "y",
        value: singleRef.value ?? singleRef.y ?? singleRef.x,
        ...(singleRef.to !== undefined && { to: singleRef.to }),
        label: plainText(singleRef.label ?? singleRef.title ?? singleRef.name),
        color: systemColor(singleRef.color ?? singleRef.stroke ?? singleRef.fill),
      });
    else propGuides.push({ axis: "y", value: singleRef, label: props.text("targetlabel", "goallabel") });
  }
  const listRefs = props.get("referencelines", "references", "guides");
  if (Array.isArray(listRefs)) {
    for (const entry of listRefs.slice(0, 12)) {
      if (isRecord(entry)) {
        const isX = entry.axis === "x" || (entry.y === undefined && entry.value === undefined && entry.x !== undefined);
        propGuides.push({
          axis: isX ? "x" : "y",
          value: isX ? (entry.x ?? entry.x1 ?? entry.value) : (entry.y ?? entry.y1 ?? entry.value),
          ...((entry.to !== undefined || entry.y2 !== undefined || entry.x2 !== undefined) && {
            to: entry.to ?? (isX ? entry.x2 : entry.y2),
          }),
          label: plainText(entry.label ?? entry.title ?? entry.name),
          color: systemColor(entry.color ?? entry.stroke ?? entry.fill),
        });
      } else {
        propGuides.push({ axis: "y", value: entry });
      }
    }
  }
  const resolveX = (raw: unknown): number | undefined => {
    if (isContinuous && typeof raw === "number" && Number.isFinite(raw)) return raw;
    const text = plainText(raw);
    const index = formattedLabels.indexOf(text);
    if (index >= 0) return isContinuous ? (positions[index] as number) : index;
    const rawIndex = positions.findIndex((value) => plainText(value) === text);
    if (rawIndex >= 0) return isContinuous ? (positions[rawIndex] as number) : rawIndex;
    const parsed = numeric(raw);
    if (!Number.isFinite(parsed)) return undefined;
    if (isContinuous) return parsed;
    const rounded = Math.round(parsed);
    return rounded >= 0 && rounded < positions.length ? rounded || 0 : undefined;
  };
  const guides: ChartGuide[] = [...rawGuides, ...propGuides].flatMap((entry): ChartGuide[] => {
    const start = entry.axis === "x" ? resolveX(entry.value) : numeric(entry.value);
    if (start === undefined || !Number.isFinite(start)) return [];
    const end =
      entry.to === undefined ? undefined : entry.axis === "x" ? resolveX(entry.to) : numeric(entry.to);
    const hasEnd = end !== undefined && Number.isFinite(end);
    return [
      {
        axis: entry.axis,
        value: hasEnd ? Math.min(start, end) : start,
        ...(hasEnd && Math.max(start, end) !== Math.min(start, end) && { to: Math.max(start, end) }),
        ...(entry.label && { label: entry.label }),
        ...(entry.color && { color: entry.color }),
      },
    ];
  });
  for (const guide of guides) {
    if (guide.axis === "y") {
      all.push(guide.value);
      if (guide.to !== undefined) all.push(guide.to);
    }
  }
  let low = all.reduce((least, value) => Math.min(least, value), Number.POSITIVE_INFINITY);
  let high = all.reduce((most, value) => Math.max(most, value), Number.NEGATIVE_INFINITY);
  // A line shows a change, which a far zero would flatten.
  if (low > high || (low > 0 && low < (high - low) * 1.5)) low = Math.min(0, low);
  low = props.number("min", low);
  high = props.number("max", high);
  const isClock = !!props.handler("format", "formatter") && /\d:\d\d/.test(props.amount(low, read));
  const ticks =
    series.length && Number.isFinite(low) && Number.isFinite(high) ? scale(low, high, isClock) : [];
  const chosen = props.get("selected", "selectedindex", "highlight", "active");
  const selected =
    typeof chosen === "number"
      ? chosen
      : positions.findIndex((value) => chosen !== undefined && plainText(value) === plainText(chosen));
  return {
    title,
    type,
    labels: formattedLabels,
    ...(isContinuous && { at: positions as number[] }),
    series,
    range: [ticks[0] ?? 0, ticks.at(-1) ?? 1],
    ticks: ticks.map((value) => ({ value, text: props.amount(value, read) })),
    ...(guides.length && { guides }),
    ...(isStacked && { isStacked }),
    ...((props.flag("horizontal") ||
      props.word("orientation") === "horizontal" ||
      props.word("layout") === "vertical") &&
      type === "bar" && { isHorizontal: true }),
    ...(rows[selected] && { selected }),
  };
}

// Tables

/** Non-interactive native mark preserved inside a table cell (e.g. `<badge>`, `<progress>`, `<icon>`). */
export type CellMark =
  | { kind: "badge"; text: string; color?: string; icon?: string }
  | { kind: "progress"; value: string; share: number; color?: string }
  | { kind: "icon"; name: string; color?: string; label?: string };

export interface Table {
  head: string[];
  rows: string[][];
  /** The side that each column keeps to. */
  sides: ("start" | "center" | "end")[];
  marks?: (CellMark | null)[][];
  sortValues?: (number | null)[][];
  sortable?: boolean;
  searchable?: boolean;
  selected?: number;
}

const mostCells = 6_000;

/** Numbers of one column with alike decimals. */
function cells(values: unknown[]): string[] {
  const enough = Math.max(usualPlaces, ...values.map(placesGiven));
  // A longer number is a result. Rounding it rounds the other results of its column, which then read alike.
  const hasResults = values.some((value) => typeof value === "number" && places(value) > enough);
  const most = hasResults && enough === usualPlaces ? fewPlaces : enough;
  return values.map((value) =>
    typeof value === "number"
      ? // Small numbers may be years or ranks, so only long ones are grouped.
        Number.isFinite(value)
        ? exact(value, Math.max(most, placesGiven(value)), Math.abs(value) >= 10_000)
        : gap
      : typeof value === "boolean"
        ? value
          ? "✓"
          : "✗"
        : contentText(value),
  );
}

const sideOf = (value: unknown) => {
  const side = plainText(value).toLowerCase();
  return side === "right" || side === "end" ? "end" : side === "center" ? "center" : undefined;
};

export interface TableLine {
  path: string;
  cells: Placed[][];
  isHead: boolean;
}

/** The lines of a table that a program writes out, with what stands in their cells. */
export const tableLines = (
  content: unknown,
  path: string,
  open: Parameters<typeof flatten>[2],
  isHead = false,
): TableLine[] =>
  flatten(content, path, open).flatMap(({ value, path: at }) => {
    if (!(value instanceof Element)) return [];
    const kind = meaning(String(value.type));
    if (kind === "rows")
      return tableLines(value.children, at, open, isHead || plainName(String(value.type)) === "thead");
    if (kind !== "cells") return [];
    const cells = flatten(value.children, at, open).filter(({ value: cell }) => cell instanceof Element);
    const isTop =
      isHead || cells.every(({ value: cell }) => /^th$|head/i.test(String((cell as Element).type)));
    return {
      path: at,
      cells: cells.map(({ value: cell, path: place }) => flatten((cell as Element).children, place, open)),
      isHead: isTop,
    };
  });

export const wordsOf = (cell: Placed[]) => contentText(cell.map(({ value }) => value)).trim();

/** Extract a single non-interactive visual mark (`<badge>`, `<progress>`, `<icon>`) from a table cell. */
function markOf(value: unknown): CellMark | null {
  const list = Array.isArray(value) ? value : [value];
  const meaningful = list.filter((entry) => entry instanceof Element || plainText(entry).trim() !== "");
  if (meaningful.length !== 1 || !(meaningful[0] instanceof Element)) return null;
  const element = meaningful[0];
  const kind = meaning(String(element.type));
  const props = new Props(element);
  if (kind === "badge") {
    const text = props.text("text", "label", "value") || contentText(props.children).trim();
    if (!text) return null;
    const color = props.color("color", "tone", "variant", "background", "status", "intent");
    const icon = typeof props.get("icon") === "string" ? props.text("icon") : undefined;
    return {
      kind: "badge",
      text,
      ...(color && !/^(?:primary|clear|surface)$/.test(color) && { color }),
      ...(icon && { icon }),
    };
  }
  if (kind === "progress") {
    const amount = numeric(props.get("value", "progress", "percent", "current") ?? Number.NaN);
    if (!Number.isFinite(amount)) return null;
    const unit = props.text("unit");
    const whole = props.number("max", props.number("total", unit !== "%" && amount <= 1 ? 1 : 100));
    const share = Math.min(1, Math.max(0, amount / whole)) || 0;
    const text = !unit || unit === "%" ? `${figure(share * 100, 0)}%` : `${figure(amount)} / ${figure(whole)}`;
    const color = props.color("color", "tone");
    return { kind: "progress", value: text, share, ...(color && color !== "primary" && { color }) };
  }
  if (kind === "icon") {
    const name = props.text("name", "icon", "symbol") || contentText(props.children).trim();
    if (!name) return null;
    const color = props.color("color", "tone");
    const label = props.text("label", "arialabel", "title");
    return {
      kind: "icon",
      name,
      ...(color && color !== "primary" && { color }),
      ...(label && { label }),
    };
  }
  return null;
}

const markText = (mark: CellMark) =>
  mark.kind === "badge" ? mark.text : mark.kind === "progress" ? mark.value : (mark.label ?? "");

export function table(props: Props, open: Parameters<typeof flatten>[2]): Table | undefined {
  const given = props.get("data", "rows", "items");
  const wanted = props.get("columns", "headers", "head", "header", "fields");
  const lines = given === undefined ? tableLines(props.children, "", open) : [];
  if (lines.length) {
    const head = lines[0]?.isHead
      ? (lines.shift()?.cells.map(wordsOf) ?? [])
      : fieldsOf(wanted).map(({ label }) => label);
    const count = Math.max(head.length, ...lines.map((line) => line.cells.length));
    const marks = lines.map((line) =>
      Array.from({ length: count }, (_, index) => {
        const cell = line.cells[index];
        return cell ? markOf(cell.map(({ value }) => value)) : null;
      }),
    );
    return laidOut(
      Array.from({ length: count }, (_, index) => plainText(head[index])),
      lines.map((line, rowIndex) =>
        Array.from({ length: count }, (_, index) => {
          const mark = marks[rowIndex]?.[index];
          return mark ? markText(mark) : line.cells[index] ? wordsOf(line.cells[index]) : "";
        }),
      ),
      props,
      [],
      marks,
    );
  }
  const rows = rowsOf(given);
  if (!rows) return;
  const keys = keysOf(rows);
  const isList = Array.isArray(given) && given.some(Array.isArray);
  const fields = fieldsOf(wanted);
  if (isList || !fields.length) {
    const labels = fields.length ? fields.map(({ label }) => label) : isList ? [] : keys;
    const count = Math.max(
      labels.length,
      isList ? Math.max(0, ...(given as unknown[]).map((row) => (Array.isArray(row) ? row.length : 1))) : 0,
    );
    const columns = Array.from({ length: count }, (_, index) => ({
      key: isList ? String(index) : (keys[index] ?? ""),
      label: labels[index] ?? "",
      format: fields[index]?.format,
    }));
    const raw = rowCells(rows, columns);
    const sourceValues = props.flag("sortable", "sort")
      ? rows.map((row) => columns.map(({ key }) => row[key]))
      : undefined;
    const marks = raw.map((row) => row.map(markOf));
    return laidOut(
      columns.map(({ label }) => label),
      raw.map((row, rowIndex) =>
        row.map((cell, colIndex) => {
          const mark = marks[rowIndex]?.[colIndex];
          return mark ? markText(mark) : cell;
        }),
      ),
      props,
      fieldSides(wanted),
      marks,
      sourceValues,
    );
  }
  const found = fields.map((field) => matching(field, keys));
  // Names that the data knows none of describe nothing in it.
  const columns =
    rows.length && !found.some(Boolean) && !fields.some(({ format }) => format)
      ? fields.length === keys.length
        ? keys.map((key, index) => ({ key, label: fields[index]?.label ?? key }))
        : keys.map((key) => ({ key, label: key }))
      : fields.map((field, index) => found[index] ?? field);
  const raw = rowCells(rows, columns);
  const sourceValues = props.flag("sortable", "sort")
    ? rows.map((row) => columns.map(({ key }) => row[key]))
    : undefined;
  const marks = raw.map((row) => row.map(markOf));
  return laidOut(
    columns.map(({ label }) => label),
    raw.map((row, rowIndex) =>
      row.map((cell, colIndex) => {
        const mark = marks[rowIndex]?.[colIndex];
        return mark ? markText(mark) : cell;
      }),
    ),
    props,
    fieldSides(wanted),
    marks,
    sourceValues,
  );
}

const fieldSides = (wanted: unknown) =>
  (Array.isArray(wanted) ? wanted : []).map((entry) => (isRecord(entry) ? sideOf(entry.align) : undefined));

const rowCells = (rows: Row[], columns: Pick<Field, "key" | "format">[]) => {
  charge(rows.length * columns.length);
  return rows.map((row) => columns.map(({ key, format }) => (format ? format(row[key], row) : row[key])));
};

const sortValueOf = (
  raw: unknown,
  mark: CellMark | null | undefined,
  source?: unknown,
): number | null => {
  if (mark?.kind === "progress") return Number.isFinite(mark.share) ? mark.share : null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof source === "number") return Number.isFinite(source) ? source : null;
  if (typeof raw === "string") {
    const stripped = raw
      .trim()
      .replace(/^([-\u2212+]?)\s*[$€£¥]\s*/, "$1")
      .replace(/\s*%$/, "");
    const parsed = numeric(stripped);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

function laidOut(
  head: string[],
  rows: unknown[][],
  props: Props,
  sides: (string | undefined)[],
  marks?: (CellMark | null)[][],
  sourceValues?: unknown[][],
): Table {
  if (rows.length * head.length > mostCells) charge(Number.POSITIVE_INFINITY);
  const aligned = props.get("align", "alignments");
  const columns = head.map((_, index) => cells(rows.map((row) => row[index])));
  const chosen = props.get("selected", "selectedindex", "highlight");
  const hasMarks = marks?.some((row) => row.some((mark) => mark !== null)) ?? false;
  const sortable = props.flag("sortable", "sort");
  const searchable = props.flag("searchable", "filterable", "search");
  const sortValues = sortable
    ? rows.map((row, rowIndex) =>
        head.map((_, colIndex) =>
          sortValueOf(row[colIndex], marks?.[rowIndex]?.[colIndex], sourceValues?.[rowIndex]?.[colIndex]),
        ),
      )
    : undefined;
  const hasSortValues = sortValues?.some((row) => row.some((value) => value !== null)) ?? false;
  return {
    head,
    rows: rows.map((_, row) => columns.map((column) => column[row] ?? "")),
    sides: head.map((_, index) => {
      const side = (sides[index] ?? (Array.isArray(aligned) ? sideOf(aligned[index]) : undefined)) as
        | Table["sides"][number]
        | undefined;
      const values = rows
        .map((row) => row[index])
        .filter((value) => value !== null && value !== undefined && value !== "");
      return side ?? (values.length && values.every((value) => typeof value === "number") ? "end" : "start");
    }),
    ...(hasMarks && marks && { marks }),
    ...(hasSortValues && sortValues && { sortValues }),
    ...(sortable && { sortable }),
    ...(searchable && { searchable }),
    ...(typeof chosen === "number" && rows[chosen] && { selected: chosen }),
  };
}
