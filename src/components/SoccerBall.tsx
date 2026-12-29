const corner = (cx: number, cy: number, r: number, turn: number) =>
  Array.from({ length: 5 }, (_, i) => {
    const a = turn + (i * 2 * Math.PI) / 5 - Math.PI / 2;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
const SPOKES = Array.from({ length: 5 }, (_, i) => (i * 2 * Math.PI) / 5 - Math.PI / 2);

/** サッカーボール。絵文字は端末ごとに見た目と大きさが変わるため、必ずこの図形を使う */
export default function SoccerBall({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="block rounded-full">
      <circle cx="50" cy="50" r="47" fill="#fff" />
      <polygon points={corner(50, 50, 17, 0)} fill="#111827" />
      {SPOKES.map((a) => (
        <g key={a}>
          <line x1={50 + 17 * Math.cos(a)} y1={50 + 17 * Math.sin(a)} x2={50 + 34 * Math.cos(a)} y2={50 + 34 * Math.sin(a)} stroke="#111827" strokeWidth="4" />
          <polygon points={corner(50 + 46 * Math.cos(a), 50 + 46 * Math.sin(a), 15, a - Math.PI / 2)} fill="#111827" />
        </g>
      ))}
      <circle cx="50" cy="50" r="47" fill="none" stroke="#111827" strokeWidth="6" />
    </svg>
  );
}
