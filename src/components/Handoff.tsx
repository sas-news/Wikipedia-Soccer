import { useState } from 'react';
import { Eye, Loader2, Play, Dices } from 'lucide-react';
import BackButton from './BackButton';
import GoalCard from './GoalCard';

interface Props {
  goals: [string, string];
  /** お互いのゴールを見せるモード。画面を渡し合う必要がない */
  open: boolean;
  starting: boolean;
  onStart: () => void;
  onRedraw: () => void;
  onBack: () => void;
}

/** 1台の端末を渡し合って、それぞれのゴールをこっそり確認する画面 */
export default function Handoff({ goals, open, starting, onStart, onRedraw, onBack }: Props) {
  const [player, setPlayer] = useState<1 | 2>(1);
  const [shown, setShown] = useState(false);
  const other = player === 1 ? 2 : 1;
  const main = player === 1 ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700';

  const next = () => {
    if (player === 2) return onStart();
    setPlayer(2);
    setShown(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-6 space-y-6">
        <div className="text-center space-y-1">
          <h1 className="text-2xl font-bold text-gray-900">
            {open ? 'お互いのゴールはこちら' : shown ? `Player ${player}、ゴールを覚えてね` : `Player ${player} の番です`}
          </h1>
          <p className="text-gray-600">
            {open ? '相手のゴールには近づけないように！' : shown ? 'ゲーム中もボタンで確認できます' : `Player ${other} には画面が見えないようにしてください`}
          </p>
        </div>

        {open ? (
          <div className="space-y-3">
            <GoalCard title={goals[0]} player={1} label="Player 1 のゴール" />
            <GoalCard title={goals[1]} player={2} label="Player 2 のゴール" />
          </div>
        ) : shown ? (
          <GoalCard title={goals[player - 1]} player={player} />
        ) : (
          <button
            onClick={() => setShown(true)}
            className={`w-full py-10 rounded-xl text-white text-xl font-bold flex flex-col items-center gap-3 ${main}`}
          >
            <Eye className="w-10 h-10" />
            ゴールを見る
          </button>
        )}

        {(shown || open) && (
          <button
            onClick={open ? onStart : next}
            disabled={starting}
            className="w-full py-4 bg-gray-900 hover:bg-gray-800 disabled:opacity-60 text-white text-lg font-bold rounded-xl flex items-center justify-center gap-2"
          >
            {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : (open || player === 2) && <Play className="w-5 h-5" />}
            {open ? 'キックオフ！' : player === 1 ? '覚えた。Player 2 に渡す' : '覚えた。キックオフ！'}
          </button>
        )}

        <div className="flex justify-between">
          <BackButton onClick={onBack} label="トップへ戻る" />
          <button
            onClick={() => { setPlayer(1); setShown(false); onRedraw(); }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-bold text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg"
          >
            <Dices className="w-4 h-4" /> 別のお題にする
          </button>
        </div>
      </div>
    </div>
  );
}
