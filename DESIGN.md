# SwiftUIIntelligence design

A reply is a message first. The Markdown must read cleanly on its own; JSX and JavaScript add native controls, charts, drawings and other parts only where they make the answer easier to use. Text and interface are two expressions of the same reply, not a document with a fallback.

## Rendering principles

- **Native components only.** JSX maps to a bounded native vocabulary in `Sources/SwiftUIIntelligenceViews`. No HTML, CSS layout or web view.
- **Host owns words and links.** `InterfaceView` renders Markdown through the host's `words` closure. The host chooses its Markdown library, typography, selection behavior and link policy.
- **Host owns pictures.** The model writes a description; `picture` resolves it to `InterfacePicture` bytes and source title. A missing picture stays a labelled placeholder. The client never fetches a model-written URL.
- **Host owns drafts.** `send(...)` passes text to the host. The host puts it in an editable draft and never submits automatically.
- **State belongs to the person.** Controls update immediately, state survives longer versions and is persisted through `session.saved`. A failed program keeps the last usable parts until a later version recovers, or the host shows the reply text.

## System presentation

- Use SwiftUI system controls, system fonts, Dynamic Type, semantic colors and adaptive layout. Controls (slider, stepper, toggle, picker, menu, date) stay system controls; shared views style values, badges, progress, tables and charts so replies look consistent across apps.
- Surfaces use native Liquid Glass throughout, gathered in `GlassEffectContainer` at the reply root (and locally inside chart guide annotations). Cards (`InterfaceCardSurface`) use regular glass with concentric corners, a 20pt minimum radius and 16pt inset; an optional tint is subtle and card-owned only. Badges, source chips and chart reference-line pills use quiet glass capsules (`InterfaceGlassChip`); buttons, menus, multi-select pickers and date buttons use system glass button styles; disclosures open from a glass capsule row (`InterfaceDisclosureStyle`); non-swatch framed boxes, chart touch tooltips, map containers/selected-place pills, default 3D scene backdrops, image placeholders and text inputs use `InterfaceGlassSurface`. No legacy `.regularMaterial` or `.ultraThinMaterial` surfaces are used. Plain layout containers add no enclosing surface.
- Keep glass legible in dark and light appearances and under Reduce Transparency: cards fall back to an opaque system background with a subdued tint and hairline stroke, glass chips fall back to a solid capsule, and `InterfaceGlassSurface` gives disclosures, text inputs, image placeholders and demo chrome an opaque surface with hairline stroke.
- Respect Reduce Motion: remove insertion, value, disclosure, image and map-camera animations and stop self-running drawing motion. Parts that change faster than an animation skip the animation to avoid lag.
- Charts, tables, drawings, maps, scenes and galleries occupy the available width, adapt to compact screens, and keep labels and values readable. Tables with flexible columns fill the width with hairline separators and aligned numeric columns; wider tables scroll horizontally.
- A single-series horizontal bar chart with non-negative values draws as tidy rows (label, capsule track, value); other charts use Swift Charts with rounded bars. Stats use a large bold value that scales down when needed, badges are quiet capsule chips, and progress bars use a capsule track with a gradient fill.
- Root parts stack with 16pt spacing so prose, tables and cards share one rhythm.
- Use accessible labels for symbols, charts, drawings, images and tappable shapes; the SVG `aria-label`/drawing label is the accessible fallback.

## Progressive replies

- Show what is complete and only grow. Open tags count as closed, open Markdown marks receive an end, and completed statements work immediately.
- Keep part identity stable across versions so focus, entered control values and animations do not reset.
- A preview that does not compile or exceeds limits never replaces good content with a broken tree.
- Timers run only while an active view is on screen (`isActive`, scene phase). Only one view of a session should be active.

## Failure behavior

- A script statement that cannot be parsed loses only itself.
- A value that cannot be computed renders as "—", never zero or "no".
- A failing event handler preserves prior state.
- Code blocks and formula braces remain literal.
- If the engine is silent for four seconds, the session falls back to the reply text instead of leaving a frozen interface.

## Example app

The example app is a dark-first ChatGPT-style chat shell, not a model product. A calm canvas with a soft ambient color wash gives the glass light to refract: an opaque header scrim with glass circle buttons and an appearance toggle sits over a glass prompt bubble, the compiled reply in a live session, a floating glass composer over a bottom fade, and a glass catalogue sheet on the same backdrop. Light appearance keeps the same structure with a lighter wash. It ships eighteen compiled replies from `tests/demos/`; `upgrade` is the default and pairs host-drawn Markdown prose and a table with a source badge, a card holding horizontal bar rows, a divider, a large stat and a toggle. The Streaming screen replays 17 compiled frames of the sunset reply into one session. A button using `send(...)` fills the composer draft. The host Markdown renderer in the demo handles headings, paragraphs, nested and task lists, quotes, code, tables, lightweight native math/LaTeX display (no WebView) and inline styling; real apps supply their own. Launch arguments: `--demo <id>`, `--stream`, `--appearance light|dark`, `--catalogue`, `--scroll-bottom`.
