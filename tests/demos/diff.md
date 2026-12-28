Here is what changed.

<script>
const before = "The meeting is on Tuesday at 10 in the large room.";
const after = "The meeting is on Thursday at 10:30 in the small room.";
const [showOld, setShowOld] = useState(true);
function diff(a, b) {
  const x = a.split(" "), y = b.split(" ");
  const t = Array.from({ length: x.length + 1 }, () => Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { out.push({ kind: "same", text: x[i] }); i++; j++; }
    else if (j >= y.length || (i < x.length && t[i + 1][j] >= t[i][j + 1])) out.push({ kind: "removed", text: x[i++] });
    else out.push({ kind: "added", text: y[j++] });
  }
  return out;
}
const words = diff(before, after);
</script>

<toggle label="Show removed words" checked={showOld} onChange={setShowOld} />

<text>
{words.filter(w => showOld || w.kind !== "removed").map((w, i) =>
  w.kind === "added" ? <ins key={i}>{w.text} </ins> : w.kind === "removed" ? <del key={i}>{w.text} </del> : <span key={i}>{w.text} </span>
)}
</text>

{words.filter(w => w.kind !== "same").length} words differ.
