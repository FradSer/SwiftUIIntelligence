<script>
const [day, setDay] = useState(172);
const lat = 40.7;
const rad = Math.PI / 180;
const tilt = -23.44 * Math.cos((360 / 365) * (day + 10) * rad);
const angle = Math.acos(-Math.tan(lat * rad) * Math.tan(tilt * rad)) / rad;
const hours = (2 * angle) / 15;
const sunset = 12 + hours / 2;
const date = new Date(2026, 0, 1 + day);
const label = date.toLocaleDateString("en-US", { month: "long", day: "numeric" });
const hm = h => `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;
const warmth = Math.round(hours * 4);
</script>

On **{label}** the sun sets at about **{hm(sunset)}** (solar time), after {hours.toFixed(1)} hours of daylight.

<slider label="Day of the year" value={day} onChange={setDay} min={0} max={364} format={() => label} />

<svg viewBox="0 0 320 180" aria-label={`Sunset on ${label}`}>
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={`hsl(${220 - warmth}, 60%, 30%)`} />
      <stop offset="70%" stopColor={`hsl(${20 + warmth / 4}, 90%, 60%)`} />
      <stop offset="100%" stopColor="#ffd27a" />
    </linearGradient>
  </defs>
  <rect width="320" height="180" fill="url(#sky)" />
  <circle cx={160 + tilt * 4} cy="128" r="20" fill="#fff1c1" />
  <rect y="130" width="320" height="50" fill="#1b2a41" />
</svg>
