<script>
const stops = [
  { lat: 34.9671, lng: 135.7727, title: "伏见稻荷大社", note: "08:00 · 千本鸟居清晨人最少", time: "08:00" },
  { lat: 34.9949, lng: 135.7850, title: "清水寺", note: "10:30 · 清水舞台俯瞰京都市区", time: "10:30" },
  { lat: 35.0037, lng: 135.7786, title: "祇园花见小路", note: "13:00 · 午餐与町家街景", time: "13:00" },
  { lat: 35.0116, lng: 135.7681, title: "鸭川三条", note: "16:30 · 河岸散步与日落", time: "16:30" },
];
const [selected, setSelected] = useState(0);
const current = stops[selected];
</script>

按由南向北的顺路路线安排，减少往返折腾，预计步行约 **6.4 km**。

<card title="京都一日路线">
  <map places={stops} route={stops.map(s => [s.lat, s.lng])} onSelect={(index) => setSelected(index)} />
  <row>
    <badge color="blue">{current.time}</badge>
    <text weight="bold">{current.title}</text>
  </row>
  <caption color="secondary">{current.note}</caption>
</card>

<timeline>
  {stops.map((s) => (
    <item key={s.time} title={s.title} description={s.note} />
  ))}
</timeline>

<gallery>
  <image query="Fushimi Inari shrine torii gates Kyoto morning" alt="伏见稻荷大社" />
  <image query="Kiyomizu-dera temple Kyoto view" alt="清水寺" />
  <image query="Gion Kyoto traditional street lantern" alt="祇园街景" />
</gallery>

<button variant="primary" onClick={() => send(`按这个京都一日路线帮我安排午餐和交通：${stops.map(s => s.time + " " + s.title).join(" → ")}`)}>生成行程草稿</button>
