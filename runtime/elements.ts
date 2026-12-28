import { missing, shown } from "./format.ts";
import { charge, longest } from "./limits.ts";
import { components } from "./names.ts";

export type Component = (props: Record<string, unknown>) => unknown;

/** What a tag stands for until it is drawn. */
export class Element {
  readonly type: string | Component;
  readonly props: Record<string, unknown>;
  readonly children: unknown[];

  constructor(
    type: string | Component,
    props: Record<string, unknown> | null | undefined,
    children: unknown[],
  ) {
    this.type = type;
    this.props = props ?? {};
    this.children = children;
  }
}

/** The name of a tag or attribute, however a library spells it: `ListItem`, `list-item` or `List.Item`. */
export const plainName = (name: string) => name.replace(/[-_:.]/g, "").toLowerCase();

const synonyms: Record<string, string> = {
  a: "link",
  accordion: "details",
  accordionitem: "details",
  alert: "card",
  alertdialog: "sheet",
  article: "box",
  asyncimage: "image",
  audio: "none",
  avatar: "image",
  banner: "card",
  bento: "grid",
  bentogrid: "grid",
  barchart: "chart",
  areachart: "chart",
  linechart: "chart",
  piechart: "chart",
  scatterchart: "chart",
  scatterplot: "chart",
  graph: "chart",
  plot: "chart",
  sparkline: "chart",
  b: "strong",
  bold: "strong",
  bottomsheet: "sheet",
  breadcrumb: "text",
  breadcrumbs: "row",
  buttongroup: "row",
  callout: "card",
  canvas: "scene",
  canvas3d: "scene",
  carousel: "gallery",
  center: "box",
  chartcontainer: "box",
  chartwrapper: "box",
  checkbox: "toggle",
  checklist: "list",
  chip: "badge",
  chipgroup: "row",
  code: "code",
  collapsible: "details",
  column: "box",
  columns: "row",
  combobox: "picker",
  container: "box",
  descriptionlist: "list",
  dl: "list",
  emptystate: "card",
  errorboundary: "box",
  infocard: "card",
  kpigrid: "grid",
  layout: "box",
  metriccard: "card",
  page: "box",
  responsivecontainer: "box",
  snackbar: "card",
  statcard: "card",
  statgroup: "row",
  step: "item",
  stepitem: "item",
  steps: "list",
  suspense: "box",
  taglist: "row",
  timeline: "list",
  timelineitem: "item",
  toast: "card",
  todolist: "list",
  toolbar: "row",
  wrapper: "box",
  datatable: "table",
  dateinput: "date",
  datepicker: "date",
  datetimepicker: "date",
  dialog: "sheet",
  disclosure: "details",
  div: "box",
  drawer: "sheet",
  dropdown: "picker",
  dropdownmenu: "menu",
  entity: "span",
  expander: "details",
  fieldset: "card",
  figure: "box",
  figcaption: "caption",
  flex: "row",
  flexbox: "row",
  footer: "box",
  gauge: "progress",
  griditem: "item",
  group: "box",
  h1: "title",
  h2: "title",
  h3: "title",
  h4: "title",
  h5: "title",
  h6: "title",
  header: "box",
  heading: "title",
  hr: "divider",
  hstack: "row",
  i: "em",
  image: "image",
  img: "image",
  inline: "row",
  italic: "em",
  kbd: "code",
  kpi: "stat",
  label: "text",
  li: "item",
  listitem: "item",
  main: "box",
  meter: "progress",
  metric: "stat",
  modal: "sheet",
  nav: "row",
  numberinput: "input",
  ol: "list",
  option: "option",
  orderedlist: "list",
  p: "text",
  panel: "card",
  paragraph: "text",
  photo: "image",
  picture: "image",
  popup: "popover",
  progressbar: "progress",
  progressring: "progress",
  radio: "picker",
  radiogroup: "picker",
  range: "slider",
  rangeslider: "slider",
  scene3d: "scene",
  script: "nothing",
  scrollarea: "box",
  scrollview: "box",
  searchfield: "input",
  section: "box",
  segmented: "picker",
  segmentedcontrol: "picker",
  select: "picker",
  separator: "divider",
  small: "caption",
  smallcaps: "caption",
  spacer: "spacer",
  stack: "box",
  statistic: "stat",
  strike: "del",
  style: "nothing",
  s: "del",
  subtitle: "caption",
  summary: "summary",
  surface: "card",
  switch: "toggle",
  tag: "badge",
  tabgroup: "tabs",
  tablebody: "rows",
  tablefooter: "rows",
  tableheader: "rows",
  tablerow: "cells",
  tablist: "tabs",
  tabpanel: "tab",
  tabscontent: "tab",
  tbody: "rows",
  textarea: "input",
  textfield: "input",
  textinput: "input",
  tfoot: "rows",
  thead: "rows",
  tile: "card",
  toggleswitch: "toggle",
  tooltip: "popover",
  tr: "cells",
  ul: "list",
  underline: "u",
  unorderedlist: "list",
  video: "none",
  view: "box",
  vstack: "box",
};

