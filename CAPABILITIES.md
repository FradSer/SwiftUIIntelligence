# Capability coverage

SwiftUIIntelligence renders a bounded native vocabulary from Markdown + JSX + JavaScript replies. It is not the whole SwiftUI or HTML API. The authoritative language reference for models is `compiler/guide.ts`; the compiled native shapes are `InterfaceNode` in `Sources/SwiftUIIntelligence/InterfaceNode.swift`.

Package deployment target: iOS/iPadOS 26 and macOS 26, Swift 6.2. Built with Xcode 27 and verified visually on iOS 27.3 simulators. Physical-device behavior, VoiceOver, RTL layouts and live model generation are not verified.

| Capability | Status | Scope and limits | Host responsibility |
| --- | --- | --- | --- |
| Markdown text | Supported | Paragraphs and inline formatting; `compile` keeps a complete text version with initial values. Host draws every text part. | Supply the Markdown view and link handling through `InterfaceView`'s `words` closure. |
| Layout | Supported | `row`, `grid`, `card`, `box`, `list`, `details`, `tabs`, `sheet`, `popover`, `menu`, divider and spacer. Responsive wrapping and column fallback on compact widths. Cards and disclosures use native Liquid Glass; `style` maps only native-supported direction, gap, alignment, columns, colors and sizes; class names are ignored. | Nothing beyond normal sizing and navigation context. |
| Values | Supported | `text`, `stat`, `badge`, `icon` (SF Symbols resolved with fallback), `progress` (bar or ring). Badges are quiet Liquid Glass capsules. Numbers format consistently; missing values show "—". | Host provides symbol tints/palette through generated values; no custom icon assets are required. |
| Charts | Supported | Native Swift Charts marks for `bar`, `line`, `area`, `point`, `pie`, auto-binned `histogram`, plus stacked, horizontal, selectable, touch inspection, and reference lines/bands (`guides` via `<ReferenceLine>`, `<ReferenceArea>`, or `goal`/`target`/`threshold` props). A single-series horizontal bar chart with non-negative values renders as labelled capsule bar rows ending in a value. Up to 2,000 points and 1,500 shapes total where applicable; limited tick/label density. A multi-series or large pie falls back to bars. | None. |
| Tables | Supported | Header, Markdown cells, column alignment, row selection, non-interactive rich cell marks (`<badge>`, `<progress>`, `<icon>` preserved in `marks` with plain-text fallback in `rows`), and opt-in client-side `sortable` / `searchable` controls. Flexible columns fill the available width with hairline separators and aligned numeric columns; wider tables scroll horizontally. Up to 6,000 cells. | None. |
| Controls | Supported | `button`, `slider`, `stepper`, `toggle`, `picker`, `date`, `input`; bound values update state immediately. Buttons, menus, multi-select pickers, date buttons and text inputs use native Liquid Glass styles; sliders, steppers, toggles, segmented pickers and date pickers stay system controls. Inputs are for non-sensitive text; password/file inputs are ignored. `send(...)` only fills a host draft. | Host supplies the editable draft UI and decides when, whether and where to submit it. |
| Pictures | Host-loaded | `image` and `gallery` use description queries, never URLs. Client receives bytes as `InterfacePicture`; missing results show a labelled Liquid Glass placeholder. | Resolve queries, fetch images, enforce source/licensing policy and proxy bytes so the client never contacts the source. |
| Maps | Supported | `MapKit` view with labelled markers, optional route line and tappable places. No location permission or generated tracking. | No location authorization requested by the package. |
| SVG-style drawings | Supported | Bounded shapes (`path`, `rect`, `oval`, `text`), gradients, `<clipPath>`, cycle-safe `<use>`, `<filter><feDropShadow /></filter>`, transforms, motion, tap/drag/shape actions, CJK-aware text hit-boxes, and `aria-label` accessibility label. Up to 1,500 shapes; not full SVG/CSS. | None. |
| 3D scenes | Supported | Bounded RealityKit primitives (`box`, `sphere`, `cylinder`, `cone`, `ring`, `plane`, `text3d`, groups), camera, materials, rotation and tap selection. | Host app must link/run RealityKit normally. |
| Sound | Host-controllable | Generated tones via `play(...)`: up to 500 tones and 60 seconds; neutral WAV playback through `AVAudioPlayer`. | Host may replace `session.play` and must manage audio-session policy; no microphone or media permissions. |
| Progressive previews | Supported | `compile(reply, true, code)` emits versions while a reply arrives; open tags/marks are closed, complete statements run, and common TypeScript annotations are erased on parse retry. Leading prose waits up to 8,000 chars for an open `<script>`. `createStreamCompiler(page)` deduplicates frames and enforces the 64 KB wire cap. Session preserves state and part identity across `show(_:isGrowing:)`. | Feed growing versions to one session; show host text while incomplete or failed. |
| Saved state | Supported | `session.saved` contains user-changed values as JSON; pass it to the next session. `session.contextSummary(maxCharacters:)` provides a bounded plain-text state snapshot for follow-up turns. Limited to 32,000 characters. | Persist on `didChange`, decide retention scope, and attach any follow-up summary explicitly. |
| Text-and-lines readings | Supported | `readings()` returns Markdown text plus `InterfaceLine` values (text, heading, cells, meter, mark) for constrained displays such as glasses. | Render or transmit the returned lines. |
| Failure fallback | Supported | Local script/tag failures degrade to text/"—"; engine timeout (4 s) or invalid tree makes the session fail and shows the host's reply text. | Keep the plain text beside the interface. |
| Runtime sandbox | Enforced | No imports, network, storage, `eval`, `alert()`, HTML canvas or image URLs. Engine globals are frozen before program start; only JSON patches leave. Per-run limits below. | Do not relax bundle or runtime checks; keep `runtime.json` and `guide.txt` regenerated. |

## Runtime limits

| Limit | Value |
| --- | --- |
| Program start | 2,000,000 steps, 8,000,000 entries/characters, 1.5 s |
| Person event | Same budgets, 1 s |
| Timer | 500,000 steps, 2,000,000 entries/characters, 0.25 s; 200 timers |
| Parts and depth | 3,000 parts, depth 24 |
| Strings | 20,000 characters per text, 200,000 for any string |
| Chart / table / drawing | 2,000 points, 6,000 cells, 1,500 shapes |
| Sound | 500 tones, 60 s |
| Draft / saved state | 4,000 / 32,000 characters |
| Server QuickJS | 32 MB memory, 256 KB stack |
| Wire program size | Keep within 64,000 characters on the host side |

## Not supported

- HTML, CSS layout, a web view, or arbitrary web component behavior.
- Model-provided image URLs, network calls, filesystem access, credentials, cookies, storage, `eval` or `alert()`.
- Automatic submission of generated drafts; arbitrary Swift execution.
- Old JSON-document authoring, JSON repair/validation, Foundation Models providers, OpenAI-compatible HTTP provider, transaction calculation registries or the weather demo; those were removed in the Markdown+JSX+JS refactor.
- Pixel parity with web designs, or guaranteed behavior on OS versions older than iOS/macOS 26.
