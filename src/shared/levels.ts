export type Level = 'near' | 'easy' | 'medium' | 'hard';

/** 画面に出す難易度。並び順もこのまま使う */
export const LEVEL_INFO: Record<Level, { label: string; note: string }> = {
  near: { label: 'さくっと', note: 'すぐ決着がつく' },
  easy: { label: 'やさしい', note: 'はじめての人向け' },
  medium: { label: 'ふつう', note: '読み合いも楽しめる' },
  hard: { label: 'むずかしい', note: '遠いけど必ず届く' },
};
export const LEVEL_ORDER: Level[] = ['near', 'easy', 'medium', 'hard'];
