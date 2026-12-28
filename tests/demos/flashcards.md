<script>
const decks = {
  基础: [
    { front: "Gracias", back: "谢谢", note: "最常用的礼貌表达" },
    { front: "Buenos días", back: "早上好", note: "中午前使用" },
    { front: "Por favor", back: "请", note: "请求时加在句首或句尾" },
  ],
  出行: [
    { front: "¿Dónde está la estación?", back: "车站在哪里？", note: "estación 指车站/地铁站" },
    { front: "La cuenta, por favor", back: "请结账", note: "餐厅常用" },
  ],
};
const [deck, setDeck] = useState("基础");
const [index, setIndex] = useState(0);
const [revealed, setRevealed] = useState(false);
const [mastered, setMastered] = useState([]);
const cards = decks[deck];
const safeIndex = index % cards.length;
const card = cards[safeIndex];
const key = `${deck}:${card.front}`;
const isMastered = mastered.includes(key);
const total = decks.基础.length + decks.出行.length;
</script>

<progress label="已掌握" value={mastered.length} max={total} color="green" />

<picker label="词组分类" options={["基础", "出行"]} value={deck} onChange={(next) => { setDeck(next); setIndex(0); setRevealed(false); }} />

<card title={`${deck} · ${safeIndex + 1} / ${cards.length}`}>
  <text size="huge" align="center">{card.front}</text>
  {revealed ? (
    <box align="center" gap="small">
      <text size="large" weight="bold">{card.back}</text>
      <caption color="secondary">{card.note}</caption>
    </box>
  ) : (
    <caption color="secondary" align="center">点击「显示释义」查看答案</caption>
  )}
  <row justify="center">
    <button onClick={() => setRevealed(!revealed)}>{revealed ? "隐藏释义" : "显示释义"}</button>
    <button variant="primary" onClick={() => {
      if (!isMastered) setMastered([...mastered, key]);
      setIndex((safeIndex + 1) % cards.length);
      setRevealed(false);
    }}>{isMastered ? "下一张" : "记住了"}</button>
  </row>
</card>
