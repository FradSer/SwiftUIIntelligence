// What the handlers and references of a page expect, for programs that are written like one.

const quiet = () => {};

/** The attributes of the part whose handler runs. */
let part: Record<string, unknown> = {};

/** Run the handler of a part, which can ask the event where it comes from. */
export function handle(attributes: Record<string, unknown>, run: () => void) {
  const outer = part;
  part = attributes;
  try {
    run();
  } finally {
    part = outer;
  }
}

/** What a handler gets when it reads the event of a browser instead of the plain value. */
export function event(value: unknown) {
  if (typeof value === "object" && value) return value;
  const isMark = typeof value === "boolean";
  const target = {
    name: part.name,
    id: part.id,
    type: part.type ?? (isMark ? "checkbox" : "text"),
    // A box to tick has a text of its own, which stands for it whether it is ticked or not.
    value: isMark ? (part.value ?? "on") : (value ?? part.value),
    checked: value,
    valueAsNumber: Number(value),
  };
  return {
    target,
    currentTarget: target,
    preventDefault: quiet,
    stopPropagation: quiet,
    persist: quiet,
    // The return key is the only one that a client tells about.
    key: "Enter",
    keyCode: 13,
    which: 13,
  };
}

/** Let a reference of the program lead to a part. What moves a page around has no effect here. */
export function refer(reference: unknown, to: object = {}) {
  if (typeof reference !== "object" || !reference || !("current" in reference)) return;
  const calls = { focus: quiet, blur: quiet, select: quiet, scrollIntoView: quiet };
  reference.current = Object.defineProperties(calls, Object.getOwnPropertyDescriptors(to));
}
