import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X, Target, Repeat, Globe, Lightbulb, Trophy, Github } from 'lucide-react';

const SectionTitle = ({ icon: Icon, children }: { icon: typeof Trophy; children: ReactNode }) => (
  <h3 className="font-bold text-gray-900 text-base flex items-center gap-1.5">
    <Icon className="w-4 h-4 text-amber-600" /> {children}
  </h3>
);

const LINKS = [
  { href: 'https://x.com/sas_shinbun', label: 'X: @sas_shinbun', glyph: 'x' },
  { href: 'https://sasnews.dev', label: 'HP: sasnews.dev', glyph: 'globe' },
  { href: 'https://github.com/sas-news/Wikipedia-Soccer', label: 'GitHub: sas-news/Wikipedia-Soccer', glyph: 'github' },
];

export const CreatorLinks = () => (
  <div className="flex justify-center gap-3">
    {LINKS.map(l => (
      <a
        key={l.href}
        href={l.href}
        target="_blank"
        rel="noopener noreferrer"
        title={l.label}
        aria-label={l.label}
        className="w-9 h-9 flex items-center justify-center rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200 hover:text-gray-800 transition-colors"
      >
        {l.glyph === 'globe' ? (
          <Globe className="w-4 h-4" />
        ) : l.glyph === 'github' ? (
          <Github className="w-4 h-4" />
        ) : (
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor" aria-hidden><path d="M18.9 2h3.4l-7.4 8.5L23.6 22h-6.8l-5.3-7-6.1 7H2l7.9-9.1L1.6 2h7l4.8 6.4L18.9 2zm-1.2 18h1.9L7.6 3.9h-2L17.7 20z" /></svg>
        )}
      </a>
    ))}
  </div>
);

const Diagram = () => (
  <svg viewBox="0 0 440 190" className="w-full" role="img" aria-label="ゲームの流れ図">
    <defs>
      <marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 z" fill="#9ca3af" />
      </marker>
    </defs>

    <rect x="20" y="70" width="110" height="50" rx="10" fill="#111827" />
    <text x="75" y="92" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">スタート</text>
    <text x="75" y="108" textAnchor="middle" fill="#d1d5db" fontSize="10">同じページから</text>

    <path d="M132,82 C170,55 190,45 218,42" fill="none" stroke="#9ca3af" strokeWidth="2" markerEnd="url(#arr)" />
    <path d="M132,108 C170,135 190,145 218,148" fill="none" stroke="#9ca3af" strokeWidth="2" markerEnd="url(#arr)" />

    <rect x="222" y="18" width="200" height="48" rx="10" fill="#fef2f2" stroke="#fca5a5" />
    <text x="322" y="40" textAnchor="middle" fill="#b91c1c" fontSize="12" fontWeight="700">Player 1 のゴール</text>
    <text x="322" y="56" textAnchor="middle" fill="#ef4444" fontSize="10">例: 大相撲</text>

    <rect x="222" y="124" width="200" height="48" rx="10" fill="#eff6ff" stroke="#93c5fd" />
    <text x="322" y="146" textAnchor="middle" fill="#1d4ed8" fontSize="12" fontWeight="700">Player 2 のゴール</text>
    <text x="322" y="162" textAnchor="middle" fill="#3b82f6" fontSize="10">例: 歌舞伎</text>

    <text x="176" y="34" textAnchor="middle" fill="#6b7280" fontSize="10">リンクを辿る</text>
    <text x="176" y="168" textAnchor="middle" fill="#6b7280" fontSize="10">リンクを辿る</text>
  </svg>
);

const TurnDiagram = () => (
  <svg viewBox="0 0 440 120" className="w-full" role="img" aria-label="ターン制の図">
    <defs>
      <marker id="arr2" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,0 L8,4 L0,8 z" fill="#9ca3af" />
      </marker>
    </defs>
    <rect x="14" y="30" width="120" height="60" rx="10" fill="#fef2f2" stroke="#fca5a5" />
    <text x="74" y="55" textAnchor="middle" fill="#b91c1c" fontSize="12" fontWeight="700">P1 のターン</text>
    <text x="74" y="72" textAnchor="middle" fill="#ef4444" fontSize="10">規定回数まで移動</text>

    <path d="M140,60 h30" stroke="#9ca3af" strokeWidth="2" markerEnd="url(#arr2)" />

    <rect x="176" y="30" width="120" height="60" rx="10" fill="#eff6ff" stroke="#93c5fd" />
    <text x="236" y="55" textAnchor="middle" fill="#1d4ed8" fontSize="12" fontWeight="700">P2 のターン</text>
    <text x="236" y="72" textAnchor="middle" fill="#3b82f6" fontSize="10">規定回数まで移動</text>

    <path d="M302,60 h30" stroke="#9ca3af" strokeWidth="2" markerEnd="url(#arr2)" />

    <rect x="338" y="30" width="88" height="60" rx="10" fill="#f0fdf4" stroke="#86efac" />
    <text x="382" y="55" textAnchor="middle" fill="#15803d" fontSize="12" fontWeight="700">交互に</text>
    <text x="382" y="72" textAnchor="middle" fill="#16a34a" fontSize="10">繰り返し</text>
  </svg>
);

