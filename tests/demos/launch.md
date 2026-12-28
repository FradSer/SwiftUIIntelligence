## Launch checklist

<script>
const [tasks, setTasks] = useState([
  { name: "Update the changelog", done: true },
  { name: "Tag the release", done: false },
]);
const done = tasks.filter(t => t.done).length;
const flip = i => setTasks(tasks.map((t, j) => j === i ? { ...t, done: !t.done } : t));
</script>

{done}/{tasks.length} done

{tasks.map((t, i) => <checkbox key={t.name} checked={t.done} onChange={() => flip(i)}>{t.name}</checkbox>)}

<progress label="Progress" value={done} max={tasks.length} />
