<script>
const data = [
  { day: "Mon", p50: 82, p95: 175 },
  { day: "Tue", p50: 88, p95: 215 },
  { day: "Wed", p50: 76, p95: 160 },
  { day: "Thu", p50: 92, p95: 240 },
  { day: "Fri", p50: 79, p95: 185 },
];
const [sla, setSla] = useState(200);
const breachDays = data.filter((row) => row.p95 > sla).length;
</script>

本周 p95 平均 **{round(avg(data, "p95"), 0)} ms**，共有 **{breachDays} 天**超出 {sla} ms SLA。

<grid columns={2}>
  <statcard>
    <stat label="p50 均值" value={round(avg(data, "p50"), 0)} unit="ms" color="blue" />
  </statcard>
  <statcard>
    <stat label="超限天数" value={breachDays} unit="天" color={breachDays > 0 ? "orange" : "green"} />
  </statcard>
</grid>

<card title="API 延迟与 SLA 区间">
  <ResponsiveContainer width="100%" height={220}>
    <chart x="day" data={data} unit="ms">
      <bar dataKey="p50" name="p50" fill="blue" />
      <line dataKey="p95" name="p95" stroke="orange" />
      <ReferenceArea y1={0} y2={100} label="理想区间" fill="green" />
      <ReferenceLine y={sla} label={`SLA ${sla}ms`} stroke="red" />
    </chart>
  </ResponsiveContainer>
  <slider label="SLA 阈值 (ms)" min={150} max={280} step={10} value={sla} onChange={setSla} />
</card>

<steps>
  <step title="检查周二与周四慢查询" description="确认数据库索引与连接池上限" />
  <step title="评估缓存命中率" description="热点读接口增加短期内存缓存" />
  <step title="回归压测验证" description="确保 p95 稳定低于目标阈值" />
</steps>
