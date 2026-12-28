# Current project state

## Goal

SwiftUIIntelligence now implements the Markdown + JSX + JavaScript design from [RayNeoHQ/xiaolei-next#168](https://github.com/RayNeoHQ/xiaolei-next/pull/168). A model reply is compiled by the host into a plain-text version and a version-3 JavaScript program; Apple clients run the program in a closed JavaScriptCore engine and render native SwiftUI views. No HTML or web view.

The previous JSON-document SDK and its model provider stack were removed on purpose. Do not restore `GeneratedDocumentView`, `DocumentGenerationProvider`, `SwiftUIIntelligenceFoundationModels`, OpenAI-compatible providers, calculation registries, record collections, JSON repair or the weather demo.

## Branch and working state

- Branch: `refactor/markdown-jsx-javascript`.
- Baseline commit: `353bf13` (`feat: stream previews, repair rounds, image allowlist, host-declared metadata`).
- Refactor commit: `52adb18` (`refactor: adopt Markdown + JSX + JS architecture with generalized Liquid Glass UI`), pushed on `origin/refactor/markdown-jsx-javascript` (PR #1).
- Imported upstream source from PR 168 commit `t3/bafa8eeb`, adapted to module names `SwiftUIIntelligence` and `SwiftUIIntelligenceViews`.
- `third_party/IntelligentUI-LICENSE` contains the upstream MIT license (Copyright (c) 2026 Intelligent UI contributors).
- Repository remains private with no license for our own code; Node package metadata uses `UNLICENSED`.

## Architecture

- **Host/server TypeScript (`compiler/`, `runtime/`, root `package.json`)**
  - `compile(reply, isPartial, code)` parses Markdown + JSX + shared-scope `<script>` JavaScript and emits `{ text, program }`. `programVersion = 3`. Retries with offset-preserving TypeScript syntax erasure (`compiler/typescript.ts`) only when raw JS/JSX parsing fails, and extends leading-prose lookahead (`maxScriptWait = 8_000`) while an open `<script>` is streaming.
  - `createStreamCompiler(page, options)` (`compiler/stream.ts`) wraps streaming compilation + QuickJS drawing, deduplicates identical frames, enforces the 64 KB wire cap, and gates `document` on `isInterface`.
  - `interfaceGuide` is the model instruction text (`compiler/guide.ts`).
  - `engine(wasm)` runs programs in QuickJS (WASI) to get starting text, picture queries, `isInterface` and lines; `tests/` also runs the same runtime under V8/Node.
  - `runtime/` is engine-agnostic: hooks, components, formatting (including Unicode minus `−` and `\u00a0`/`\u202f` grouping spaces), limits, saved state, text/lines, sounds and frozen sandbox globals. Supports chart `guides` (`<ReferenceLine>`, `<ReferenceArea>`, `goal`/`target`/`threshold`) and `type="histogram"` auto-binning, table rich cell `marks` (`<badge>`, `<progress>`, `<icon>`) plus opt-in `sortable`/`searchable`, and SVG `<clipPath>`, cycle-safe `<use>` and `<filter><feDropShadow /></filter>`. It emits JSON patches only.
- **Swift core (`Sources/SwiftUIIntelligence`)**
  - `InterfaceDocument` version 3; unsupported versions drop only `program` and keep `images`.
  - `InterfaceSession` (`@MainActor @Observable`) owns one reply across growing versions, runs `Engine` on a private queue via JavaScriptCore, preserves state/part identity, exposes `phase`, `root`, `due`, `saved`, `didChange`, `play`, `show(_:isGrowing:)`, `act`, `wake`, `readings()`, `contextSummary(maxCharacters:)` and `settle()`.
  - `Engine` loads bundled `Resources/runtime.json`; native `InterfaceNode` (including `Chart.Guide`, `Table.CellMark`, `Drawing.Clip` and `Drawing.Shadow`), `InterfaceLine`, `InterfaceTone`; 4-second unresponsive fallback to text.
  - `InterfaceGuide.text` loads bundled `Resources/guide.txt`.
- **SwiftUI views (`Sources/SwiftUIIntelligenceViews`)**
  - `InterfaceView` accepts host `words` (Markdown), `picture` (host-loaded image bytes), `send` (draft callback), `showing` and `isActive`.
  - Native components: layouts/groups, values, controls, Swift Charts (with reference lines/bands), tables (with rich marks and opt-in sort/search), SVG-style drawings (with clip paths, drop shadows and CJK-aware text hit-boxes), maps, RealityKit scenes, image/gallery placeholders with host pictures.
  - `LiquidGlass.swift` defines shared metrics (`InterfaceMetrics`), `InterfaceCardSurface` (concentric Liquid Glass, 20pt minimum radius, Reduce Transparency fallback), `InterfaceGlassChip`, `InterfaceGlassSurface` (regular glass with optional tint and opaque fallback used by disclosures, inputs, image placeholders, non-swatch framed boxes, map containers/note pills, default 3D scene backdrops and chart tooltips) and `InterfaceDisclosureStyle`. `InterfaceView` wraps replies in `GlassEffectContainer`; chart reference-line pills wrap in a local `GlassEffectContainer` so they refract cleanly inside Swift Charts annotations. Zero legacy `.regularMaterial` / `.ultraThinMaterial` remain.
  - Reduce Motion handling covers arrivals, value updates, disclosures, image transitions, map camera moves and lively-view throttling; tones play through `AVAudioPlayer` and can be replaced by the host.
- **Generated resources**
  - `scripts/bundle.ts` writes `Sources/SwiftUIIntelligence/Resources/runtime.json` and `guide.txt`; `--check` guards drift.
  - `scripts/compile-demos.ts` compiles `tests/demos/*.md` (18 demos, 17 sunset stream frames, per-demo prompt/blurb/symbol metadata) into `Example/SwiftUIIntelligenceDemo/demos.json`; `--check` guards drift.

## Example app

`Example/SwiftUIIntelligenceDemo` is a dark-first ChatGPT-style chat shell around compiled demos: an `AmbientBackdrop` color wash under a header with opaque scrim and glass circle buttons/appearance toggle, glass prompt bubble, host Markdown renderer, `InterfaceView` reply, floating glass composer over a bottom fade, and a catalogue sheet using the same backdrop with `.presentationBackground(.clear)`. The default demo is `upgrade` (Chinese iPad upgrade-cost comparison); the other seventeen demos plus streaming are reachable from the sheet, including `mortgage`, `laptops`, `kyoto` (MapKit route + timeline + gallery), `scores` (auto-binned histogram + `ReferenceArea`/`ReferenceLine` + ring progress), `solar` (SVG `clipPath` + `use` + drop shadow + CJK labels), `flashcards` and `latency` (mixed bar/line chart + KPI cards + numbered `<steps>`). Launch arguments: `--demo <id>` (`upgrade`, `mortgage`, `laptops`, `kyoto`, `scores`, `solar`, `flashcards`, `latency`, `bagels`, `clap`, `diff`, `launch`, `runs`, `stars`, `sunset`, `watch`, `weather`, `zones`), `--stream`, `--appearance light|dark` (dark is default), `--catalogue`, `--scroll-bottom`. `send(...)` fills the composer draft. No live model provider is bundled; replies are compiled by the host.

Verified simulator screenshots are in `docs/screenshots/` (`upgrade.png`, `upgrade-card.png`, `mortgage.png`, `mortgage-chart.png`, `laptops.png`, `kyoto.png`, `scores.png`, `solar.png`, `flashcards.png`, `latency.png`, `catalogue.png`, `bagels.png`, `zones.png`, `sunset.png`, plus light-appearance `upgrade-light.png` and `catalogue-light.png`), captured on iPhone 18 Pro iOS 27.3.

## Verification status

- `npm run eval` (`scripts/eval.ts` + `tests/generalization.ts`): 28/28 offline cross-domain cases pass (18 interactive, 10 plain-text restraint cases, 0 runtime failures, max 2,236 program chars); `--input responses.jsonl` grades external model outputs offline with no network or API key code in the repo.
- `npm test`: 87 Node tests pass (including TS erasure, Recharts/React wrapper & `<timeline>`/`<steps>`/`<statcard>` aliases, long-script streaming lookahead, `createStreamCompiler`, chart guides/histogram, rich table marks/flags, SVG `clipPath` root-space transform/`use`/shadow and the 28-case corpus).
- `swift test`: 27 Swift Testing tests pass across 6 suites (document, session, lines, tones, guide, node extensions and `contextSummary`).
- `tests/swift.sh` / `SwiftUIIntelligenceChecks`: 109 compiled replies, 828 replayed events and 44 nonterminating programs match the Node/QuickJS recording in JavaScriptCore (3,276 ms).
- `./scripts/test-package.sh` passes and checks generated runtime/guide/demos.
- Demo app builds with `xcodebuild` for `generic/platform=iOS Simulator`, and `upgrade`, `mortgage`, `mortgage-chart`, `laptops`, `kyoto`, `scores`, `solar`, `flashcards`, `latency` and `catalogue` were visually inspected on iPhone 18 Pro (iOS 27.3).
- Not verified: physical-device audio/rendering, VoiceOver, RTL layouts, Reduce Motion/Transparency combinations on device/simulator, live picture proxy, live model generation.

## Commands

```sh
npm ci
npm run bundle
npm run demos
npm run eval
npm run eval -- --input /path/to/responses.jsonl
npm run test
./scripts/test-package.sh
./scripts/validate.sh
./scripts/run-simulator.sh --demo bagels
./scripts/run-simulator.sh --stream
```

## Remaining cautions

- Keep `README.md`, `README.zh-CN.md`, `PRODUCT.md`, `DESIGN.md`, `CAPABILITIES.md`, this file and `THIRD_PARTY_NOTICES.md` aligned with the new architecture.
- Do not claim tested behavior beyond the checks above.
- Preserve pre-existing untracked/local-only artifacts unless explicitly asked (for example `.impeccable/`, `.pi/`).
