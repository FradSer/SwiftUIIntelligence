This recipe makes 3 bagels. Set how many you want.

<script>
const [count, setCount] = useState(7);
const base = [
  { name: "Bread flour", amount: 250, unit: "g" },
  { name: "Water", amount: 150, unit: "ml" },
  { name: "Salt", amount: 5, unit: "g" },
  { name: "Dry yeast", amount: 2.5, unit: "g" },
  { name: "Honey", amount: 1, unit: "tbsp" },
];
const factor = count / 3;
const nice = x => x >= 20 ? Math.round(x / 5) * 5 : Math.round(x * 2) / 2;
</script>

<stepper label="Bagels" value={count} onChange={setCount} min={1} max={24} />

| Ingredient | For 3 | For {count} |
| :-- | --: | --: |
| Bread flour | 250 g | {nice(250 * factor)} g |
| Water | 150 ml | {nice(150 * factor)} ml |
| Salt | 5 g | {nice(5 * factor)} g |

<details title="All ingredients">
  <list>
    {base.map(b => <li key={b.name}>{b.name}: **{nice(b.amount * factor)} {b.unit}**</li>)}
  </list>
</details>
