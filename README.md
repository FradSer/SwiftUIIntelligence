# SwiftUIIntelligence

Model replies are ordinary Markdown with JSX and JavaScript where a chart, a control or a picture helps. This repository turns such a reply into two things that say the same:

- **text**: Markdown for every reader, device and log.
- **program**: one JavaScript function that a client runs in a closed JavaScriptCore engine and draws with native SwiftUI. No HTML, no web view.

```jsx
<script>
const [people, setPeople] = useState(4)
const share = 80 / people
</script>

Split between {people}, each person pays **${num(share)}**.

<stepper label="People" min={1} max={20} value={people} onChange={setPeople} />
<stat label="Per person" value={share} unit="$" />
<button onClick={() => send(`Split $80 between ${people} people.`)}>Use this split</button>
```

The design follows [How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/) and [RayNeoHQ/xiaolei-next#168](https://github.com/RayNeoHQ/xiaolei-next/pull/168). The compiler and TypeScript runtime were imported from the MIT-licensed `intelligent-ui` package of that pull request; see [Third-party notices](#third-party-notices).

## Screenshots

Captured from the example app on an iPhone 18 Pro simulator (dark mode is the default):

| Upgrade cost | Mortgage planner | Laptop comparison |
| --- | --- | --- |
| ![Upgrade cost with Markdown table and source chip](docs/screenshots/upgrade.png) | ![Mortgage planner with ReferenceLine guide and send button](docs/screenshots/mortgage-chart.png) | ![Sortable, searchable table with badge and progress cell marks](docs/screenshots/laptops.png) |

| Cost card | Kyoto walk | Score distribution |
| --- | --- | --- |
| ![Cost card with horizontal bars and a large stat](docs/screenshots/upgrade-card.png) | ![MapKit route, Liquid Glass note pill and timeline](docs/screenshots/kyoto.png) | ![Auto-binned histogram, ReferenceArea, ReferenceLine and ring progress](docs/screenshots/scores.png) |

| Solar arc | Flashcards | API latency |
| --- | --- | --- |
| ![Bound SVG with clipPath, symbol reuse, drop shadow and CJK label](docs/screenshots/solar.png) | ![Stateful Liquid Glass study card](docs/screenshots/flashcards.png) | ![Mixed bar/line chart, SLA pill and KPI glass cards](docs/screenshots/latency.png) |

| Catalogue | Sunset | Bagel batch |
| --- | --- | --- |
| ![Catalogue of compiled demo replies](docs/screenshots/catalogue.png) | ![Bound SVG illustration](docs/screenshots/sunset.png) | ![Stepper, live Markdown table and disclosure](docs/screenshots/bagels.png) |

| Office hours | Light appearance | Light catalogue |
| --- | --- | --- |
| ![Time slider and Liquid Glass cards](docs/screenshots/zones.png) | ![Upgrade cost in light appearance](docs/screenshots/upgrade-light.png) | ![Catalogue in light appearance](docs/screenshots/catalogue-light.png) |

## Repository layout

| Path | Content |
| --- | --- |
| `compiler/` | TypeScript for the server/host: reads a reply, writes its program (`compile`), exposes `interfaceGuide`, and runs programs in QuickJS for text and picture descriptions |
| `runtime/` | TypeScript that runs a program in any JavaScript engine: hooks, components, limits, saved state, text and lines |
| `Sources/SwiftUIIntelligence` | Swift core: `InterfaceDocument`, `InterfaceSession`, `Engine` (JavaScriptCore), nodes, lines, tones, `InterfaceGuide` and the bundled runtime |
| `Sources/SwiftUIIntelligenceViews` | SwiftUI views for iOS 26 / macOS 26: shared Liquid Glass surfaces (cards, chips, disclosures, buttons, inputs, picture placeholders), charts, tables, drawing, maps, RealityKit scenes and audio |
| `Sources/SwiftUIIntelligenceChecks` | Replays Node-recorded replies and events against JavaScriptCore, including nonterminating programs |
| `Example/SwiftUIIntelligenceDemo` | iOS example app: dark-first ChatGPT-style chat shell with ambient color wash and glass chrome around compiled demo replies, a catalogue sheet and a streaming preview |
| `scripts/bundle.ts` | Writes `runtime` and the guide into `Sources/SwiftUIIntelligence/Resources` |
| `scripts/compile-demos.ts` | Compiles `tests/demos/*.md` into the example app's `demos.json` |
| `scripts/test-package.sh` | Checks generated files and runs Node, Swift and JavaScriptCore parity tests |
| `tests/` | Node tests, demo replies and the Swift Swift Testing suite |

## Requirements

- Swift 6.2, Xcode 27, iOS 26 or macOS 26.
- Node 24 or later for the TypeScript compiler/runtime and tests.
- `npm ci` before running the Node tests or bundling.

## Use on the host or server

```ts
import { readFileSync } from "node:fs";
import { Code, compile, engine, interfaceGuide, programVersion } from "swiftui-intelligence";
import { engineFile } from "swiftui-intelligence/engine";

const pages = await engine(await WebAssembly.compile(readFileSync(engineFile))); // Once.

const { text, program } = compile(reply);
const page = pages({ locale: "en-US", timeZone: "Asia/Shanghai" });
const drawn = program && (await page.draw(program));
page.close();
```

- Add `interfaceGuide` to the model's instructions only for a turn whose reader can draw interfaces.
- `drawn.text` is the reply in words, with the values it starts from. `drawn.queries` are the descriptions of its pictures; the host searches for them and decides where pictures come from.
- Send `{ version: programVersion, program, images }` beside the text when the client reads that version and `drawn.isInterface` is true. Every client can use the text.
- `draw` returns nothing for a program that fails or takes too much. `compile` still returns the reply's words with "—" for every value that could not be worked out.
- Compile every reply, including for clients that draw nothing: a model can repeat markup from earlier in the conversation. A reply of words alone keeps every character.
- While a reply arrives, call `compile(received, true, code)` with one `new Code()` for all its versions and draw them on one `page`.
- Keep `program` within 64,000 characters on the wire. A host proxy should fetch picture bytes so the client never contacts the picture's site.

## Use in the client

```swift
import SwiftUIIntelligence
import SwiftUIIntelligenceViews
import SwiftUI

let document = try JSONDecoder().decode(InterfaceDocument.self, from: data)
let session = InterfaceSession(document) // One for each reply.

struct ReplyView: View {
    let text: String
    let session: InterfaceSession
    @Binding var draft: String

    var body: some View {
        if session.phase == .running {
            InterfaceView(session, send: { draft = $0 }, picture: { query in
                try await host.picture(query) // The host loads picture bytes.
            }) { markdown, _ in
                Text(LocalizedStringKey(markdown))
            }
        } else {
            Text(LocalizedStringKey(text))
        }
    }
}
```

- A document of another version has no `program`, and its session fails at once; keep showing the text beside it.
- `InterfaceGuide.text` is the bundled model guide generated from `compiler/guide.ts`; use it when the host or an on-device model needs the instructions in Swift.
- Pass longer versions of the reply to `session.show(_:isGrowing:)`. A changed value, and the identity of every part, stays while the reply grows.
- `session.saved` holds the changed values as JSON. Keep it when `didChange` reports a change, and give it to the next session. The reply then opens as the person left it.
- `send` receives text that the program hands over. Put it in a draft the person can edit and send. A model wrote it, so never submit it automatically.
- `picture` returns the picture for a description. The host decides where it comes from; a `nil` result shows the description as a placeholder.
- The host draws Markdown and decides what links may do. `InterfaceView` receives a `words` closure per Markdown part.
- `readings()` gives the current values as Markdown text and as `InterfaceLine` values (cells, meters, marks) for a text-and-bars display such as glasses.

## Language

[`compiler/guide.ts`](compiler/guide.ts) is the complete language in the words the model reads: Markdown, JSX between paragraphs, and JavaScript in `<script>` blocks that share one scope. The hooks are React's (`useState`, `useEffect`, `useMemo`, `useRef`, timers) and a reply can declare its own components.

- **It reads what models write.** HTML tags and common component-library names map to native components (`<select>`, `<Switch>`, `<CardTitle>`, `<dialog>`). Tags may stay open, as in HTML. Labels beside a control name it, and buttons share the line of the words before them. `style` keeps direction, gaps, alignment, columns, colors and sizes that native layout can follow; class names have no effect.
- **Failure is local.** A script that cannot be read loses its own statements. A value that cannot be worked out shows "—", never a zero or "no". A handler that fails keeps what it did before. Code blocks and formula braces stay as they are.
- **Scripts re-run on every change**, top to bottom, like a component body. A constant of the script that comes out the same stays the same object across runs (see `compiler/constants.ts`); state keeps its value by component position and variable name.
- **Numbers read alike everywhere.** Figures show at most two decimals; controls show up to four; tables show as many as the reply writes. Numbers use English formatting unless the reply formats them.
- **Defaults.** Whole-number steppers step by 1. Progress with `unit="%"` ends at 100. A pie with several series or more than seven slices becomes bars.
- **Components.** Layout (`row`, `grid`, `card`, `details`, `tabs`, `list`, `sheet`, `popover`, `menu`), values (`text`, `stat`, `progress`, `badge`, `icon`), tables, charts (`bar`, `line`, `area`, `point`, `pie`), controls (`button`, `slider`, `stepper`, `toggle`, `picker`, `date`, `input`), pictures (`image query="…"`, `gallery` — descriptions, never addresses), maps, SVG-style drawings, bound 3D scenes, and tones via `play(...)`.
- **No imports, network, storage, `eval`, `alert()` or HTML canvas.**

### While a reply arrives

A preview shows what is complete and only grows. Open tags count as closed, open Markdown marks get an end, and a statement works as soon as it is complete, so a person can use a control while later parts are still being written. The example app's Streaming screen feeds 17 compiled versions of one reply into a single session to show this.

## Runtime and limits

`runtime/index.ts` runs one program identically in JavaScriptCore on Apple devices, QuickJS as WebAssembly on the server, and V8 in tests. Before a program starts the runtime closes the engine: only language values and the guide's helper names remain, shared objects are frozen, and only JSON patches leave.

The runtime enforces per-run limits and rolls back an event that exceeds them:

| Limit | Value |
| --- | --- |
| Start of a program | 2,000,000 steps, 8,000,000 entries and characters, 1.5 s |
| Event of a person | The same in 1 s |
| Timer | 500,000 steps, 2,000,000 entries and characters, 0.25 s, 200 at once |
| Parts, depth | 3,000, 24 |
| Text, any string | 20,000, 200,000 characters |
| Chart, table, drawing | 2,000 points, 6,000 cells, 1,500 shapes |
| Sound | 500 tones, 60 s |
| Draft, saved values | 4,000, 32,000 characters |
| Memory, stack on the server | 32 MB, 256 KB |

On a device the program runs on its own queue beside the main thread. If the engine does not answer for four seconds, the session falls back to the reply's text (or stays on its text). `scripts/bundle.ts --check` fails when `runtime.json` or `guide.txt` does not match its TypeScript source; after changing `runtime/`, run `npm run bundle`.

## Example app

```sh
npm ci
npm run demos                 # refresh Example/SwiftUIIntelligenceDemo/demos.json
./scripts/run-simulator.sh    # build, boot a simulator and open the default demo (upgrade)
./scripts/run-simulator.sh --demo bagels
./scripts/run-simulator.sh --demo upgrade --scroll-bottom
./scripts/run-simulator.sh --catalogue
./scripts/run-simulator.sh --stream
./scripts/run-simulator.sh --demo zones --appearance light
```

The app is a compact, dark-first ChatGPT-style chat shell: a calm canvas with a soft ambient color wash under an opaque header scrim, a glass prompt bubble, the compiled reply drawn natively, a floating glass composer over a bottom fade, and a glass catalogue sheet on the same backdrop for switching between eighteen compiled replies from `tests/demos/` or the streaming preview. Liquid Glass is shared across the reply renderer too: cards, badges and source chips, controls, disclosures, inputs and picture placeholders all use native glass surfaces, with Reduce Transparency fallbacks. The default demo, `upgrade`, is a Chinese iPad upgrade-cost answer with a Markdown table, source chip, tinted Liquid Glass card, horizontal bar rows, a large stat and a live toggle. Tapping a control updates the chart, drawing, table or text bound to it; a button that calls `send(...)` fills the composer draft instead of submitting anything. The header toggles dark and light appearance. The host Markdown renderer in the demo handles headings, paragraphs, lists, quotes, code blocks, tables and inline styling; real apps pass their own Markdown view (for example swift-markdown-ui) through `InterfaceView`'s `words` closure.

Launch arguments: `--demo <id>` (`upgrade`, `mortgage`, `laptops`, `kyoto`, `scores`, `solar`, `flashcards`, `latency`, `bagels`, `clap`, `diff`, `launch`, `runs`, `stars`, `sunset`, `watch`, `weather`, `zones`), `--stream`, `--appearance light|dark`, `--catalogue` and `--scroll-bottom`.

## Verification

```sh
npm ci
./scripts/test-package.sh
npm run eval
```

The script checks that `runtime.json`, `guide.txt` and `demos.json` are current, runs:

- 95 Node tests for the compiler (including TypeScript erasure, Recharts/React wrapper & `<timeline>`/`<steps>`/`<statcard>` aliases, streaming lookahead and `createStreamCompiler`), runtime, chart guides/histogram, rich tables, SVG clip/use/shadow, saved state, sandbox, QuickJS server engine and the 28-case generalization corpus;
- 31 Swift Testing tests across 6 suites for `InterfaceDocument`, `InterfaceSession` (including `contextSummary` and watchdog recovery), `InterfaceNode` extensions, lines, tones and `InterfaceGuide`;
- 109 compiled replies with 828 replayed person events and 44 nonterminating programs in JavaScriptCore, compared part by part and reading by reading with the Node/QuickJS recording.

`npm run eval` runs the offline generalization grader (`scripts/eval.ts`), and accepts `--input /path/to/responses.jsonl` to score outputs from any external model without adding network or API-key code to the package.

The example app builds with `xcodebuild` for `generic/platform=iOS Simulator`; `upgrade`, `mortgage`, `mortgage-chart`, `laptops`, `kyoto`, `scores`, `solar`, `flashcards`, `latency` and `catalogue` were verified visually on an iPhone 18 Pro (iOS 27.3) simulator. Physical device playback, VoiceOver, RTL layouts, live picture proxy and live model generation are not covered by these checks.

## Not supported

- HTML, CSS layout or a web view. JSX maps to a bounded native vocabulary.
- Imports, network, files, credentials, `eval`, cookies or storage from generated programs.
- Image URLs written by the model. Pictures are descriptions that the host resolves and loads; the client only receives bytes through the host's `picture` closure.
- Automatic sending of `send(...)` drafts; only the person may send one.
- Arbitrary Swift execution.

## Third-party notices

The compiler, runtime, Swift engine and SwiftUI views are adapted from the MIT-licensed `intelligent-ui` package in [RayNeoHQ/xiaolei-next#168](https://github.com/RayNeoHQ/xiaolei-next/pull/168), copyright (c) 2026 Intelligent UI contributors. The full license text is in [`third_party/IntelligentUI-LICENSE`](third_party/IntelligentUI-LICENSE) and summarized in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). See [OpenAI: How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/) for the originating design.

## License

No license is supplied for the rest of this repository. It is private and grants no rights outside the third-party license above.
