import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { engineFile } from "../compiler/engine.ts";
import { engine, type Reader } from "../compiler/run.ts";
import type { runtime } from "../runtime/index.ts";
import type { Body, Node } from "../runtime/nodes.ts";
import type { Tone } from "../runtime/sound.ts";

const bundle: string = JSON.parse(
  readFileSync(new URL("../Sources/SwiftUIIntelligence/Resources/runtime.json", import.meta.url), "utf8"),
);

/** The pages of a server. */
export const pages = await engine(await WebAssembly.compile(readFileSync(engineFile)));

/** What a server makes of one program. */
export async function run(program: string, reader?: Reader) {
  const page = pages(reader);
  try {
    return await page.draw(program);
  } finally {
    page.close();
  }
}

export interface Patch {
  nodes: Record<string, Node>;
  gone?: string[];
  root?: Body;
  /** The values that a person changed, as JSON. */
  state?: string;
  draft?: string;
  sounds?: Tone[];
  wait?: number;
  failed?: true;
}

/** A client without a screen: it keeps the parts of an answer, and does with them what a person would do. */
export class Device {
  readonly nodes = new Map<string, Node>();
  root: Body = [];
  /** What the last event changed. */
  patches: Patch[] = [];
  /** The values that a person changed so far. With them, the answer opens again as it is now. */
  saved: string | undefined;
  readonly #context = createContext({});
  readonly #runtime: typeof runtime = runInContext(bundle, this.#context);

  open(program: string, saved?: string) {
    this.#runtime.open(runInContext(`(${program})`, this.#context), saved);
    return this.look();
  }

  /** The same values by name. Each one is a text of its own. */
  get state(): Record<string, unknown> {
    const all = Object.entries<string>(JSON.parse(this.saved ?? "{}"));
    return Object.fromEntries(all.map(([name, value]) => [name, JSON.parse(value)]));
  }

  look() {
    this.patches = [];
    do {
      const patch: Patch = JSON.parse(this.#runtime.look());
      for (const [id, node] of Object.entries(patch.nodes)) this.nodes.set(id, node);
      for (const id of patch.gone ?? []) this.nodes.delete(id);
      this.root = patch.root ?? this.root;
      this.saved = patch.state ?? this.saved;
      this.patches.push(patch);
    } while (this.#runtime.isBehind() && this.patches.length < 5);
    return this;
  }

  /** The part of a kind, or the one with this label. */
  find<Kind extends Node["kind"]>(kind: Kind, label?: string): [string, Extract<Node, { kind: Kind }>] {
    const found = [...this.nodes].find(
      ([, node]) => node.kind === kind && (label === undefined || ("label" in node && node.label === label)),
    );
    if (!found) throw new Error(`There is no ${kind} ${label ?? ""}.`);
    return found as [string, Extract<Node, { kind: Kind }>];
  }

  /** Do something with a part, and see what comes of it. */
  act(id: string, event: string, value?: unknown) {
    this.#runtime.act(id, event, value === undefined ? undefined : JSON.stringify(value));
    return this.look();
  }

  press(label: string) {
    return this.act(this.find("button", label)[0], "click");
  }

  wake() {
    this.#runtime.wake();
    return this.look();
  }

  get text() {
    return this.#runtime.text();
  }

  get lines(): unknown[] {
    return JSON.parse(this.#runtime.lines());
  }

  get failures(): string[] {
    return JSON.parse(this.#runtime.failures());
  }
}