export default function RulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-gray-900 text-white px-6 py-4 flex items-center justify-between rounded-t-2xl">
          <h2 className="text-xl font-bold">遊び方・ルール</h2>
          <button onClick={onClose} className="p-1 hover:bg-white/10 rounded-lg transition-colors" aria-label="閉じる">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="p-6 space-y-7 text-sm leading-relaxed text-gray-700">
          <section className="space-y-2">
            <SectionTitle icon={Trophy}>Wikipedia Soccer とは</SectionTitle>
            <p>
              Wikipediaの記事どうしを<b>リンクをクリックして移動</b>していく2人対戦ゲーム。
              同じスタートページから出発して、<b>相手より先に自分のゴール記事にたどり着いた人が勝ち</b>です。
              今いるページは二人で共有します。相手の番になると、せっかく近づいたページから相手のゴールの方へ引っぱられます。
            </p>
            <div className="bg-slate-50 rounded-xl border border-gray-200 p-3">
              <Diagram />
            </div>
          </section>

          <section className="space-y-2">
            <SectionTitle icon={Target}>ゴールの決め方</SectionTitle>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>おまかせ</b>: 二人とも同じくらいの遠さになるお題を自動で選びます（おすすめ）</li>
              <li><b>自分たちで決める</b>: それぞれが好きな記事をゴールにできます（「くわしい設定」から）</li>
            </ul>
            <p className="text-xs text-gray-500">相手のゴールは秘密です。「くわしい設定」で、お互いに見えるモードにもできます。</p>
          </section>

          <section className="space-y-2">
            <SectionTitle icon={Repeat}>交互ターン制</SectionTitle>
            <div className="bg-slate-50 rounded-xl border border-gray-200 p-3">
              <TurnDiagram />
            </div>
            <ul className="list-disc pl-5 space-y-1">
              <li>ページ内の<b>リンクをクリック＝1移動</b>。1ターンに動ける回数は設定で決まる（初期: 1ターン目1回 / 以降2回）</li>
              <li>動き終わったら「ターン終了」。<b>自分のターン中に自分のゴールへ到達すれば勝利</b></li>
              <li>移動を使い切っても、ターン終了前にゴールページへの移動が可能(大切)</li>
              <li><b>オウンゴール</b>: 相手のゴールの記事でターンを終えると、相手の勝ちになります</li>
              <li>操作ミスをした時は<b>「戻る」</b>で1手前に戻れる（ターン内のみ。オンラインでは相手の許可が必要）</li>
              <li>制限時間をつけると、時間切れで交代またはランダムに移動します</li>
            </ul>
          </section>

          <section className="space-y-2">
            <SectionTitle icon={Globe}>オンライン対戦</SectionTitle>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>招待リンクを送る</b>だけで始められます。先に入った2人が対戦、3人目以降は観戦です</li>
              <li>回線が切れても<b>同じリンクを開けば途中から再開</b>できます</li>
              <li>「中断」で両者一時停止、「再開」でプレイ再開（セーブはローカル対戦のみ）</li>
            </ul>
          </section>

          <section className="space-y-2">
            <SectionTitle icon={Lightbulb}>コツ</SectionTitle>
            <ul className="list-disc pl-5 space-y-1">
              <li><b>大きなテーマ（「スポーツ」「日本」など）を経由</b>すると道が開けやすい</li>
              <li><b>ヒントは5ターンに1回</b>（二人の番を通しで数えます）。「つながる記事を3つ見る」か「近づくリンクを1つ光らせる」のどちらかを選べます。ゴールのリンクそのものは光りません</li>
              <li>相手が嫌がりそうな、遠い記事へ飛ばして妨害するのもアリ</li>
              <li>「自分のゴールを見る」でいつでも確認できます。1台で遊ぶときは相手に見られないように！</li>
            </ul>
          </section>

          <footer className="pt-4 border-t border-gray-200 space-y-2">
            <p className="text-xs text-gray-400 text-center">
              記事本文は <a href="https://ja.wikipedia.org" target="_blank" rel="noreferrer" className="underline">Wikipedia</a> のコンテンツです（CC BY-SA 4.0 / GFDL）。各記事の履歴・著者は記事ページ内のリンクから確認できます。
            </p>
            <p className="text-xs text-gray-500 font-bold text-center">制作者リンク</p>
            <CreatorLinks />
          </footer>
        </div>
      </div>
    </div>
  );
}
