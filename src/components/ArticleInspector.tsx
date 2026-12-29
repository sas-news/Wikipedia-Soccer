import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import BackButton from './BackButton';
import { LEVEL_INFO, LEVEL_ORDER, type Level } from '../shared/levels';

interface Goal { title: string; genre: string; entrances: number; uses: Record<Level, number> }
interface Overview {
  collectedAt: string;
  articles: number;
  links: number;
  levels: Array<{ level: Level; count: number; p1WinRate: number; typicalMoves: number }>;
  goals: Goal[];
}
interface Match { a: string; b: string; start: string; difficulty: Level; steps: number; p1WinRate: number; typicalMoves: number }

const wiki = (t: string) => `https://ja.wikipedia.org/wiki/${encodeURIComponent(t)}`;
const Article = ({ title }: { title: string }) => (
  <a href={wiki(title)} target="_blank" rel="noopener noreferrer" className="font-bold text-gray-900 hover:underline">{title}</a>
);

/** どんなお題が、どんな基準で入っているかを見せるページ */
export default function ArticleInspector({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);

  useEffect(() => {
    fetch('/api/odai').then((r) => (r.ok ? r.json() : Promise.reject())).then(setData, () => setFailed(true));
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setMatches(null);
    Promise.all(LEVEL_ORDER.map((l) =>
      fetch(`/api/odai/matches?difficulty=${l}&title=${encodeURIComponent(open)}`).then((r) => r.json()).then((d) => d.matches as Match[])
    )).then((r) => { if (alive) setMatches(r.flat()); }, () => { if (alive) setMatches([]); });
    return () => { alive = false; };
  }, [open]);

  const shown = data?.goals.filter((g) => !search.trim() || g.title.includes(search.trim()) || g.genre.includes(search.trim())) ?? [];
  const total = (g: Goal) => LEVEL_ORDER.reduce((s, l) => s + g.uses[l], 0);

  return (
    <div className="min-h-screen bg-slate-50 p-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <BackButton onClick={onBack} />
          <h1 className="text-2xl font-bold">お題一覧</h1>
        </div>
        {failed && <p className="text-gray-600">お題データを読み込めませんでした。</p>}
        {data && (
          <>
            <p className="text-sm text-gray-700 leading-relaxed">
              有名な記事だけをゴール候補にし、{data.articles.toLocaleString()}記事・{data.links.toLocaleString()}本のリンクをもとに模擬対戦を行って、
              先手と後手がほぼ五分になったお題だけを出しています（{new Date(data.collectedAt).toLocaleDateString('ja-JP')} 時点のWikipedia）。
            </p>
            <table className="w-full text-sm bg-white rounded-xl border border-gray-200 overflow-hidden">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="text-left px-4 py-2">むずかしさ</th>
                  <th className="text-right px-4 py-2">お題の数</th>
                  <th className="text-right px-4 py-2">決着までの手数</th>
                  <th className="text-right px-4 py-2">先手の勝率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.levels.map((l) => (
                  <tr key={l.level}>
                    <td className="px-4 py-2 font-bold">{LEVEL_INFO[l.level].label}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{l.count}</td>
                    <td className="px-4 py-2 text-right tabular-nums">約{l.typicalMoves}手</td>
                    <td className="px-4 py-2 text-right tabular-nums">{l.p1WinRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="search"
                aria-label="ゴール記事を検索"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="記事名やジャンルで検索"
                className="w-full pl-9 pr-4 py-2.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-gray-900"
              />
            </div>

            <table className="w-full text-sm bg-white rounded-xl border border-gray-200 overflow-hidden">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="text-left px-4 py-2">ゴール記事（{shown.length}）</th>
                  <th className="text-left px-4 py-2 hidden sm:table-cell">ジャンル</th>
                  <th className="text-right px-4 py-2">入口の数</th>
                  <th className="text-right px-4 py-2">お題</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((g) => (
                  <React.Fragment key={g.title}>
                    <tr className="hover:bg-gray-50">
                      <td className="px-4 py-2">
                        <button
                          onClick={() => setOpen(open === g.title ? null : g.title)}
                          aria-expanded={open === g.title}
                          className="inline-flex items-center gap-1 font-bold text-gray-900 text-left"
                        >
                          {open === g.title ? <ChevronDown className="w-4 h-4 text-gray-400" /> : <ChevronRight className="w-4 h-4 text-gray-400" />}
                          {g.title}
                        </button>
                      </td>
                      <td className="px-4 py-2 text-gray-600 hidden sm:table-cell">{g.genre}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{g.entrances}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{total(g)}</td>
                    </tr>
                    {open === g.title && (
                      <tr>
                        <td colSpan={4} className="px-4 py-3 bg-slate-50 space-y-1.5">
                          {!matches ? '読み込んでいます…' : matches.map((m) => (
                            <p key={`${m.difficulty}${m.start}${m.a}${m.b}`} className="text-gray-600">
                              {LEVEL_INFO[m.difficulty].label}: <Article title={m.start} /> から <Article title={m.a} /> 対 <Article title={m.b} />
                              （最短{m.steps}手）
                            </p>
                          ))}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
