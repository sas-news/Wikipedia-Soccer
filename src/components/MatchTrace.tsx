import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import SoccerBall from './SoccerBall';

type Player = 1 | 2;
type Step = [number | null, number | null];

interface Props {
  history: Array<{ title: string; player: Player }>;
  goals: [string, string];
  winner: Player;
}

const ROW = 60;
const TRACK = 132;
const PAD = 20;
const TEMPO_MS = 550;

/** 0 = Player 1 のゴール、1 = Player 2 のゴール。両ゴールへの近さの比で決める */
function position(step: Step | undefined): number {
  if (!step) return 0.5;
  const [a, b] = step;
  if (a === 0) return 0;
  if (b === 0) return 1;
  if (a === null && b === null) return 0.5;
  // 片方だけ遠すぎて測れないときは、測れた方に寄せる
  const x = a ?? (b as number) + 2;
  const y = b ?? (a as number) + 2;
  // 2乗で比べて、1手の差がはっきり横の動きに出るようにする
  return (x * x) / (x * x + y * y);
}

const left = (n: number | null) => (n === null ? '遠い' : n === 0 ? 'ゴール' : `あと${n}手`);

/** 試合の流れ。ボールが二つのゴールの間をどう動いたかを、1手ずつたどって見せる */
export default function MatchTrace({ history, goals, winner }: Props) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const last = history.length - 1;
  const key = JSON.stringify([history.map((h) => h.title), goals]);

  useEffect(() => {
    const ac = new AbortController();
    const [pages, g] = JSON.parse(key) as [string[], [string, string]];
    setSteps(null);
    setFailed(false);
    const start = (s: Step[]) => {
      setSteps(s);
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || pages.length > 40;
      setAt(still ? pages.length - 1 : 0);
      setPlaying(!still);
    };
    fetch('/api/trace', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pages, goals: g }), signal: ac.signal,
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { steps: Step[] }) => start(d.steps))
      .catch(() => {
        if (ac.signal.aborted) return;
        setFailed(true);
        start(pages.map(() => [null, null]));
      });
    return () => ac.abort();
  }, [key]);

  useEffect(() => {
    if (!playing) return;
    if (at >= last) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => setAt((n) => n + 1), TEMPO_MS);
    return () => window.clearTimeout(t);
  }, [playing, at, last]);

  // 再生中はボールの行を見える位置に保つ（ページ全体は動かさない）
  useEffect(() => {
    const el = box.current;
    if (el && playing) el.scrollTo({ top: at * ROW - el.clientHeight / 2 + ROW / 2, behavior: 'smooth' });
  }, [at, playing]);

  const x = (i: number) => PAD + position(steps?.[i]) * (TRACK - PAD * 2);
  const y = (i: number) => i * ROW + ROW / 2;

  return (
    <section className="text-left rounded-xl border border-gray-200 overflow-hidden" aria-label="試合の流れ">
      <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-200">
        <h2 className="text-sm font-bold text-gray-900">試合の流れ</h2>
        <button
          onClick={() => { setAt(0); setPlaying(true); }}
          disabled={!steps || playing}
          className="inline-flex items-center gap-1 text-xs font-bold text-gray-600 hover:text-gray-900 disabled:opacity-40"
        >
          <RotateCcw className="w-3.5 h-3.5" /> もう一度再生
        </button>
      </div>
      <div className="flex justify-between gap-3 px-3 py-1.5 text-xs font-bold border-b border-gray-200">
        <span className="text-red-700 min-w-0 truncate">← P1 {goals[0]}</span>
        <span className="text-blue-700 min-w-0 truncate">P2 {goals[1]} →</span>
      </div>
      {failed && <p className="px-3 py-2 text-xs text-gray-600">ゴールまでの近さを調べられなかったため、通った順だけ表示しています。</p>}
      <div ref={box} className="max-h-72 overflow-y-auto overscroll-contain">
        <div className="relative flex">
          <div
            className="flex-none relative border-x-4 border-l-red-500 border-r-blue-500"
            style={{ width: TRACK, height: history.length * ROW, boxSizing: 'content-box', background: `repeating-linear-gradient(#1f7a47 0 ${ROW}px, #1c7041 ${ROW}px ${ROW * 2}px)` }}
          >
            <svg width={TRACK} height={history.length * ROW} className="absolute inset-0" aria-hidden>
              <line x1={TRACK / 2} x2={TRACK / 2} y1={0} y2={history.length * ROW} stroke="#fff" strokeOpacity={0.35} strokeWidth={2} strokeDasharray="4 6" />
              {steps && history.slice(1, at + 1).map((h, i) => (
                <line key={i} x1={x(i)} y1={y(i)} x2={x(i + 1)} y2={y(i + 1)} stroke={h.player === 1 ? '#fca5a5' : '#93c5fd'} strokeWidth={4} strokeLinecap="round" />
              ))}
              {steps && history.slice(0, at + 1).map((_, i) => <circle key={i} cx={x(i)} cy={y(i)} r={5} fill="#fff" />)}
            </svg>
            {steps && (
              <span
                aria-hidden
                className="absolute motion-safe:transition-all duration-300 ease-out"
                style={{ left: x(at), top: y(at), transform: 'translate(-50%, -50%)' }}
              >
                <SoccerBall size={26} />
              </span>
            )}
          </div>
          <ol className="flex-1 min-w-0">
            {history.map((h, i) => {
              const s = steps?.[i];
              const own = s?.[h.player - 1];
              const goal = i === last;
              return (
                <li
                  key={i}
                  style={{ height: ROW }}
                  className={`px-3 flex flex-col justify-center border-b border-gray-100 last:border-0 transition-opacity ${i <= at ? '' : 'opacity-25'}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <a
                      href={`https://ja.wikipedia.org/wiki/${encodeURIComponent(h.title)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`text-sm font-bold truncate hover:underline ${i === 0 ? 'text-gray-900' : h.player === 1 ? 'text-red-700' : 'text-blue-700'}`}
                    >
                      {h.title}
                    </a>
                    {i === 0 && <span className="flex-none text-xs text-gray-500">スタート</span>}
                    {goal && i > 0 && (
                      <span className={`flex-none text-xs font-bold text-white rounded px-1.5 py-0.5 ${winner === 1 ? 'bg-red-600' : 'bg-blue-600'}`}>
                        {h.player === winner ? 'ゴール！' : 'オウンゴール'}
                      </span>
                    )}
                    {!goal && i > 0 && own === 1 && (
                      <span className="flex-none text-xs font-bold bg-amber-200 text-amber-950 rounded px-1.5 py-0.5">チャンス</span>
                    )}
                  </div>
                  {s && !failed && (
                    <p className="text-xs whitespace-nowrap">
                      <span className="text-red-700">P1 {left(s[0])}</span>
                      <span className="text-gray-400 mx-1.5">/</span>
                      <span className="text-blue-700">P2 {left(s[1])}</span>
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
