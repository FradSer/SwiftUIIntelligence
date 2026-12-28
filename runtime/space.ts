import { paint, systemColor } from "./color.ts";
import { Element, flatten, plainName } from "./elements.ts";
import { numeric } from "./format.ts";
import { charge } from "./limits.ts";
import type { Node, Place, Solid } from "./nodes.ts";
import { contentText, type Handler, Props, plainText } from "./props.ts";

// Maps and scenes. The host has the places and the solids of its own system draw both.

type Open = Parameters<typeof flatten>[2];

const most = 500;
/** The attributes that can hold the places of a map. */
export const placed = ["markers", "places", "points", "locations", "pins", "data"];

/** Latitude and longitude, however the program writes them. */
function pointOf(value: unknown): [number, number] | undefined {
  const fields = (typeof value === "object" && value ? value : {}) as Record<string, unknown>;
  const inner =
    fields.at ??
    fields.position ??
    fields.coordinates ??
    fields.coordinate ??
    fields.location ??
    fields.center;
  if (inner !== undefined && !Array.isArray(value)) return pointOf(inner);
  const pair = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [fields.lat ?? fields.latitude, fields.lng ?? fields.lon ?? fields.long ?? fields.longitude];
  const [latitude = Number.NaN, longitude = Number.NaN] = pair.map(numeric);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? [latitude, longitude] : undefined;
}

const pathOf = (value: unknown) =>
  Array.isArray(value) ? value.flatMap((entry) => [pointOf(entry)].filter((point) => !!point)) : [];

export function map(props: Props, open: Open, taps: Map<string, Handler>): Node | undefined {
  const places: Place[] = [];
  const path = pathOf(props.get("route", "path", "polyline", "line"));
  const add = (fields: Record<string, unknown>, words: string) => {
    const at = pointOf(fields);
    if (!at) return;
    const read = new Props(new Element("marker", fields, []));
    const act = read.handler("onclick", "ontap", "onpress");
    const [color, icon, note] = [
      systemColor(read.get("color")),
      read.text("icon"),
      read.text("note", "description", "subtitle", "address"),
    ];
    places.push({
      at,
      title: read.text("title", "label", "name") || words,
      ...(note && { note }),
      ...(color && { color }),
      ...(icon && { icon }),
      ...((act || select) && { canTap: true }),
    });
    const position = places.length - 1;
    if (act || select) taps.set(String(position), () => (act ? act() : select?.(position, fields)));
  };
  const select = props.handler("onselect", "onchange", "onmarkerclick");
  const given = props.get(...placed);
  if (Array.isArray(given))
    for (const entry of given)
      add(
        Array.isArray(entry)
          ? { position: entry }
          : ((typeof entry === "object" && entry ? entry : {}) as Record<string, unknown>),
        "",
      );
  for (const { value } of flatten(props.children, "", open)) {
    if (!(value instanceof Element)) continue;
    const tag = plainName(String(value.type));
    if (/line|route|path/.test(tag))
      path.push(
        ...pathOf(value.props.positions ?? value.props.points ?? value.props.coordinates ?? value.props.path),
      );
    else add(value.props, contentText(value.children).trim());
  }
  if (places.length + path.length > most * 4) charge(Number.POSITIVE_INFINITY);
  const center =
    pointOf(props.get("center", "coordinates", "position")) ??
    pointOf({ lat: props.get("lat", "latitude"), lng: props.get("lng", "lon", "longitude") });
  if (!places.length && !path.length && !center) return;
  const zoom = props.number("zoom", Number.NaN);
  const reach = Number.isFinite(zoom)
    ? (40_075 * Math.cos(((center ?? places[0]?.at ?? [0, 0])[0] * Math.PI) / 180)) /
      2 ** Math.min(20, Math.max(1, zoom))
    : props.number("span", props.number("radius", 0) * 2);
  return {
    kind: "map",
    label: props.text("label", "title", "arialabel"),
    places,
    ...(path.length > 1 && { path }),
    ...(center && { center }),
    ...(reach > 0 && { reach }),
  };
}

const solids: Record<string, Solid["solid"]> = {
  ball: "sphere",
  box: "box",
  cone: "cone",
  cube: "box",
  cylinder: "cylinder",
  dodecahedron: "sphere",
  floor: "plane",
  ground: "plane",
  icosahedron: "sphere",
  plane: "plane",
  ring: "ring",
  roundedbox: "box",
  sphere: "sphere",
  text: "text",
  text3d: "text",
  torus: "ring",
};
const solidOf = (tag: string) =>
  solids[tag.replace(/(?:buffer)?geometry$/, "")] ?? solids[tag.replace(/(?:3d|mesh)$/, "")];

