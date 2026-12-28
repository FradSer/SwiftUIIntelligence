Three against two takes six steps. Clap the top row with one hand and the bottom row with the other.

<script>
const [step, setStep] = useState(-1);
const [playing, setPlaying] = useState(false);
const three = [0, 2, 4];
const two = [0, 3];
useEffect(() => {
  if (!playing) return;
  const id = setInterval(() => setStep(s => (s + 1) % 6), 300);
  return () => clearInterval(id);
}, [playing]);
useEffect(() => {
  if (step < 0) return;
  const notes = [];
  if (three.includes(step)) notes.push("G5");
  if (two.includes(step)) notes.push("C4");
  if (notes.length) play([notes], { duration: 0.1 });
}, [step]);
const Row = ({ name, hits, color }) => (
  <row gap="small">
    <text>{name}</text>
    {[0, 1, 2, 3, 4, 5].map(i => (
      <badge key={i} color={i === step ? "orange" : hits.includes(i) ? color : "gray"}>{hits.includes(i) ? "●" : "·"}</badge>
    ))}
  </row>
);
</script>

<Row name="3" hits={three} color="blue" />
<Row name="2" hits={two} color="green" />

<button onClick={() => setPlaying(!playing)}>{playing ? "Stop" : "Play"}</button>
