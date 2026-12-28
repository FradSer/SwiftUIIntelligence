# SwiftUIIntelligence product brief

SwiftUIIntelligence lets a model answer with ordinary Markdown plus JSX and JavaScript. The host compiles that reply into a portable program and a plain-text version that say the same thing. Apple clients run the program in a closed JavaScriptCore engine and draw it with native SwiftUI; every other reader keeps the Markdown.

This replaces the earlier JSON-document SDK. The product is now a Markdown + JSX + JavaScript interface layer, not a structured-document schema or a model provider.

## Goals

- Make model replies useful on the first read and interactive when changing a value, comparing options or exploring data helps.
- Keep the reply useful without JavaScript: text, initial values, tables and descriptions carry the same answer for every reader, device, log and preview.
- Draw with native SwiftUI on iOS 26 and macOS 26. No HTML, CSS layout or web view.
- Let a reply grow progressively while remaining usable, preserving state and part identity across longer versions.
- Keep generated programs untrusted. The runtime closes the engine, enforces step/time/memory limits, emits only JSON patches, and falls back to the reply text on failure.
- Make pictures host-owned. The model writes descriptions; the host finds and loads bytes, so generated content never chooses or contacts an arbitrary site.
- Keep drafts inspectable. `send(...)` only fills a host draft; the person decides whether to submit it.

## Host and client contract

The host or server:

1. Gives `interfaceGuide` to a model only when the reader can draw interfaces.
2. Calls `compile(reply)` for every reply, even for clients that draw nothing, because a model can repeat markup from earlier turns.
3. Draws the program in QuickJS when it needs the starting text, picture-description queries and whether the reply is an interface.
4. Sends the reply text, plus `{ version: 3, program, images }` only when the client supports that version and the reply is an interface.
5. Resolves picture queries and proxies picture bytes.
6. Supplies a Markdown renderer for the host's own typography and link policy.

The Swift client:

1. Decodes `InterfaceDocument` beside the text and creates one `InterfaceSession` per reply.
2. Shows `InterfaceView` while the session is running and the reply text when it fails or the document version is unsupported.
3. Feeds longer versions into the same session with `show(_:isGrowing:)`.
4. Persists `session.saved` on change and restores it into the next session.
5. Renders Markdown and link behavior through the host's `words` closure, and loads pictures through the host's `picture` closure.
6. Keeps generated drafts under user control, never auto-submitting them.
7. Can ask `readings()` for Markdown text and `InterfaceLine` values for small text-and-bars displays.

## Supported experience

- Markdown paragraphs and inline formatting, with JSX components between paragraphs and shared-scope JavaScript in `<script>` blocks.
- React-style hooks (`useState`, `useEffect`, `useMemo`, `useRef`, timers), user-defined components and guide helpers for numbers, dates and collections.
- Native layout, values, tables, charts, controls, pictures by description, maps, SVG-style drawings, bound RealityKit scenes and generated tones.
- Progressive previews that only grow, local failure handling, versioned saved state, editable drafts and text-and-lines readings.
- Native Liquid Glass surfaces across cards, chips, controls, disclosures, inputs and picture placeholders, with system controls, Reduce Motion and Reduce Transparency handling.

## Non-goals and boundaries

- No HTML page, CSS engine, web view or arbitrary Swift execution.
- No imports, network, filesystem, credentials, cookies, storage, `eval`, `alert()` or HTML canvas in generated programs.
- No model-authored image URLs or automatic draft submission.
- No built-in model provider, Foundation Models adapter, JSON-document schema, JSON repair, business calculation registry or weather demo in this package.
- No claim that a drawing, chart or 3D scene looks pixel-identical to a web version.
- No private test content, model keys in source, cloud resources or changes to system security/privacy settings.

## Evidence and quality

Generated or synthetic fixtures and recorded simulator output must be labelled as such.

Current verification covers Node compiler/runtime tests, Swift Testing unit tests, JavaScriptCore-vs-Node parity checks including hostile and nonterminating programs, example-app simulator rendering and streaming previews. Physical-device audio playback, VoiceOver, RTL layouts and live model generation are not verified.

## Licensing

The compiler, runtime, Swift engine and SwiftUI views are adapted from the MIT-licensed `intelligent-ui` package from `RayNeoHQ/xiaolei-next#168`. The rest of the repository is private and unlicensed. See `THIRD_PARTY_NOTICES.md` and `third_party/IntelligentUI-LICENSE`.