const vector = (value: unknown, fallback: number): number[] => {
  const list = Array.isArray(value) ? value : [];
  if (typeof value === "number") return [value, value, value];
  if (typeof value === "object" && value && !list.length)
    return ["x", "y", "z"].map((name) => numeric((value as Record<string, unknown>)[name] ?? fallback) || 0);
  return [0, 1, 2].map((index) => {
    const part = numeric(list[index] ?? fallback);
    return Number.isFinite(part) ? Math.min(1e5, Math.max(-1e5, part)) : fallback;
  });
};

/** The measures of a solid from its own names, or from the arguments that a 3D library gives it. */
function sizeOf(solid: Solid["solid"], props: Props): number[] {
  const given = props.get("args", "size", "dimensions");
  const list = (Array.isArray(given) ? given : given === undefined ? [] : [given]).map(
    (value) => Math.abs(numeric(value)) || 0,
  );
  const [first, second, third] = list;
  const radius = props.number(
    "radius",
    props.number("r", first ?? (solid === "cylinder" || solid === "cone" ? 0.5 : 1)),
  );
  switch (solid) {
    case "sphere":
      return [radius];
    case "cylinder":
      return [radius, props.number("height", (list.length > 2 ? third : second) ?? 1)];
    case "cone":
      return [radius, props.number("height", second ?? 1)];
    case "ring":
      return [radius, props.number("tube", props.number("thickness", second ?? radius / 4))];
    case "text":
      return [props.number("fontsize", first ?? 0.5)];
    case "plane":
      return [props.number("width", first ?? 1), props.number("height", second ?? first ?? 1)];
    default:
      return [
        props.number("width", first ?? 1),
        props.number("height", second ?? first ?? 1),
        props.number("depth", third ?? first ?? 1),
      ];
  }
}

export function scene(props: Props, open: Open, taps: Map<string, Handler>): Node | undefined {
  let count = 0;
  const given = props.get("camera") as { position?: unknown; x?: unknown } | undefined;
  let camera =
    given?.position ??
    (Array.isArray(given) || given?.x !== undefined ? given : props.get("cameraposition", "eye"));
  const read = (content: unknown, path: string): Solid[] =>
    flatten(content, path, open).flatMap(({ value, path: id }): Solid[] => {
      if (!(value instanceof Element)) return [];
      const at = new Props(value);
      const tag = at.tag;
      if (/camera$/.test(tag)) camera ??= at.get("position");
      const parts = flatten(at.children, "", open).flatMap(({ value: part }) =>
        part instanceof Element ? [part] : [],
      );
      // A mesh names its form and its surface with a tag each.
      const form = tag === "mesh" ? parts.find((part) => solidOf(plainName(String(part.type)))) : undefined;
      const surface = parts.find((part) => /material$/.test(plainName(String(part.type))));
      const solid =
        tag === "group" || tag === "object3d"
          ? "group"
          : tag === "mesh"
            ? form
              ? solidOf(plainName(String(form.type)))
              : "group"
            : solidOf(tag);
      if (!solid) return [];
      if (++count > most) charge(Number.POSITIVE_INFINITY);
      const look = surface ? new Props(surface) : at;
      const color = paint(look.get("color") ?? at.get("color"));
      const glow = look.get("emissive", "glow");
      const opacity = look.number("opacity", 1);
      const metal = look.number("metalness", look.flag("shiny", "metallic") ? 1 : 0);
      const act = at.handler("onclick", "ontap", "onpress");
      if (act) taps.set(id, act);
      const spin = at.get("spin", "rotationspeed");
      const inner = read(
        at.children.filter((child) => child !== form && child !== surface),
        id,
      );
      const words = solid === "text" ? at.text("text", "value") || contentText(at.children).trim() : "";
      if (solid === "text" && !words) return [];
      return [
        {
          id,
          solid,
          size: solid === "group" ? [] : sizeOf(solid, form ? new Props(form) : at),
          at: vector(at.get("position", "at"), 0),
          turn: vector(at.get("rotation"), 0),
          scale: vector(at.get("scale"), 1),
          ...(color && { color }),
          ...(words && { text: words }),
          ...(metal > 0.4 && { isShiny: true }),
          ...(!!glow && !/^(?:black|#0{3,8})$/.test(plainText(glow)) && { isGlowing: true }),
          ...(opacity < 1 && { opacity: Math.max(0, opacity) }),
          ...(spin !== undefined && { spin: typeof spin === "number" ? [0, spin, 0] : vector(spin, 0) }),
          ...(act && { canTap: true }),
          ...(inner.length && { inside: inner }),
        },
      ];
    });
  const parts = read(props.children, "");
  if (!count) return;
  const background = paint(props.get("background", "bg"));
  const height = numeric(props.get("height"));
  return {
    kind: "scene",
    label: props.text("label", "title", "arialabel", "alt"),
    solids: parts,
    ...(camera !== undefined && { camera: vector(camera, 0) }),
    ...(background && background !== "clear" && { background }),
    ...(height > 40 && { height: Math.min(600, height) }),
  };
}