/** What the parts of a component are, which libraries name after it, as in `CardTitle`. */
const partNames: Record<string, string> = {
  body: "box",
  button: "button",
  content: "box",
  description: "caption",
  footer: "box",
  group: "box",
  header: "box",
  heading: "title",
  image: "image",
  item: "item",
  label: "text",
  separator: "divider",
  text: "text",
  title: "title",
};

/** The component that a tag means here. */
export function meaning(type: string) {
  const name = plainName(type);
  if (Object.hasOwn(synonyms, name)) return synonyms[name] ?? name;
  const [, part = ""] = /^(?:[A-Z][a-z]+)+([A-Z][a-z]+)$/.exec(type) ?? [];
  const last = part.toLowerCase();
  return Object.hasOwn(partNames, last) && !known.has(name) ? (partNames[last] ?? name) : name;
}
const known: ReadonlySet<string> = new Set(components);

/** Whether a tag has a meaning here at all. */
export const isKnown = (type: string) => known.has(meaning(type));

/** Whether a tag stands inside a sentence. */
export const isInline = (type: string) => inlineTags.has(meaning(type));
const inlineTags = new Set(
  "strong em u del ins mark code sub sup br span badge icon link caption text".split(" "),
);

export interface Placed {
  value: string | Element;
  /** Where the value stands, which stays the same while others come and go. */
  path: string;
}

/** The values that programs leave out of what they show. */
const isNothing = (value: unknown) => value === null || value === undefined || typeof value === "boolean";

const { replace } = String.prototype;
const escapeUnit = (unit: string) => `%${unit.charCodeAt(0).toString(16).padStart(4, "0")}`;

/** Keep a key in one path segment. ASCII escapes also keep canonically equivalent strings distinct in Swift. */
function keyStep(key: unknown) {
  // A number used for identity must not be rounded for display.
  const text = typeof key === "number" ? String(key) : shown(key);
  return `:${replace.call(text, /[^\w-]/g, escapeUnit)}`;
}

/** Take lists, fragments and the program's own components apart, down to texts and known tags. */
export function flatten(
  content: unknown,
  path: string,
  open: (element: Element, path: string) => unknown,
  into: Placed[] = [],
): Placed[] {
  // A long key can occur in every descendant. Charge for the whole path instead of truncating it.
  charge(path.length > longest ? Number.POSITIVE_INFINITY : path.length + 1);
  if (isNothing(content)) return into;
  if (Array.isArray(content)) {
    for (const [index, entry] of content.entries()) {
      const key = entry instanceof Element ? entry.props.key : undefined;
      const step = isNothing(key) ? String(index) : keyStep(key);
      flatten(entry, path ? `${path}.${step}` : step, open, into);
    }
  } else if (content instanceof Element) {
    const { type, children } = content;
    if (typeof type === "function") {
      // The name tells two components apart that take turns in one place.
      const inner = `${path}/${type.name}`;
      flatten(open(content, inner), inner, open, into);
    } else if (["", "fragment", "reactfragment", "none"].includes(meaning(type)))
      flatten(children, path, open, into);
    else if (meaning(type) !== "nothing") into.push({ value: content, path });
  } else {
    const isPlain = typeof content !== "object" || content instanceof Date || content === missing;
    const text = isPlain ? shown(content) : "";
    if (text) into.push({ value: text, path });
  }
  return into;
}
