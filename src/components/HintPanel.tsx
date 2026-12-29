import { useEffect, useState } from 'react';
import { Lightbulb, Loader2, MousePointerClick, X } from 'lucide-react';
import { useArticle } from '../lib/articles';

interface HintLink { title: string; names: string[]; left: number }
interface Hint { links: HintLink[]; gateways: string[] }

interface Props {
  page: string;
  goal: string;
  /** 1台を囲んで遊ぶときは、ゴール名そのものは出さない */
  secret: boolean;
  onShowLink: (links: HintLink[]) => void;
  onClose: () => void;
}

export default function HintPanel({ page, goal, secret, onShowLink, onClose }: Props) {
  const info = useArticle(goal);
  const [hint, setHint] = useState<Hint | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    setHint(null);
    setFailed(false);
    fetch(`/api/hint?from=${encodeURIComponent(page)}&goal=${encodeURIComponent(goal)}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setHint)
      .catch(() => { if (!ac.signal.aborted) setFailed(true); });
    return () => ac.abort();
  }, [page, goal]);

  const left = hint?.links[0]?.left;
  return (
    <div className="absolute right-3 top-3 z-30 w-80 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-amber-200 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-gray-900 flex items-center gap-1.5">
          <Lightbulb className="w-5 h-5 text-amber-500" /> ヒント
        </h2>
        <button onClick={onClose} aria-label="ヒントを閉じる" className="p-1 rounded-lg hover:bg-gray-100">
          <X className="w-5 h-5" />
        </button>
      </div>

      {!hint && !failed && (
        <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> 道を調べています…</p>
      )}
      {failed && <p className="text-sm text-gray-600">ヒントを取得できませんでした。少し待ってからもう一度開いてください。</p>}
      {hint && (
        <>
          {left === undefined ? (
            <p className="text-sm text-gray-700">このページからは近道が見つかりませんでした。「戻る」か、大きなテーマの記事を目指しましょう。</p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-gray-700">
                {left === 0
                  ? <>このページに<b>ゴールへのリンク</b>があります！</>
                  : <>ここからゴールまで、最短で<b>あと{left + 1}手</b>です。</>}
              </p>
              <button
                onClick={() => onShowLink(hint.links)}
                className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl flex items-center justify-center gap-1.5"
              >
                <MousePointerClick className="w-4 h-4" /> 近づくリンクを光らせる
              </button>
            </div>
          )}
          {hint.gateways.length > 0 && (
            <div>
              <p className="text-xs font-bold text-gray-500 mb-1.5">ゴールにつながっている記事</p>
              <div className="flex flex-wrap gap-1.5">
                {hint.gateways.map((t) => (
                  <span key={t} className="text-xs bg-amber-50 text-amber-900 border border-amber-200 rounded-full px-2.5 py-1">{t}</span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {!secret && info?.summary && (
        <div>
          <p className="text-xs font-bold text-gray-500 mb-1">「{goal}」とは</p>
          <p className="text-sm text-gray-700 leading-relaxed">{info.summary}</p>
        </div>
      )}
    </div>
  );
}
