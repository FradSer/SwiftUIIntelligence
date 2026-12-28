把 M2 iPad 升级到 M4，实际净支出多出 **¥{num(extra)}**，主要贵在主机和妙控键盘；Apple Pencil 可以沿用，旧配件还能回血。

<script>
const [sellOld, setSellOld] = useState(true);
const m2 = 4300;
const keyboard = 1600;
const pencil = 650;
const tradeIn = sellOld ? 1000 : 0;
const m4 = 6700 + keyboard + pencil - tradeIn;
const extra = m4 - m2;
const pct = `成本增加约 ${Math.round((extra / m2) * 100)}%`;
const bars = [
  { name: "M2", price: m2 },
  { name: "M4", price: m4 },
];
</script>

## 实际升级成本

按照目前国内二手市场报价，以 256GB Wi‑Fi 版本为基准，配件采用二手购入的估算价格：

| 项目 | M2 方案 | M4 方案 |
| :-- | --: | --: |
| iPad 主机 | ¥4,300 | ¥6,700 |
| 妙控键盘 | 已有 | ¥1,600 |
| Apple Pencil | 已有 | ¥650 |
| 出售旧配件 | — | {sellOld ? "−¥1,000" : "—"} |
| **净支出** | **¥4,300** | **¥{num(m4)}** |

目前京东二手 M2 256GB 报价约 ¥4,300，M4 256GB 约 ¥6,688–7,009。

<badge icon="link" color="red">pro.m.jd.com +1</badge>

<card>
  <text color="secondary">预计实际购置成本</text>
  <chart type="bar" horizontal data={bars} x="name" y="price" unit="¥" colors={["blue"]} />
  <divider />
  <stat label="全面升级需要额外支出" value={extra} unit="¥" note={pct} />
</card>

<toggle label="出售旧配件抵扣" checked={sellOld} onChange={setSellOld} />
