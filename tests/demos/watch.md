<script>
const [size, setSize] = useState("41 mm");
const models = {
  "41 mm": { width: 41, height: 35, depth: 10.7, weight: 32 },
  "45 mm": { width: 45, height: 38, depth: 10.7, weight: 39 },
};
const m = models[size];
const s = 4;
</script>

The case is **{m.width} × {m.height} × {m.depth} mm**.

<picker label="Case" options={Object.keys(models)} value={size} onChange={setSize} />

<svg viewBox="0 0 260 220" label="Case size">
  <rect x={130 - m.height * s / 2} y={110 - m.width * s / 2} width={m.height * s} height={m.width * s} rx="34" fill="none" stroke="currentColor" strokeWidth="3" />
  <line x1={130 - m.height * s / 2} y1="212" x2={130 + m.height * s / 2} y2="212" stroke="gray" />
  <text x="130" y="206" textAnchor="middle" fontSize="12">{m.height} mm</text>
  <text x="222" y="112" fontSize="12">{m.width} mm</text>
</svg>

<table data={Object.entries(models).map(([name, v]) => ({ Case: name, Width: v.width, Weight: v.weight + " g" }))} />

<gallery>
  <image query="smartwatch front view on white background" caption="Front" />
  <image query="smartwatch side view showing crown" caption="Side" />
  <image query="smartwatch on wrist" caption="On the wrist" />
</gallery>
