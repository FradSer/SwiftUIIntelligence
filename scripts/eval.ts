// Offline generalization evaluator for the built-in corpus or any model's JSONL replies.
// Usage:
//   node --experimental-strip-types scripts/eval.ts
//   node --experimental-strip-types scripts/eval.ts --input /path/to/responses.jsonl
//
// Input JSONL schema per line:
//   { "id": "case-1", "prompt": "...", "reply": "...", "expectInterface": true }
import { readFileSync } from "node:fs";
import { Code, compile, engine } from "../compiler/index.ts";
import { engineFile } from "../compiler/engine.ts";
import { type EvalCase, generalizationCases } from "../tests/generalization.ts";

interface Metrics {
  id: string;
  ok: boolean;
  isInterface: boolean;
  expectInterface?: boolean;
  programChars: number;
  failures: string[];
  gapCount: number;
  streamRegressions: number;
  reasons: string[];
}

function loadCases(): EvalCase[] {
  const inputFlag = process.argv.indexOf("--input");
  if (inputFlag < 0) return generalizationCases;
  const path = process.argv[inputFlag + 1];
  if (!path) throw new Error("Provide a JSONL path after --input.");
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const parsed = JSON.parse(line) as Partial<EvalCase>;
      if (typeof parsed.reply !== "string") throw new Error(`Line ${index + 1} missing string field "reply".`);
      return {
        id: parsed.id ?? `row-${index + 1}`,
        domain: parsed.domain ?? "external",
        language: parsed.language ?? "en",
        prompt: parsed.prompt ?? "",
        reply: parsed.reply,
        expectInterface: parsed.expectInterface ?? false,
        expectText: parsed.expectText,
        forbidText: parsed.forbidText,
      };
    });
}

const hasInput = process.argv.includes("--input");
const cases = loadCases();
const wasm = await WebAssembly.compile(readFileSync(engineFile));
const pages = await engine(wasm);
const results: Metrics[] = [];

for (const item of cases) {
  const reasons: string[] = [];
  const compiled = compile(item.reply);
  const programChars = compiled.program?.length ?? 0;
  let isInterface = false;
  let failures: string[] = [];
  let text = compiled.text;
  let streamRegressions = 0;

  if (compiled.program) {
    if (programChars > 64_000) reasons.push(`program too large (${programChars} chars)`);
    const page = pages({ locale: item.language === "zh" ? "zh-CN" : "en-US", timeZone: "UTC" });
    const drawn = await page.draw(compiled.program);
    page.close();
    if (!drawn) {
      reasons.push("QuickJS draw failed");
    } else {
      isInterface = drawn.isInterface;
      failures = drawn.failures;
      text = drawn.text;
      if (failures.length) reasons.push(`${failures.length} runtime failure(s)`);
      if (drawn.queries.some((query) => /^https?:\/\//i.test(query))) reasons.push("URL leaked into image query");
    }
  }

  // Spot-check streaming compilation stability across 8 prefix checkpoints.
  const code = new Code();
  let previousLen = 0;
  for (let step = 1; step <= 8; step++) {
    const end = Math.round((item.reply.length * step) / 8);
    const frame = compile(item.reply.slice(0, end), step < 8, code);
    if (frame.program && frame.program.length > 64_000) streamRegressions++;
    // Verify plain replies remain strictly monotonic prefixes when unclosed tags aren't holding text.
    if (!compiled.program && frame.text.length + 4 < previousLen) streamRegressions++;
    previousLen = Math.max(previousLen, frame.text.length);
  }
  if (streamRegressions > 0) reasons.push(`${streamRegressions} streaming regression(s)`);

  const gapCount = (text.match(/—/g) ?? []).length;
  if (!hasInput || item.expectInterface !== undefined) {
    if (isInterface !== item.expectInterface) {
      reasons.push(`isInterface=${isInterface}, expected=${item.expectInterface}`);
    }
  }
  for (const expected of item.expectText ?? []) {
    if (!text.includes(expected)) reasons.push(`missing "${expected}"`);
  }
  for (const forbidden of item.forbidText ?? []) {
    if (text.includes(forbidden)) reasons.push(`forbidden "${forbidden}"`);
  }

  results.push({
    id: item.id,
    ok: reasons.length === 0,
    isInterface,
    expectInterface: hasInput ? undefined : item.expectInterface,
    programChars,
    failures,
    gapCount,
    streamRegressions,
    reasons,
  });
}

const passed = results.filter((r) => r.ok).length;
const interactive = results.filter((r) => r.isInterface).length;
const withFailures = results.filter((r) => r.failures.length > 0).length;
const maxChars = Math.max(0, ...results.map((r) => r.programChars));

console.log(
  JSON.stringify(
    {
      total: results.length,
      passed,
      failed: results.length - passed,
      interactive,
      withRuntimeFailures: withFailures,
      maxProgramChars: maxChars,
      cases: results.filter((r) => !r.ok),
    },
    null,
    2,
  ),
);

if (passed !== results.length) process.exitCode = 1;
