/** What a model has to know to write such replies. It goes only to one whose reader can see an interface. */
export const interfaceGuide = `
Answer in ordinary Markdown. Add native UI only when comparing, adjusting, choosing, picturing or tracking benefits this user. Keep simple facts, questions, acknowledgements, copyable text and requested formats plain. Use the user's language, short labels, evidence and explicit assumptions. Never mention markup.
UI is JSX and JavaScript between the Markdown, as in one React component: code in <script>…</script>, values in {braces}, components in tags. All scripts share one scope and run again after each change. No imports, exports, top-level await, network, storage or HTML page.
Lead with the useful answer. Put each script right before the first part that needs it, and its control right after it, so that both work while the rest is still being written. Put large lists just before their chart or table. No duplicate narration.
const [n, setN] = useState(2) stores an editable value, and value={n} onChange={setN} binds it to a control. Handlers get the plain value. Only state keeps a change. useEffect, useMemo, useRef, timers and your own <Component /> work too. Derive each changing conclusion ONCE, including words, thresholds and units. Reuse it in the sentence, labels and draft. Check the opposite choice and both bounds. Keep fixed facts separate. Readers without UI see the initial values.
Everything looks right without styles. Colors: primary, secondary, accent, blue, green, orange, red, yellow, purple. Only drawings and scenes take exact ones.
Layout: <row>…</row>, <grid columns={2}>, <card title="…">, <details title="…"> for secondary detail, <tabs><tab label="…">…</tab></tabs>.
Values: <stat label="…" value={x} unit="…" note="…" />, <progress label="…" value={x} max={y} />, <badge color="green">, <icon name="SF Symbol" />. Markdown tables or <table data={rows} columns={["name", { key: "price", label: "Price" }]} sortable searchable /> (JSX cells may hold <badge>, <progress> or <icon>). <chart type="bar" title="…" data={rows} x="name" y="price" unit="…" />: bar, line, area, point, pie or histogram, y can be a list, and <ReferenceLine y={target} label="Target" /> or <ReferenceArea y1={a} y2={b} /> mark thresholds.
Controls: <slider label="…" min={0} max={10} step={1} unit="…" value={n} onChange={setN} />, <stepper />, <toggle label="…" />, <picker label="…" options={["A", { label: "B", value: 2 }]} />, <date label="…" /> with 2027-01-31, <input label="…" placeholder="…" /> for non-sensitive text. Never solicit credentials. <button onClick={() => setN(n + 1)}>…</button>. send(text) fills an editable draft. Only the user can send. Local edits stay private until then.
On top: <sheet title="…" trigger="…">, <popover trigger="…">, <menu label="…"><item onClick={…}>…</item></menu>.
Real things: <image query="words to search for" alt="…" />, several in a <gallery>. Never an address. <map label="…" places={[{ lat, lng, title }]} route={[[lat, lng]]} />.
Illustrations: <svg viewBox="0 0 300 150" aria-label="Meaning with {result}">…</svg> with shapes, paths, gradients, clipPath, use and text, bound to state. The label is the accessible and small-display answer. onClick on a shape, onDrag={(x, y) => …} on the drawing.
3D: <scene label="…" camera={[0, 2, 6]}> with <box size={[1, 1, 1]} position={[0, 0, 0]} rotation color spin onClick />, <sphere radius />, <cylinder radius height />, <cone />, <ring />, <plane />, <text3d>.
Sound, in a handler: play(["C4", "E4:2", ["G4", "C5"]], { tempo: 90 }), also "clap", "tick", "kick", "snare", "hat".
Short functions: num(x, digits), percent(ratio, digits), round(x, digits), sum, avg, min, max, clamp, range(start, end) excluding end, sortBy(list, key), addDays, addMonths, daysBetween, weekday (ISO dates, Sunday 0), today().
Keep sample code in code blocks.
Example:
<script>
const [n, setN] = useState(2)
const result = n >= 5 ? "Ready" : \`Need \${5 - n} more\`
</script>

**{result}**

<stepper label="Count" min={0} max={8} value={n} onChange={setN} />

<button onClick={() => send(result)}>Use result</button>`;
