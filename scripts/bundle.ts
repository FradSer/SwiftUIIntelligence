// Bundles the runtime into one text that a server and a client both hand to their JavaScript engine.
// Usage: node scripts/bundle.ts [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { interfaceGuide } from "../compiler/guide.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const output = at("../Sources/SwiftUIIntelligence/Resources/runtime.json");
export const guideOutput = at("../Sources/SwiftUIIntelligence/Resources/guide.txt");

/** The bundle as an expression: evaluating it closes the engine and gives the runtime to the host. */
export function bundle(minify = true) {
  const [file] = buildSync({
    entryPoints: [at("../runtime/index.ts")],
    bundle: true,
    write: false,
    minify,
    format: "iife",
    globalName: "it",
    target: "es2022",
    charset: "utf8",
    banner: { js: '(() => {"use strict";' },
    footer: { js: "return it.start(); })()" },
  }).outputFiles;
  if (!file) throw new Error("The bundle is empty.");
  return file.text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = `${JSON.stringify(bundle())}\n`;
  const guide = `${interfaceGuide.trim()}\n`;
  if (!process.argv.includes("--check")) {
    writeFileSync(output, text);
    writeFileSync(guideOutput, guide);
  } else {
    if (readFileSync(output, "utf8") !== text) throw new Error("Run `npm run bundle` to refresh runtime.json.");
    if (readFileSync(guideOutput, "utf8") !== guide) throw new Error("Run `npm run bundle` to refresh guide.txt.");
  }
}
