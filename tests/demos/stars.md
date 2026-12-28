Earth turns about 15° an hour, so stars draw arcs around the pole. Drag the exposure to see how long the trails get.

<script>
const [minutes, setMinutes] = useState(30);
const degrees = minutes * 0.25;
const stars = Array.from({ length: 70 }, (_, i) => {
  const r = 12 + ((i * 47) % 140);
  const a = (i * 137.5) % 360;
  return { r, a, w: 0.6 + (i % 4) * 0.4 };
});
const point = (r, a) => [160 + r * Math.cos((a * Math.PI) / 180), 160 - r * Math.sin((a * Math.PI) / 180)];
const arc = ({ r, a }) => {
  const [x1, y1] = point(r, a);
  const [x2, y2] = point(r, a + degrees);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${degrees > 180 ? 1 : 0} 0 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};
</script>

<slider label="Exposure" value={minutes} onChange={setMinutes} min={1} max={480} unit="min" />

<svg viewBox="0 0 320 320" aria-label={`Star trails of ${degrees.toFixed(1)}° around the pole`}>
  <rect width="320" height="320" fill="#0b1026" rx="16" />
  {stars.map((s, i) => <path key={i} d={arc(s)} stroke="white" strokeWidth={s.w} strokeLinecap="round" fill="none" />)}
  <circle cx="160" cy="160" r="2" fill="gold" />
</svg>

At {minutes} minutes each star moves **{degrees.toFixed(1)}°**.
