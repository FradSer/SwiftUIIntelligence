import { type JSValueHandle, QuickJS } from "quickjs-wasi";
import { type Formatter, formatters, type Reply, type Request } from "../runtime/locale.ts";
import runtime from "../Sources/SwiftUIIntelligence/Resources/runtime.json" with { type: "json" };

// Runs the program of a reply on a server, to know what it says and which pictures it wants before anyone sees it.
// The engine is QuickJS as WebAssembly. It reaches nothing of the server but the functions that write numbers and
// dates for people.

export interface Reader {
  /** The language and the time zone of whoever reads the reply. */
  locale?: string;
  timeZone?: string;
}

/** What a program shows before anyone touches it. */
export interface Drawn {
  /** The same in words, as Markdown. */
  text: string;
  /** What its pictures show, in words to search for. */
  queries: string[];
  /** Whether a client can show more than the words. */
  isInterface: boolean;
  /** What failed inside the program. */
  failures: string[];
}

const memoryLimit = 32 * 1024 * 1024;
/** Functions inside one another fail in the program before they fill the stack of the server. */
const maxStackSize = 256 * 1024;
/** How often the engine may ask whether it should go on, which it does every few thousand steps. */
const mostQuestions = 5_000;
/** How often a program may change right after it was drawn. */
const mostLooks = 5;
const mostFormatters = 100;

/** Minutes from the local time to UTC, as `getTimezoneOffset` counts them. */
function offsets(timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  const known = new Map<number, number>();
  return (seconds: number) => {
    const quarter = Math.floor(seconds / 900);
    let offset = known.get(quarter);
    if (offset === undefined) {
      const text = format.formatToParts(quarter * 900_000).find(({ type }) => type === "timeZoneName")?.value;
      const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(text ?? "") ?? [];
      offset = (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * (sign === "+" ? -1 : 1);
      known.set(quarter, offset);
    }
    return offset;
  };
}

/** Writes numbers and dates for one reader. */
function writing({ locale, timeZone }: Reader) {
  const known = new Map<string, Record<string, (...values: unknown[]) => unknown>>();
  return (request: string): string => {
    let reply: Reply;
    try {
      const [kind, method, given, options, ...values] = JSON.parse(request) as Request;
      // An empty list also leaves the language to the reader.
      const locales = [given ?? []].flat().length ? (given as string | string[]) : locale;
      if (!Object.hasOwn(formatters, kind) || !Object.hasOwn(formatters[kind], method))
        throw new Error("Unknown.");
      const own = { ...(/^Date/.test(kind) && { timeZone }), ...(options as object | null) };
      if (kind === "Date") {
        const write = new Date(Number(values[0]))[method as "toLocaleString"];
        reply = { value: write.call(new Date(Number(values[0])), locales, own) };
      } else {
        const key = JSON.stringify([kind, locales, options]);
        let formatter = known.get(key);
        if (!formatter) {
          const Made = Intl[kind as Exclude<Formatter, "Date">] as unknown as new (
            ...given: unknown[]
          ) => typeof formatter;
          formatter = new Made(locales, own);
          if (known.size >= mostFormatters) known.clear();
          known.set(key, formatter as NonNullable<typeof formatter>);
        }
        reply = { value: formatter?.[method]?.(...values) };
      }
    } catch (error) {
      reply = { error: error instanceof Error ? error.message : "Unknown." };
    }
    return JSON.stringify(reply);
  };
}

/** The page of one reply. It takes longer and longer versions of the program while the reply arrives. */
export interface Page {
  /** What this version shows, or nothing when it fails or takes too much. One version is drawn at a time. */
  draw(program: string): Promise<Drawn | undefined>;
  close(): void;
}

/** Start the engine once. Every page is a copy of its own, which goes away with the reply. */
export async function engine(wasm: WebAssembly.Module): Promise<(reader?: Reader) => Page> {
  const base = await QuickJS.create({ wasm, memoryLimit });
  base.global.setProp(
    "write",
    base.newFunction("write", () => base.undefined),
  );
  const token = base.exportHandle(base.evalCode(runtime));
  const snapshot = base.snapshot();
  base.dispose();

  return (reader = {}) => {
    let vm: QuickJS | undefined;
    let questions = 0;
    const write = writing(reader);
    const start = async () => {
      const copy = await QuickJS.restore(snapshot, {
        wasm,
        memoryLimit,
        maxStackSize,
        interruptHandler: () => ++questions > mostQuestions,
        timezoneOffset: reader.timeZone ? offsets(reader.timeZone) : "host",
      });
      copy.registerHostCallback("write", (request) => copy.newString(write(request?.toString() ?? "")));
      return copy;
    };
    const close = () => {
      vm?.dispose();
      vm = undefined;
    };
    return {
      close,
      async draw(program) {
        const page = vm ?? (await start());
        vm = page;
        questions = 0;
        const call = (name: string, ...given: JSValueHandle[]) =>
          page.callFunction(page.importHandle(token).getProp(name), page.undefined, ...given).toString();
        try {
          call("open", page.evalCode(`(${program})`));
          let isWaiting = false;
          for (let looks = 0; looks < mostLooks && (!looks || call("isBehind") === "true"); looks++) {
            const { wait, failed } = JSON.parse(call("look"));
            if (failed) throw new Error("This program failed.");
            isWaiting = wait !== undefined;
            page.executePendingJobs();
          }
          return {
            text: call("text"),
            queries: JSON.parse(call("queries")),
            isInterface: isWaiting || call("isPlain") !== "true",
            failures: JSON.parse(call("failures")),
          };
        } catch {
          // Whatever this version did stays out of the next one.
          close();
          return undefined;
        }
      },
    };
  };
}
