<script>
const [shift, setShift] = useState(9);
const cities = [
  { name: "San Francisco", offset: -8 },
  { name: "London", offset: 0 },
  { name: "Singapore", offset: 8 },
];
const local = (utc, offset) => ((utc + offset) % 24 + 24) % 24;
const isDay = h => h >= 9 && h < 18;
const overlap = range(24).filter(utc => cities.every(c => isDay(local(utc, c.offset))));
const two = n => String(n).padStart(2, "0") + ":00";
</script>

There is {overlap.length ? `an overlap of ${overlap.length} hours` : "no hour when all three offices are open"}. Slide to find the least bad time.

<slider label="Time in London" value={shift} onChange={setShift} min={0} max={23} format={two} />

<row>
  {cities.map(c => {
    const h = local(shift, c.offset);
    return (
      <card key={c.name} title={c.name}>
        <stat label={isDay(h) ? "Working hours" : h < 7 || h > 22 ? "Asleep" : "Awake"} value={two(h)} color={isDay(h) ? "green" : h < 7 || h > 22 ? "red" : "orange"} />
      </card>
    );
  })}
</row>
