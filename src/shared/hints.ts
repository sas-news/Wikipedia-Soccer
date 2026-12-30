/** ヒントの回数ルール */
export type HintMode = 'recharge' | 'once' | 'off';

export const HINT_RECHARGE_TURNS = 5;
export const HINT_MODES: Array<[HintMode, string]> = [
  ['recharge', `${HINT_RECHARGE_TURNS}ターンに1回`],
  ['once', '1試合に1回'],
  ['off', 'なし'],
];

/** last: その人が最後にヒントを使ったターン（未使用は 0）。ターンは二人の番を通しで数える */
export function hintReady(mode: HintMode, last: number, turn: number): boolean {
  if (mode === 'off') return false;
  return last === 0 || (mode === 'recharge' && turn - last >= HINT_RECHARGE_TURNS);
}

/** 自分の番があと何回来れば使えるか。もう使えないなら null */
export function ownTurnsUntilHint(mode: HintMode, last: number, turn: number): number | null {
  if (hintReady(mode, last, turn)) return 0;
  return mode === 'recharge' ? Math.ceil((last + HINT_RECHARGE_TURNS - turn) / 2) : null;
}
