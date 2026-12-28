import { compile, programVersion } from "./compile.ts";
import type { Drawn, Page } from "./run.ts";
import { Code } from "./syntax.ts";

/** One incremental update ready to be sent over SSE or fed directly into a client session. */
export interface StreamUpdate {
  text: string;
  /** Present only when the client supports `programVersion`, the reply is interactive, and it fits the wire cap. */
  document?: { version: typeof programVersion; program: string };
  queries: string[];
  isInterface: boolean;
  isComplete: boolean;
  failures: string[];
}

export interface StreamOptions {
  /** Maximum compiled program length allowed on the wire. Larger programs fall back to plain text. */
  maxProgramLength?: number;
}

const defaultMaxProgramLength = 64_000;

/**
 * Stateful host compiler for a single streaming reply.
 * Reuses one `Code` cache and one QuickJS `Page`, drops duplicate frames, enforces the wire limit,
 * and emits plain text whenever compilation/evaluation fails.
 */
export function createStreamCompiler(page: Page, options: StreamOptions = {}) {
  const maxProgramLength = options.maxProgramLength ?? defaultMaxProgramLength;
  const code = new Code();
  let lastKey = "";
  let lastDrawn: Drawn | undefined;
  let lastProgram = "";

  return {
    async push(received: string, isComplete = false): Promise<StreamUpdate | undefined> {
      const compiled = compile(received, !isComplete, code);
      const program =
        compiled.program && compiled.program.length <= maxProgramLength ? compiled.program : undefined;
      let drawn = lastDrawn;
      if (program && program !== lastProgram) {
        lastProgram = program;
        drawn = await page.draw(program);
        lastDrawn = drawn;
      } else if (!program) {
        lastProgram = "";
        drawn = undefined;
        lastDrawn = undefined;
      }
      const isInterface = Boolean(program && drawn?.isInterface);
      const text = drawn?.text ?? compiled.text;
      const queries = drawn?.queries ?? [];
      const failures = drawn?.failures ?? [];
      const key = JSON.stringify([text, isInterface ? program : "", queries, isComplete]);
      if (key === lastKey) return undefined;
      lastKey = key;
      return {
        text,
        ...(isInterface && program ? { document: { version: programVersion, program } } : {}),
        queries,
        isInterface,
        isComplete,
        failures,
      };
    },
    close() {
      page.close();
    },
  };
}
