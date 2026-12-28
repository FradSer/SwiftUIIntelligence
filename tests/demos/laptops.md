<script>
const laptops = [
  { name: "Air M4", weight: 1.24, battery: 18, score: 88, status: "推荐", tone: "green", icon: "checkmark.seal" },
  { name: "Pro 14", weight: 1.55, battery: 22, score: 96, status: "高性能", tone: "blue", icon: "bolt.fill" },
  { name: "Ultra X1", weight: 1.12, battery: 15, score: 82, status: "轻薄", tone: "purple", icon: "leaf" },
  { name: "Creator 16", weight: 2.1, battery: 10, score: 92, status: "偏重", tone: "orange", icon: "exclamationmark.triangle" },
];
</script>

按你的需求可点击表头排序，或输入关键词筛选：

<card title="笔记本对比">
  <table sortable searchable>
    <thead>
      <tr><th>机型</th><th>重量</th><th>续航</th><th>评分</th><th>状态</th></tr>
    </thead>
    <tbody>
      {laptops.map((item) => (
        <tr key={item.name}>
          <td>{item.name}</td>
          <td>{item.weight}</td>
          <td>{item.battery}</td>
          <td><progress value={item.score} max={100} color={item.tone} /></td>
          <td><badge color={item.tone} icon={item.icon}>{item.status}</badge></td>
        </tr>
      ))}
    </tbody>
  </table>
</card>
