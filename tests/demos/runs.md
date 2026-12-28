Your 5K got **2:21** faster over eight runs.

<script>
const runs = [
  { date: "Sep 7", time: 1712 }, { date: "Sep 14", time: 1698 }, { date: "Sep 21", time: 1705 },
  { date: "Sep 28", time: 1671 }, { date: "Oct 5", time: 1650 }, { date: "Oct 12", time: 1662 },
  { date: "Oct 19", time: 1610 }, { date: "Oct 26", time: 1571 },
];
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const [picked, setPicked] = useState(runs.length - 1);
const run = runs[picked];
const change = picked ? run.time - runs[picked - 1].time : 0;
</script>

<chart type="line" title="5K time" data={runs} x="date" y="time" format={clock} selected={picked} onSelect={setPicked} />

<row>
  <stat label={run.date} value={clock(run.time)} />
  <stat label="Pace" value={clock(run.time / 5)} unit="/km" />
  <stat label="Since the run before" value={change ? `${change > 0 ? "+" : "−"}${Math.abs(change)} s` : "—"} trend={change > 0 ? "up" : "down"} />
</row>
