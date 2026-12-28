<script>
const [hour, setHour] = useState(12);
const t = (hour - 6) / 12;
const sunX = 36 + t * 228;
const sunY = 114 - Math.sin(t * Math.PI) * 76;
const altitude = Math.round(Math.sin(t * Math.PI) * 65);
const phase = hour < 9 ? "清晨" : hour < 15 ? "正午" : "傍晚";
</script>

**{hour}:00**（{phase}）太阳高度角约 **{altitude}°**。

<card title="太阳轨迹示意图">
  <svg viewBox="0 0 300 150" aria-label={`${hour} 点太阳高度 ${altitude} 度`}>
    <defs>
      <clipPath id="sky-window">
        <rect x="10" y="10" width="280" height="108" rx="16" />
      </clipPath>
      <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={hour < 8 || hour > 16 ? "#2b2d42" : "#1d3557"} />
        <stop offset="100%" stopColor={hour < 8 || hour > 16 ? "#e07a5f" : "#457b9d"} />
      </linearGradient>
      <filter id="sun-glow">
        <feDropShadow dx="0" dy="2" stdDeviation="5" floodColor="#ffd166" floodOpacity="0.65" />
      </filter>
      <symbol id="cloud">
        <ellipse cx="0" cy="0" rx="22" ry="9" fill="#ffffff" opacity="0.55" />
        <circle cx="-10" cy="-4" r="9" fill="#ffffff" opacity="0.55" />
        <circle cx="6" cy="-6" r="11" fill="#ffffff" opacity="0.55" />
      </symbol>
    </defs>
    <g clipPath="url(#sky-window)">
      <rect x="10" y="10" width="280" height="108" fill="url(#sky-grad)" />
      <path d="M 36 114 Q 150 -38 264 114" fill="none" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.45" />
      <use href="#cloud" x="78" y="48" />
      <use href="#cloud" x="224" y="42" />
      <circle cx={sunX} cy={sunY} r="14" fill="#ffd166" filter="url(#sun-glow)" />
    </g>
    <text x="150" y="138" textAnchor="middle" fontSize="13">{phase} · {hour}:00（高度 {altitude}°）</text>
  </svg>
  <slider label="时间 (时)" min={6} max={18} step={1} value={hour} onChange={setHour} />
</card>
