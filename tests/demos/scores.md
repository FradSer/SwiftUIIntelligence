<script>
const scores = [48, 52, 57, 61, 64, 66, 68, 71, 73, 75, 76, 79, 82, 84, 88, 91, 95, 98];
const [passMark, setPassMark] = useState(60);
const passed = scores.filter((s) => s >= passMark).length;
const ratio = passed / scores.length;
const mean = avg(scores);
</script>

当前及格线 **{passMark} 分**下，共 **{passed} / {scores.length}** 人通过（通过率 **{percent(ratio, 0)}**）。

<card title="成绩概况">
  <row align="center">
    <progress ring label="通过率" value={passed} max={scores.length} color={ratio >= 0.75 ? "green" : "orange"} />
    <box gap="small">
      <stat label="平均分" value={round(mean, 1)} unit="分" />
      <caption color="secondary">最高 {max(scores)} · 最低 {min(scores)}</caption>
    </box>
  </row>
  <divider />
  <slider label="及格线 (分)" min={40} max={90} step={5} value={passMark} onChange={setPassMark} />
</card>

<card title="分数段分布">
  <chart type="histogram" data={scores} bins={6}>
    <ReferenceArea y1={0} y2={2} label="低频区" fill="orange" />
    <ReferenceLine y={4} label="目标人数" stroke="green" />
  </chart>
</card>
