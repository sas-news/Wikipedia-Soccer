import { useEffect, useRef, useState } from 'react';
import { Lightbulb, Link2, MousePointerClick, X } from 'lucide-react';
import { useArticle } from '../lib/articles';

export interface HintLink { title: string; names: string[]; left: number }
interface Hint { links: HintLink[]; gateways: string[] }

interface Props {
  page: string;
  goal: string;
  /** 1台を囲んで遊ぶときは、ゴールの説明を出さない */
  secret: boolean;
  /** この試合で残っている回数 */
  remaining: number;
  usedThisTurn: boolean;
  /** このターンに見たヒントの内容。開き直しても回数は減らない */
  note: string[] | null;
  onSpend: (note: string[] | null) => void;
  onShowLink: (links: HintLink[]) => void;
  onMessage: (text: string) => void;
  onClose: () => void;
}

/** 回数制のヒント。1回につき「つながる記事」か「光らせる」のどちらかだけ */
export default function HintPanel(p: Props) {
  const info = useArticle(p.goal);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const use = async (kind: 'gateways' | 'glow') => {
    setBusy(true);
    try {
      const res = await fetch(`/api/hint?from=${encodeURIComponent(p.page)}&goal=${encodeURIComponent(p.goal)}`);
      if (!res.ok) throw new Error(String(res.status));
      const hint = (await res.json()) as Hint;
      if (!alive.current) return; // 閉じた・手番が終わったなら使わなかったことにする
      const best = hint.links[0]?.left;
      if (kind === 'gateways') {
        const picks = [...hint.gateways].sort(() => Math.random() - 0.5).slice(0, 3);
        if (picks.length) p.onSpend(picks);
        else p.onMessage('ヒントが見つかりませんでした（回数は減りません）');
      } else if (best === undefined) {
        p.onMessage('このページからの近道が見つかりませんでした（回数は減りません）');
      } else if (best === 0) {
        // ゴールそのものは教えず、最後の1手は自分で探してもらう
        p.onSpend(null);
        p.onMessage('このページのどこかに、ゴールへのリンクがあります。探してみよう！');
        p.onClose();
      } else {
        p.onShowLink(hint.links);
      }
    } catch {
      if (alive.current) p.onMessage('ヒントを取得できませんでした（回数は減りません）');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const canUse = !busy && !p.usedThisTurn && p.remaining > 0;
  const choice = 'w-full p-3 text-left rounded-xl border-2 border-amber-300 hover:bg-amber-50 disabled:opacity-50 disabled:hover:bg-transparent flex items-start gap-2.5';
  return (
    <div className="absolute right-3 top-3 z-30 w-80 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-amber-200 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-gray-900 flex items-center gap-1.5">
          <Lightbulb className="w-5 h-5 text-amber-500" /> ヒント <span className="text-sm text-gray-600">残り{p.remaining}回</span>
        </h2>
        <button onClick={p.onClose} aria-label="ヒントを閉じる" className="p-1 rounded-lg hover:bg-gray-100">
          <X className="w-5 h-5" />
        </button>
      </div>

      {p.usedThisTurn || p.remaining === 0 ? (
        <p className="text-sm text-gray-700">
          {p.remaining === 0 ? 'この試合のヒントは使い切りました。' : 'このターンはもう使いました。次の自分の番にまた使えます。'}
        </p>
      ) : (
        <>
          <p className="text-sm text-gray-700">どちらか1つを選んでください（1ターンに1回）</p>
          <button onClick={() => void use('gateways')} disabled={!canUse} className={choice}>
            <Link2 className="w-5 h-5 flex-none text-amber-600 mt-0.5" />
            <span>
              <span className="block font-bold text-gray-900">つながる記事を見る</span>
              <span className="block text-xs text-gray-600">ゴールへのリンクがある記事を3つ</span>
            </span>
          </button>
          <button onClick={() => void use('glow')} disabled={!canUse} className={choice}>
            <MousePointerClick className="w-5 h-5 flex-none text-amber-600 mt-0.5" />
            <span>
              <span className="block font-bold text-gray-900">近づくリンクを光らせる</span>
              <span className="block text-xs text-gray-600">このページのリンクを1つ</span>
            </span>
          </button>
        </>
      )}

      {p.note && (
        <div>
          <p className="text-xs font-bold text-gray-600 mb-1.5">ゴールへのリンクがある記事</p>
          <div className="flex flex-wrap gap-1.5">
            {p.note.map((t) => (
              <span key={t} className="text-sm font-bold bg-amber-50 text-amber-900 border border-amber-200 rounded-full px-3 py-1">{t}</span>
            ))}
          </div>
        </div>
      )}
      {!p.secret && info?.summary && (
        <div>
          <p className="text-xs font-bold text-gray-600 mb-1">「{p.goal}」とは</p>
          <p className="text-sm text-gray-700 leading-relaxed line-clamp-4">{info.summary}</p>
        </div>
      )}
    </div>
  );
}
