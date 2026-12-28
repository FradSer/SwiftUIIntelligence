当前月供约为 **¥{num(monthly, 0)}**，总利息 **¥{num(totalInterest / 10000, 1)} 万**。

<script>
const [principalWan, setPrincipalWan] = useState(200);
const [rate, setRate] = useState(3.2);
const [years, setYears] = useState(30);
const budget = 10000;
const principal = principalWan * 10000;
const monthlyRate = rate / 100 / 12;
const months = years * 12;
const factor = (1 + monthlyRate) ** months;
const monthly = (principal * monthlyRate * factor) / (factor - 1);
const totalInterest = monthly * months - principal;
const status = monthly <= budget ? "预算内" : "超出预算";
const rateSeries = [2.6, 3.0, 3.2, 3.5, 4.0].map((r) => {
  const mr = r / 100 / 12;
  const f = (1 + mr) ** months;
  return { rate: `${r}%`, payment: round((principal * mr * f) / (f - 1), 0) };
});
</script>

<row>
  <stat label="预估月供" value={monthly} unit="¥" note={status} color={monthly <= budget ? "green" : "orange"} />
  <stat label="总利息" value={totalInterest / 10000} unit="万" />
</row>

<card title="贷款参数">
  <slider label="贷款本金 (万)" min={50} max={500} step={10} value={principalWan} onChange={setPrincipalWan} />
  <slider label="年利率 (%)" min={2.0} max={5.5} step={0.1} value={rate} onChange={setRate} />
  <picker label="贷款年限" options={[10, 20, 30].map(y => ({ label: `${y}年`, value: y }))} value={years} onChange={setYears} />
</card>

<chart type="bar" title="不同利率下的月供" data={rateSeries} x="rate" y="payment" unit="¥">
  <ReferenceLine y={budget} label="预算线 ¥10,000" stroke="red" />
</chart>

<button variant="primary" onClick={() => send(`贷款 ${principalWan} 万、利率 ${rate}%、${years} 年，月供 ¥${num(monthly, 0)}（${status}）。`)}>使用该方案继续测算</button>
