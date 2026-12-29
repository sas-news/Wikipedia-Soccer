import type { ReactNode } from 'react';
import { ChevronDown, Flag, Globe, HelpCircle, History, ListTree, Loader2, MousePointerClick, Play, Trash2, Trophy, Users } from 'lucide-react';
import { CreatorLinks } from './RulesModal';
import { LEVEL_INFO, LEVEL_ORDER, type Level } from '../shared/levels';

interface Props {
  level: Level;
  onLevel: (l: Level) => void;
  onLocal: () => void;
  onOnline: () => void;
  busy: boolean;
  canResume: boolean;
  onResume: () => void;
  onClearSave: () => void;
  hasHistory: boolean;
  onHistory: () => void;
  onOdai: () => void;
  onRules: () => void;
  /** くわしい設定の中身 */
  children: ReactNode;
}

const STEPS = [
  { icon: Flag, text: '別々のゴール記事をもらう' },
  { icon: MousePointerClick, text: 'リンクを押して交互に進む' },
  { icon: Trophy, text: '先にゴールへ着いたら勝ち' },
];

export default function HomeScreen(p: Props) {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl">
        <header className="p-6 text-white text-center bg-gray-900 rounded-t-2xl">
          <h1 className="text-3xl font-bold">Wikipedia Soccer</h1>
          <p className="text-white/90 mt-2">記事のリンクをたどる、2人対戦ゲーム</p>
        </header>

        <div className="p-6 space-y-6">
          <ol className="grid grid-cols-3 gap-2">
            {STEPS.map(({ icon: Icon, text }, i) => (
              <li key={text} className="text-center">
                <Icon className="w-7 h-7 mx-auto text-emerald-600" aria-hidden />
                <p className="text-xs text-gray-700 mt-2 leading-snug text-balance [word-break:auto-phrase]"><b>{i + 1}.</b> {text}</p>
              </li>
            ))}
          </ol>

          <fieldset>
            <legend className="text-sm font-bold text-gray-700 mb-2">むずかしさ</legend>
            <div className="grid grid-cols-2 gap-2">
              {LEVEL_ORDER.map((l) => (
                <button
                  key={l}
                  onClick={() => p.onLevel(l)}
                  aria-pressed={p.level === l}
                  className={`px-3 py-2.5 rounded-xl border-2 text-left ${p.level === l ? 'border-emerald-600 bg-emerald-50' : 'border-gray-200 hover:bg-gray-50'}`}
                >
                  <span className="block font-bold text-gray-900">{LEVEL_INFO[l].label}</span>
                  <span className="block text-xs text-gray-600">{LEVEL_INFO[l].note}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="space-y-3">
            <button
              onClick={p.onLocal}
              disabled={p.busy}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-lg font-bold rounded-xl flex items-center justify-center gap-2"
            >
              {p.busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Users className="w-5 h-5" />} この端末で2人で遊ぶ
            </button>
            <button
              onClick={p.onOnline}
              className="w-full py-4 bg-white border-2 border-gray-900 hover:bg-gray-50 text-gray-900 text-lg font-bold rounded-xl flex items-center justify-center gap-2"
            >
              <Globe className="w-5 h-5" /> 離れた友だちと遊ぶ
            </button>
            {p.canResume && (
              <div className="flex gap-2">
                <button onClick={p.onResume} className="flex-1 py-3 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded-xl flex items-center justify-center gap-2">
                  <Play className="w-5 h-5" /> 続きから遊ぶ
                </button>
                <button
                  onClick={() => { if (window.confirm('セーブデータを削除しますか？')) p.onClearSave(); }}
                  aria-label="セーブデータを削除"
                  className="px-4 rounded-xl border-2 border-gray-200 text-gray-500 hover:text-red-600"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>

          <details className="group border-t border-gray-200 pt-4">
            <summary className="flex items-center justify-between cursor-pointer list-none text-sm font-bold text-gray-700">
              くわしい設定 <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="pt-4 space-y-5">{p.children}</div>
          </details>

          <nav className="flex justify-center gap-5 text-sm font-bold text-gray-600">
            <button onClick={p.onRules} className="flex items-center gap-1 hover:text-gray-900"><HelpCircle className="w-4 h-4" /> 遊び方</button>
            {p.hasHistory && <button onClick={p.onHistory} className="flex items-center gap-1 hover:text-gray-900"><History className="w-4 h-4" /> 履歴</button>}
            <button onClick={p.onOdai} className="flex items-center gap-1 hover:text-gray-900"><ListTree className="w-4 h-4" /> お題一覧</button>
          </nav>
          <CreatorLinks />
        </div>
      </div>
    </div>
  );
}
