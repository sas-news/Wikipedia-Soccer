import { useArticle } from '../lib/articles';

/** ゴール記事の名前と「それが何か」の説明 */
export default function GoalCard({ title, player, label = 'あなたのゴール' }: { title: string; player: 1 | 2; label?: string }) {
  const info = useArticle(title);
  const color = player === 1 ? 'bg-red-50 border-red-200' : 'bg-blue-50 border-blue-200';
  const text = player === 1 ? 'text-red-700' : 'text-blue-700';
  return (
    <div className={`rounded-xl border-2 p-5 text-center ${color}`}>
      <p className={`text-sm font-bold ${text}`}>{label}</p>
      <p className="text-3xl font-bold text-gray-900 mt-1 break-words">{title}</p>
      <p className="text-sm text-gray-600 mt-3 leading-relaxed text-left min-h-[4.5em] line-clamp-4">
        {info ? info.summary : '説明を読み込んでいます…'}
      </p>
    </div>
  );
}
