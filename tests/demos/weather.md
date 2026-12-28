Lisbon is warmer all winter, but Bergen gets three times the rain.

<script>
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lisbon = { temp: [11, 12, 14, 15, 18, 21, 23, 23, 22, 18, 14, 12], rain: [100, 85, 53, 68, 54, 16, 4, 6, 33, 101, 128, 127] };
const bergen = { temp: [2, 2, 3, 6, 10, 13, 15, 14, 12, 8, 5, 2], rain: [190, 152, 170, 114, 106, 132, 148, 190, 283, 271, 259, 235] };
const [metric, setMetric] = useState("temp");
const rows = months.map((m, i) => ({ month: m, Lisbon: lisbon[metric][i], Bergen: bergen[metric][i] }));
</script>

<tabs value={metric} onChange={setMetric}>
  <tab value="temp" label="Temperature">
    <chart type="line" data={rows} x="month" y={["Lisbon", "Bergen"]} unit="°C" />
  </tab>
  <tab value="rain" label="Rain">
    <chart type="bar" data={rows} x="month" y={["Lisbon", "Bergen"]} unit="mm" />
  </tab>
</tabs>
